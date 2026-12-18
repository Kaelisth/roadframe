import { qualifying } from './laps'
import { Championship } from './cup'
import { Race,gridHeading } from './race'
import { aligned, Cruise } from './cruise'
import { extendStage,stageAt } from './roadTrips'
import { Drifting } from './drift'
import { paceCar, Recorder, TapeShelf, type Rival } from './shadowRun'
import { sameNetwork } from '../map/types'
import Planner from '../workers/routeWorker.ts?worker&inline'
import { plan, type Board, type Plan, type Reply, type Trip } from './itinerary'
import { gap, type Point } from './roadGraph'
import { recordId, Records, Session, type Driver } from './session'
import type { LocalFrame } from '../core/geo'
import type { RoadIndex } from '../map/roadIndex'
import type { TileStream } from '../map/stream'
import type { Place } from '../map/types'

/** Only the small public street graph and named places cross this boundary.
 * Rendering buffers remain attached to the streaming engine. */
class PlannerJob {
  private pending?: {worker:Worker; stop:()=>void}
  cancel() { this.pending?.stop() }
  run(packet:Plan):Promise<Reply|undefined> {
    this.cancel()
    return new Promise(resolve=>{
      const fallback=()=>{
        try { resolve(plan(packet)) } catch { resolve(undefined) }
      }
      let worker:Worker
      try { worker=new Planner() } catch { fallback();return }
      const clean=()=>{
        clearTimeout(timer)
        worker.terminate()
        this.pending=undefined
      }
      const failed=()=>{clean();fallback()}
      const timer=setTimeout(failed,5400)
      this.pending={worker,stop:()=>{clean();resolve(undefined)}}
      worker.onmessage=e=>{clean();resolve(e.data||undefined)}
      worker.onerror=e=>{e.preventDefault();failed()}
      worker.onmessageerror=failed
      try { worker.postMessage(packet) } catch { failed() }
    })
  }
}

export class CityRuns {
  readonly drift=new Drifting()
  express?:import('./expressTraffic').ExpressTraffic
  private dispatch?:Promise<void>
  private bayTraffic(){
    const track=this.circuit
    if(!track||track==='monaco'||this.express?.name===track)return
    if(this.dispatch)return this.dispatch
    this.dispatch=import('./expressTraffic').then(({ExpressTraffic})=>{
      const now=this.circuit
      if(now&&now!=='monaco'&&this.driver)this.express=new ExpressTraffic(now,this.frame)
    }).catch(()=>{}).finally(()=>{this.dispatch=undefined})
    return this.dispatch
  }
  get passing(){return this.express?.round}
  startPassing(){
    const driver=this.driver,traffic=this.express
    if(!driver||driver.recovering||driver.source!=='archive'||!traffic||traffic.name!==this.circuit)return false
    const hit=this.index.resolve(driver.key,driver.x,driver.z)
    const p=traffic.arc(hit?.crossing,driver)
    if(!hit||!p)return false
    const lane=traffic.active.road.at(p.s)
    const o=traffic.origin
    const start={...driver,key:hit.key,x:lane.x*o.scale+o.x,z:lane.z*o.scale+o.z,
      heading:Math.atan2(lane.tx,-lane.tz),vx:0,vz:0,speed:0,steering:0,braking:false,
      handbrake:false,sliding:false,deck:lane.y,axis:hit.crossing}
    if(this.restore&&!this.restore(start))return false
    this.cancel()
    this.driver=start
    traffic.start(p.s)
    return true
  }
  get circuit(){return this.stream.circuit}
  get position(){return this.driver}
  get readyToPlan(){
    if(!this.driver||this.driver.recovering)return false
    if(!this.index.readyAt(this.driver.x,this.driver.z))return false
    let n=0
    for(const tile of this.stream.activeTiles())if(sameNetwork(tile.source,this.driver.source))n++
    return n>=9
  }
  startDrift(){
    if(!this.driver || this.driver.recovering)return false
    this.cancel()
    this.drift.begin(this.driver.source)
    return true
  }
  private cruise?:Cruise
  canCruise(trip:Trip) {
    return !trip.cup && !trip.regularity && trip.mode!=='delivery' && !!this.driver && !this.driver.recovering &&
      ((!!trip.legs[0].route.lap&&!!this.restore)||aligned(trip.legs[0].route,this.driver))
  }
  get touring(){return !!this.cruise}
  cruiseInput(dt:number,manual:boolean) {
    if(!this.cruise || !this.driver || this.active?.stopped)return
    const input=manual?undefined:this.cruise.drive(this.driver,dt)
    // The next manual input goes straight to the player. A map update
    // or an obstruction must not leave a stalled virtual throttle held.
    if(!input)this.cancel()
    return input
  }
  private readonly jobs=new PlannerJob()
  private readonly records=new Records()
  private readonly tapes=new TapeShelf()
  private recorder?:Recorder
  private startLine?:Driver
  private driver?:Driver
  private selection:'auto'|'gold'|'off'='auto'
  rival?:Rival
  private course=''
  private revision=0
  private pending=false
  private retries=0
  private gate=-1
  private waiting=0
  private generation=0
  race?:Race
  get locked() { return !!this.race?.locked && !this.active?.stopped }
  active?:Session
  get guiding() { return this.active && !this.active.stopped ? this.active.guide : undefined }
  constructor(private frame:LocalFrame,private index:RoadIndex,private stream:Pick<TileStream,'activeTiles'|'circuit'>,
    private restore?:(position:Driver)=>boolean,
    readonly cup=new Championship(),readonly region=()=>'' ) {}

  private collect(driver:Driver,r:number,places=false):Plan {
    const poi:Place[]=[]
    if (places) for (const tile of this.stream.activeTiles()) {
      if (!sameNetwork(tile.source,driver.source) || !tile.places) continue
      const pose=this.frame.tileTransform(tile.id)
      for (const p of tile.places) {
        if (!p.name) continue
        const x=p.x*pose.scale+pose.x, z=p.z*pose.scale+pose.z
        if ((x-driver.x)**2+(z-driver.z)**2<r*r) poi.push({...p,x,z})
      }
    }
    const roads=this.index.query(driver.x,driver.z,r).filter(h=>sameNetwork(h.source,driver.source))
    // Tile attachment order is nondeterministic. Use numeric tile/segment
    // order as the final tie-breaker when two routes have identical cost.
    roads.sort((a,b)=>a.tile.y-b.tile.y||a.tile.x-b.tile.x)
    return {origin:{...driver},roads,places:poi}
  }
  async offers(pin?:Point,offset=0):Promise<Board|undefined> {
    const driver=this.driver
    if (!driver || driver.recovering) return
    if(this.stream.circuit){
      if(this.stream.circuit!=='monaco'){
        const track=this.stream.circuit,revision=this.revision
        const [{bayLap}]=await Promise.all([import('./bayCircuits'),this.bayTraffic()])
        if(revision!==this.revision||track!==this.stream.circuit)return
        return {sprint:bayLap(track,this.frame,this.index,driver),sights:[]}
      }
      const sprint=qualifying(this.index.query(driver.x,driver.z,1800))
      return {sprint,sights:[]}
    }
    const stage=offset%3===0 && driver.source!=='mock'?stageAt(this.frame,driver):undefined
    const radius=Math.max(stage?.continuation?5300:stage?1800:840,pin?Math.min(2060,gap(pin,driver)+245):0)
    const rev=this.revision
    const request=this.collect(driver,radius,true)
    extendStage(stage,this.frame,this.index,request.roads)
    const reply=await this.jobs.run({...request,pin,offset,stage})
    if (rev===this.revision && this.driver && sameNetwork(this.driver.source,driver.source) && reply && 'board' in reply) return reply.board
  }

  private id(s:Session) { return recordId(s,(x,z)=>this.frame.toGeo(x,z)) }
  preview(trip:Trip) {
    if (!this.driver) return
    const session=new Session(trip,this.driver.source,this.driver.heading)
    if(trip.cup)return {target:session.target,best:undefined,ghost:false,schedule:undefined}
    const id=this.id(session)
    const best=this.records.best(id)
    return {target:session.target,schedule:session.schedule,best,ghost:this.tapes.matches(id,best)}
  }
  racing(ghost:boolean) {
    return this.selection==='off'?'off':ghost && this.selection==='auto'?'best':'gold'
  }
  cycle(ghost:boolean) {
    const current=this.racing(ghost)
    this.selection=current==='best'?'gold':current==='gold'?'off':'auto'
  }
  get retriable(){
    const s=this.active,d=this.startLine
    return !!(this.restore && d && s?.trip.mode==='sprint' && !s.ended &&
      this.index.readyAt(d.x,d.z) && this.driver && sameNetwork(d.source,this.driver.source))
  }
  retry() {
    if(!this.retriable || !this.active || !this.startLine || !this.driver)return false
    const start={...this.startLine,speed:0,steering:0,braking:false,model:this.driver.model}
    if(!this.active.trip.cup&&!this.restore!(start))return false
    this.driver=start
    return this.start(this.active.trip)
  }
  at(seconds:number){
    if(!this.startLine||this.active?.stopped)return
    return this.rival?.sample(seconds,this.startLine)
  }
  split(i:number) {
    const t=this.active?.splits[i],target=this.active?.schedule?.splits[i]??this.rival?.splits[i]
    if(t!==undefined && this.race)return this.race.split(i,t)
    if(t===undefined || target===undefined)return
    return t-target
  }
  start(trip:Trip,tour=false) {
    let driver=this.driver
    if (!driver || driver.recovering) return false
    const route=trip.legs[0].route
    if(route.lap){
      if(!this.stream.circuit||driver.source!=='archive')return false
      const p=route.path[0]
      if(!trip.cup&&this.restore){
        const start={...driver,x:p.x,z:p.z,key:p.key,layer:p.layer,heading:gridHeading(route),
          speed:0,vx:0,vz:0,braking:false,steering:0,sliding:false,handbrake:false}
        if(!this.restore(start))return false
        driver=this.driver=start
      }
    }else if(gap(driver,route.path[0])>17)return false
    if(tour&&!this.canCruise(trip))return false
    const path=trip.legs[0].route
    if(trip.cup){
      if(trip.mode!=='sprint'||trip.regularity||path.length<45)return false
      const start={...driver,heading:gridHeading(path),speed:0,steering:0,vx:0,vz:0,
        braking:false,handbrake:false,sliding:false}
      if(this.restore){
        // Stagger P4 to the opposite side of the lane from P3. Use a
        // centre spot on a narrow street or immediately before a junction.
        const p=path.path[0]
        const off=(driver.driveSide??-1)*Math.min(1.51,Math.max(0,p.width*.5-1.39))
        start.x=p.x+off*Math.cos(start.heading)
        start.z=p.z+off*Math.sin(start.heading)
        start.key=p.key
        start.layer=p.layer
        if(!this.restore(start)){
          start.x=p.x
          start.z=p.z
          if(!this.restore(start))return false
        }
      }
      driver=this.driver=start
    }
    this.cancel()
    this.active=new Session(trip,driver.source,driver.heading,tour)
    this.course=this.id(this.active)
    if(tour)this.cruise=new Cruise(trip.legs[0].route,driver.driveSide??-1)
    else if(trip.cup){
      this.startLine={...driver}
      this.race=new Race(path,this.active.checks,trip.cup,driver.driveSide??-1,driver.model)
      this.active.guide.pack=this.race.cars
    }
    else if(this.active.schedule)this.startLine={...driver}
    else if(trip.mode==='sprint') {
      this.startLine={...driver}
      this.recorder=new Recorder(driver,!!trip.legs[0].route.controls)
      const best=this.records.best(this.course)
      const choice=this.racing(this.tapes.matches(this.course,best))
      if (choice==='best')this.rival=this.tapes.rival(this.course,best)
      if (choice==='gold')this.rival=paceCar(this.active,driver.model??'gt')
    }
    this.gate=0
    this.generation=this.index.revision
    return true
  }
  private async redirect(session:Session,driver:Driver) {
    this.pending=true
    const rev=this.revision, gate=session.stage
    const r=Math.max(182,Math.min(1840,gap(session.goal,driver)+220))
    const packet=this.collect(driver,r)
    packet.redirect={...session.goal}
    const reply=await this.jobs.run(packet)
    if (rev!==this.revision) return
    this.pending=false
    if (session.stopped || session.stage!==gate || !session.needsRoute) return
    if (reply && 'route' in reply && reply.route) {
      session.reroute(reply.route)
      this.retries=0
    } else if (++this.retries>=4) session.ended='noPath'
    this.waiting=2
  }
  update(dt:number,driver?:Driver) {
    this.driver=driver
    const session=this.active
    if(this.circuit&&this.circuit!=='monaco'){
      if(!this.express||this.express.name!==this.circuit)void this.bayTraffic()
      else this.express.update(dt,driver,driver?.axis,!!session||!!this.drift.round)
    }else if(this.express)this.express=undefined
    if(!session&&!this.passing)this.drift.update(dt,driver)
    if (!session || session.stopped || !driver || dt<=0) return
    const race=this.race
    if(race) {
      if(!sameNetwork(driver.source,session.source)){session.ended='newSource';return}
      if(race.tickLights(dt))return
      session.started=true
      session.elapsed=race.clock
    }
    session.step(Math.min(.05,dt),driver)
    if(race){
      race.step(dt,driver,session)
      session.elapsed=race.clock
      session.guide.pack=race.cars
      if(session.result){
        race.award=this.cup.record(this.region(),session.source,{division:race.division,place:race.place})
        return
      }
    }
    if(this.rival && session.started) {
      const racing=this.at(session.elapsed)
      session.guide.rival=racing?{...racing,gold:this.rival.type==='gold'}:undefined
    }
    if(this.startLine)this.recorder?.take(session.elapsed,driver,this.startLine)
    if(session.touring){
      if(session.stopped)this.cruise=undefined
      else if(session.needsRoute)this.cancel()
      return
    }
    if (session.result) {
      this.records.save(session,this.course)
      if(this.recorder && session.result.improved)this.tapes.replace(this.course,this.recorder.finish(this.course,session.splits))
      this.recorder=undefined
      return
    }
    if (this.gate!==session.stage || this.generation!==this.index.revision) {
      this.gate=session.stage; this.generation=this.index.revision; this.retries=0
    }
    this.waiting-=dt
    if (!driver.recovering && session.needsRoute && this.waiting<=0 && !this.pending)
      void this.redirect(session,driver)
  }
  shift(dx:number,dz:number) {
    this.abort()
    this.active?.shift(dx,dz)
    this.race?.shift()
    this.drift.shift(dx,dz)
    if (this.startLine) {this.startLine.x+=dx;this.startLine.z+=dz}
    if (this.driver) { this.driver.x+=dx; this.driver.z+=dz }
  }
  private abort() {
    this.jobs.cancel()
    this.revision++
    this.pending=false
    this.waiting=0
    this.retries=0
  }
  cancel() {
    if(this.express)this.express.round=undefined
    this.drift.reset()
    this.abort()
    this.active=undefined
    this.race=undefined
    this.cruise=undefined
    this.rival=undefined
    this.startLine=undefined
    this.recorder=undefined
  }
  reset() { this.cancel();this.driver=undefined;this.express=undefined }
}
