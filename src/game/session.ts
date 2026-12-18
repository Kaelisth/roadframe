import { gateRadius, Schedule } from './regularity'
import { sameNetwork } from '../map/types'
import { arrival, gates, pointAt, type Start, type Trip } from './itinerary'
import { gap, type Anchor, type Point, type Route, type RoutePoint } from './roadGraph'

export type Driver = Start & {
  speed:number; sliding:boolean; recovering:boolean
  axis?:import('../map/eastRiver').Crossing
  handbrake?:boolean; vx?:number; vz?:number
  driveSide?:1|-1; model?:import('../vehicle/garage').VehicleModel; deck?:number; absolute?:boolean; braking?:boolean; steering?:number
}
export interface Guide {
  route:Route
  cursor:number
  /** Most players need only the next turn and checkpoint. */
  goal:RoutePoint
  direction:'straight'|'left'|'right'|'return'|'arrive'|'stop'
  street:RoutePoint
  distance:number
  lost:boolean
  pack?:readonly import('./race').RacePose[]
  rival?:import('./shadowRun').ShadowPose & {gold:boolean}
}
export type Grade = 'Gold' | 'Silver' | 'Bronze' | 'Finish'
export interface Result {
  grade:Grade
  seconds:number
  value:number
  record?:number
  improved?:boolean
}

/** Avoid jumping along a folded route when two overlaid streets are close. */
export function locate(route:Route,driver:Anchor,last=0) {
  let score=Infinity, offset=Infinity, s=last
  // A multi-lap path has identical points thousands of metres apart.
  // Bound the search around the preceding station so an overlapping
  // lap cannot be awarded or lost at the start line.
  let first=1
  if(route.lap){
    let hi=route.path.length-1
    while(first<hi){
      const i=(first+hi)>>1
      if(route.path[i].s<last-42)first=i+1
      else hi=i
    }
  }
  for (let i=first;i<route.path.length;i++) {
    if(route.lap&&route.path[i-1].s>last+42)break
    const a=route.path[i-1], b=route.path[i]
    if (driver.layer!==undefined && driver.layer!==a.layer && driver.layer!==b.layer) continue
    const dx=b.x-a.x, dz=b.z-a.z
    const t=Math.max(0,Math.min(1,((driver.x-a.x)*dx+(driver.z-a.z)*dz)/Math.max(1e-8,dx*dx+dz*dz)))
    const distance=Math.hypot(a.x+t*dx-driver.x,a.z+t*dz-driver.z)
    const at=a.s+t*(b.s-a.s)
    const cost=distance+Math.min(9,Math.abs(last-at)*.046)
    if (cost<score) {score=cost;s=at;offset=distance}
  }
  return {s,offset}
}

function guideAt(route:Route,cursor:number,goal:RoutePoint,heading:number,stop:boolean,lost:boolean):Guide {
  const remaining=Math.max(0,goal.s-cursor)
  const here=pointAt(route,cursor), lead=pointAt(route,cursor+14)
  const forward=(lead.x-here.x)*Math.sin(heading)-(lead.z-here.z)*Math.cos(heading)
  let distance=remaining, street=here
  let direction:Guide['direction']=remaining<21 ? (stop?'stop':'arrive') : 'straight'
  if (remaining>5 && forward< -3) direction='return'
  else if (remaining>8) {
    // Look through sub-metre tile cuts and multi-point bends when finding the
    // next instruction. Ignore small changes in a continuous road's bearing.
    for (const p of route.path) {
      if (p.s<cursor+2.6 || p.s>=goal.s-3 || p.s-cursor>160) continue
      const a=pointAt(route,p.s-8), b=pointAt(route,p.s+8)
      const ax=p.x-a.x, az=p.z-a.z, bx=b.x-p.x, bz=b.z-p.z
      const angle=Math.atan2(ax*bz-az*bx,ax*bx+az*bz)
      if (Math.abs(angle)<.67) continue
      direction=angle>0?'right':'left'; distance=p.s-cursor; street=b
      break
    }
  }
  return {route,cursor,goal,direction,street,distance,lost}
}

function timings(trip:Trip) {
  let corners=0
  for (const leg of trip.legs) {
    const path=leg.route.path
    for (let i=1;i<path.length-1;i++) {
      const a=path[i-1],b=path[i],c=path[i+1]
      const f=((b.x-a.x)*(c.x-b.x)+(b.z-a.z)*(c.z-b.z))/Math.max(.001,(b.s-a.s)*(c.s-b.s))
      corners+=Math.min(1,Math.max(0,1-f))
    }
  }
  return 5 + trip.length/(trip.mode==='sprint'?16.7:10.4) + corners*3.2+(trip.mode==='delivery'?6:0)
}

const turn=(a:number,b:number)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)))
/** Simulation time only advances on physically simulated steps. Pausing,
 * losing focus and a blocked page cannot add time or complete a pickup. */
export class Session {
  readonly checks:RoutePoint[]
  readonly schedule?:Schedule
  readonly target:number
  readonly splits:number[]=[]
  stage=0
  legIndex=0
  elapsed=0
  started=false
  hold=0
  condition=100
  guide:Guide
  result?:Result
  ended?:'newSource'|'noPath'
  redirect?:Route
  missed=0
  private prev?:{ x:number; z:number; speed:number; heading:number }

  constructor(readonly trip:Trip,readonly source:Start['source'],heading:number,readonly touring=false) {
    this.checks=trip.mode==='sprint'?gates(trip.legs[0].route):trip.legs.map(l=>({...arrival(l.route)}))
    if(trip.regularity && trip.mode==='sprint' && !touring)this.schedule=new Schedule(this.leg.route,this.checks)
    this.target=this.schedule?.target??timings(trip)
    this.guide=guideAt(this.leg.route,0,this.goal,heading,trip.mode==='delivery',false)
  }
  get goal() { return this.checks[this.stage] }
  get leg() { return this.trip.legs[this.legIndex] }
  get stopped() { return !!(this.ended||this.result) }
  get progress() {
    if (this.result) return 1
    if (this.trip.mode==='sprint') return this.stage/this.checks.length
    return Math.min(1,(this.stage+Math.max(0,1-(this.guide.goal.s-this.guide.cursor)/this.leg.route.length))/this.checks.length)
  }
  get needsRoute() { return !this.stopped && this.missed>.9 }

  step(dt:number,driver:Driver) {
    if (this.stopped || dt<=0) return
    if (!sameNetwork(driver.source,this.source)) { this.ended='newSource';return }
    if (driver.recovering) { this.prev=undefined;return }
    if (this.prev && gap(driver,this.prev)>Math.max(4,dt*38+1)) {
      this.prev=undefined
      this.hold=0
      return
    }
    const speed=Math.abs(driver.speed)
    this.started ||= speed>.34
    if (this.started) this.elapsed+=dt
    if (this.trip.mode==='delivery' && this.legIndex===1 && this.prev) {
      const accel=Math.abs(driver.speed-this.prev.speed)/dt
      const lateral=turn(driver.heading,this.prev.heading)*speed/dt
      const loss=(driver.sliding && speed>2?8:0)+Math.min(9,Math.max(0,accel-10)*.42)+Math.max(0,lateral-10)*.37
      this.condition=Math.max(0,this.condition-dt*loss)
    }
    this.prev={x:driver.x,z:driver.z,speed:driver.speed,heading:driver.heading}
    const goal=this.goal
    const controlled=!!this.leg.route.controls && !this.redirect
    // Successive hairpins can pass within eight metres on the same layer.
    // An adjacent arm must not collect the marker on the return leg.
    const lane=this.leg.route
    let match=driver.layer===goal.layer && gap(driver,goal)<gateRadius(goal,controlled)
      && (!controlled||Math.abs(this.guide.cursor-goal.s)<11)
    if(match&&lane.lap&&!this.redirect&&(!this.touring||this.stage+1!==this.checks.length)){
      const back=pointAt(lane,goal.s-1)
      match=(driver.x-goal.x)*(goal.x-back.x)+(driver.z-goal.z)*(goal.z-back.z)>=-.01
    }
    if (this.trip.mode==='delivery') this.hold=match && speed<.65 ? this.hold+dt : 0
    const atStop=!this.touring || this.stage<this.checks.length-1 || speed<.18
    if (this.started && atStop && match && (this.trip.mode!=='delivery' || this.hold>=1)) {
      this.splits.push(this.elapsed)
      if (this.stage+1===this.checks.length) {
        this.finish()
        return
      }
      this.stage++
      if (this.trip.mode==='delivery') this.legIndex++
      this.hold=this.missed=0
      this.redirect=undefined
    }
    const route=this.redirect??this.leg.route
    const end=this.redirect?arrival(this.redirect):this.goal
    const last=this.guide.route===route ? this.guide.cursor : 0
    const {s,offset}=locate(route,driver,last)
    const lost=offset>Math.max(13,end.width*.65) || s>end.s+5 || (route.length-s<2 && gap(driver,end)>9)
    this.missed=lost?this.missed+dt:0
    this.guide=guideAt(route,s,end,driver.heading,this.trip.mode==='delivery',lost)
  }

  reroute(route:Route) {
    this.redirect=route
    this.missed=0
  }
  private finish() {
    if(this.schedule){
      const value=this.schedule.score(this.splits)
      this.result={seconds:this.elapsed,value,grade:value>=900?'Gold':value>=725?'Silver':value>=500?'Bronze':'Finish'}
      return
    }
    const ratio=this.elapsed/this.target
    const delivery=this.trip.mode==='delivery'
    const score=delivery?Math.max(1,Math.round(this.condition*8+200*Math.min(1,1/ratio))):this.elapsed
    const mark=delivery ? (score>=950?1:score>=850?1.22:1.49) : ratio
    const grade=this.touring || this.trip.mode==='explore'?'Finish':mark<=1?'Gold':mark<=1.25?'Silver':'Bronze'
    this.result={seconds:this.elapsed,value:score,grade}
  }

  shift(dx:number,dz:number) {
    const move=(p:Point)=>{p.x+=dx;p.z+=dz}
    for (const {route} of this.trip.legs) route.path.forEach(move)
    this.redirect?.path.forEach(move)
    this.checks.forEach(move)
    if (this.prev) move(this.prev)
  }
}

/** Unique course identity covers start, all gates, source and finish, not
 * merely the city name. No exact location, POI name or API key is saved. */
export function recordId(session:Session, toGeo:(x:number,z:number)=>{lat:number;lon:number}) {
  const points=[session.trip.legs[0].route.path[0],...session.checks]
  let hash=2166136261
  for (const p of points) {
    const {lat,lon}=toGeo(p.x,p.z)
    for (const n of [lat*1e5,lon*1e5,p.layer]) hash=Math.imul(hash^Math.round(n),16777619)
    // A lap recorded before the bridge was elevated has a different deck.
    if(p.y>1)hash=Math.imul(hash^Math.round(p.y),16777619)
  }
  return (session.source==='archive'?'live':session.source)+'-'+(session.schedule?'regularity':session.trip.mode)+'-'+(hash>>>0).toString(36)
}

export class Records {
  private items=new Map<string,number>()
  private key='roadframe.runs.v1'
  constructor() {
    try {
      const data=JSON.parse(localStorage.getItem(this.key) || '[]')
      if (Array.isArray(data)) for (const pair of data.slice(-96)) {
        if (Array.isArray(pair) && typeof pair[0]==='string' && Number.isFinite(pair[1]) && pair[1]>0)
          this.items.set(pair[0],pair[1])
      }
    } catch { /* Storage can be blocked in embedded previews. */ }
  }
  best(id:string) { return this.items.get(id) }
  save(session:Session,id:string) {
    if (!session.result || session.trip.cup || session.trip.mode==='explore') return
    const prior=this.best(id), value=session.result.value
    const better=prior===undefined || (session.schedule||session.trip.mode==='delivery'?value>prior:value<prior)
    session.result.improved=better
    if (better) {
      this.items.delete(id); this.items.set(id,value)
      if (this.items.size>96) this.items.delete(this.items.keys().next().value!)
      try { localStorage.setItem(this.key,JSON.stringify([...this.items])) } catch { /* In-memory only. */ }
    }
    session.result.record=this.best(id)
  }
}
