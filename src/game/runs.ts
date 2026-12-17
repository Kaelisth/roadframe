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
  private readonly jobs=new PlannerJob()
  private readonly records=new Records()
  private driver?:Driver
  private course=''
  private revision=0
  private pending=false
  private retries=0
  private gate=-1
  private waiting=0
  private generation=0
  active?:Session
  get guiding() { return this.active && !this.active.stopped ? this.active.guide : undefined }
  constructor(private frame:LocalFrame,private index:RoadIndex,private stream:Pick<TileStream,'activeTiles'>) {}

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
    const radius=pin?Math.max(840,Math.min(2060,gap(pin,driver)+245)):840
    const rev=this.revision
    const reply=await this.jobs.run({...this.collect(driver,radius,true),pin,offset})
    if (rev===this.revision && this.driver && sameNetwork(this.driver.source,driver.source) && reply && 'board' in reply) return reply.board
  }

  private id(s:Session) { return recordId(s,(x,z)=>this.frame.toGeo(x,z)) }
  preview(trip:Trip) {
    if (!this.driver) return
    const session=new Session(trip,this.driver.source,this.driver.heading)
    return {target:session.target,best:this.records.best(this.id(session))}
  }
  start(trip:Trip) {
    const driver=this.driver
    if (!driver || driver.recovering || gap(driver,trip.legs[0].route.path[0])>17) return false
    this.cancel()
    this.active=new Session(trip,driver.source,driver.heading)
    this.course=this.id(this.active)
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
    if (!session || session.stopped || !driver || dt<=0) return
    session.step(Math.min(.05,dt),driver)
    if (session.result) { this.records.save(session,this.course);return }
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
    if (this.driver) { this.driver.x+=dx; this.driver.z+=dz }
  }
  private abort() {
    this.jobs.cancel()
    this.revision++
    this.pending=false
    this.waiting=0
    this.retries=0
  }
  cancel() { this.abort();this.active=undefined }
  reset() { this.cancel();this.driver=undefined }
}
