import { gateRadius } from './regularity'
import { gap, type Point } from './roadGraph'
import { pointAt } from './itinerary'
import type { Driver, Session } from './session'
import { models, type VehicleModel } from '../vehicle/garage'

export interface ShadowPose extends Point {
  y:number
  absolute?:boolean
  pitch?:number
  heading:number
  steering:number
  braking:boolean
}
export interface Rival {
  readonly type:'best'|'gold'
  readonly model:VehicleModel
  readonly splits:number[]
  sample(seconds:number,anchor:Point):ShadowPose|undefined
}
export const tapeKey='roadframe.ghosts.v1'
const rate=12, stride=12, maxTime=240,rallyTime=1200
const turn=Math.PI*2
const clip=(x:number)=>Math.min(1,Math.max(0,x))
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t
const angle=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a))
interface Tape { course:string; model:VehicleModel; splits:number[]; data:string }
type Store=Pick<Storage,'getItem'|'setItem'>

function relative(frame:Driver,centre:Point):ShadowPose {
  return {x:frame.x-centre.x,z:frame.z-centre.z,y:frame.deck??.37,absolute:frame.absolute,
    heading:frame.heading,braking:!!frame.braking,steering:frame.steering??0}
}
function between(a:ShadowPose,b:ShadowPose,f:number):ShadowPose {
  return {x:lerp(a.x,b.x,f),z:lerp(a.z,b.z,f),y:lerp(a.y,b.y,f),absolute:a.absolute,
    heading:a.heading+angle(a.heading,b.heading)*f,steering:lerp(a.steering,b.steering,f),
    braking:f<.5?a.braking:b.braking}
}

// Two centimetre-precision, signed 24-bit offsets. No absolute coordinates,
// car colour, map labels or player identity are stored with a lap.
function put(b:DataView,k:number,x:number){
  const raw=Math.round(x*100)
  b.setInt8(k,raw>>16)
  b.setUint16(k+1,raw)
}
function get(b:DataView,k:number){return (b.getInt8(k)*65536+b.getUint16(k+1))*.01}
function pack(samples:ShadowPose[]) {
  const bytes=new Uint8Array(samples.length*stride),view=new DataView(bytes.buffer)
  for (let i=0;i<samples.length;i++){
    const p=samples[i],k=i*stride
    put(view,k,p.x);put(view,k+3,p.z)
    // Keep the existing 12-byte format. Two formerly spare flag bits
    // mark 5 mm vertical units and levels relative to the water datum.
    // Millimetres alone overflow above 32.767 m on the longer bridges.
    const wide=!!p.absolute||Math.abs(p.y)>30
    view.setInt16(k+6,Math.round(p.y*(wide?200:1000)))
    view.setUint16(k+8,Math.round(p.heading/turn*65536))
    view.setInt8(k+10,Math.round(p.steering*127))
    view.setUint8(k+11,+p.braking|(wide?2:0)|(p.absolute?4:0))
  }
  let body=''
  for(let k=0;k<bytes.length;k+=8192)body+=String.fromCharCode(...bytes.subarray(k,k+8192))
  return btoa(body)
}
function unpack(b:DataView,i:number):ShadowPose{
  const k=i*stride
  const flags=b.getUint8(k+11)
  return {x:get(b,k),z:get(b,k+3),y:b.getInt16(k+6)*(flags&2?.005:.001),absolute:!!(flags&4),
    heading:b.getUint16(k+8)*turn/65536,steering:b.getInt8(k+10)/127,braking:!!(flags&1)}
}

export class Recorder {
  private samples:ShadowPose[]
  private time=0
  private prev:ShadowPose
  readonly model:VehicleModel
  private invalid=false
  constructor(start:Driver,private rally=false) {
    this.prev=relative(start,start)
    this.model=start.model??'gt'
    this.samples=[this.prev]
  }
  take(t:number,driver:Driver,anchor:Point) {
    if(t>(this.rally?rallyTime:maxTime) || driver.recovering || (driver.model??'gt')!==this.model)this.invalid=true
    if(this.invalid || t<=this.time)return
    const next=relative(driver,anchor)
    if(gap(next,this.prev)>Math.max(4.2,(t-this.time)*36+1)) {this.invalid=true;return}
    while(this.samples.length/rate<=t+1e-8) {
      const part=clip((this.samples.length/rate-this.time)/(t-this.time))
      this.samples.push(between(this.prev,next,part))
    }
    this.time=t;this.prev=next
  }
  finish(course:string,splits:number[]):Tape|undefined {
    if(this.invalid || !splits.length || this.time!==splits.at(-1))return
    if(this.time*rate>this.samples.length-1+1e-7)this.samples.push(this.prev)
    return {course,model:this.model,splits:splits.slice(),data:pack(this.samples)}
  }
}

/** Bounded local history. Treat imported browser storage like untrusted
 * input. A malformed run cannot affect driving, records or other routes. */
function valid(t:Tape) {
  if (!t || typeof t.course!=='string' || t.course.length>88 || !models.includes(t.model) ||
    !Array.isArray(t.splits) || !t.splits.length || t.splits.length>80 ||
    t.splits.some((n,i)=> !Number.isFinite(n) || n<=0 || n>(t.splits.length>6?rallyTime:maxTime) || (i>0 && n<=t.splits[i-1]))) return false
  const count=1+Math.ceil(t.splits.at(-1)!*rate-1e-7)
  return count>1 && typeof t.data==='string' && t.data.length===count*16 && /^[A-Za-z0-9+/]+$/.test(t.data)
}
export class TapeShelf {
  private items=new Map<string,Tape>()
  private store?:Store
  constructor(store?:Store){
    try{
      this.store=store??globalThis.localStorage
      const text=this.store?.getItem(tapeKey)
      if(!text||text.length>565000)return
      const saved=JSON.parse(text)
      if(Array.isArray(saved)) for(const t of saved.slice(-12))if(valid(t))this.items.set(t.course,t)
    }catch { /* In-memory playback still works in a restricted iframe. */ }
  }
  replace(course:string,t?:Tape) {
    this.items.delete(course)
    if(t && t.course===course && valid(t))this.items.set(course,t)
    let bytes=0
    for(const item of this.items.values())bytes+=item.data.length
    while(this.items.size>12 || bytes>550000){
      const oldest=this.items.keys().next().value!
      bytes-=this.items.get(oldest)!.data.length
      this.items.delete(oldest)
    }
    try{this.store?.setItem(tapeKey,JSON.stringify([...this.items.values()]))}catch { /* private tab */ }
  }
  matches(course:string,record?:number){return record!==undefined && this.items.get(course)?.splits.at(-1)===record}
  rival(course:string,record?:number):Rival|undefined {
    const tape=this.items.get(course)
    if(!tape||!record||!this.matches(course,record))return
    const view=new DataView(Uint8Array.from(atob(tape.data),c=>c.charCodeAt(0)).buffer)
    const last=view.byteLength/stride-1
    return {type:'best',model:tape.model,splits:tape.splits.slice(),sample(t,anchor) {
      if(t<0 || t>record)return
      const i=Math.min(last-1,Math.floor(t*rate))
      const a=unpack(view,i),b=unpack(view,i+1)
      const d=gap(a,b)
      // Retain strict continuity even for the highest bridge recordings.
      if(d>4 || a.y< -1 || b.y< -1 || a.y>100 || b.y>100 || Math.abs(b.y-a.y)>1)return
      const factor=clip((t*rate-i)/(i===last-1?record*rate-i:1))
      const p=between(a,b,factor)
      if(p.y>1&&d>.04)p.pitch=Math.atan2(b.y-a.y,d)
      p.x+=anchor.x;p.z+=anchor.z
      return p
    }}
  }
}

/** Pace the first attempt too. Limit speed by local curvature, then solve a
 * forward acceleration and a backward braking envelope. Rescale the clock
 * once to reach the final gate radius exactly at the gold target time. */
export function paceCar(session:Session,model:VehicleModel):Rival {
  const route=session.trip.legs[0].route
  const gates=session.checks.map(p=>Math.max(0,p.s-(route.lap?0:gateRadius(p,!!route.controls))))
  const n=Math.max(2,Math.ceil(gates.at(-1)!/3)),ds=Math.max(.01,gates.at(-1)!/n)
  const v=new Float64Array(n+1),time=new Float64Array(n+1)
  const bearing=(s:number)=>{
    const a=pointAt(route,s-3.5),b=pointAt(route,s+3.5)
    return Math.atan2(b.x-a.x,a.z-b.z)
  }
  for(let i=1;i<=n;i++) {
    const bend=Math.abs(angle(bearing(i*ds-6),bearing(i*ds+6)))
    v[i]=Math.min(26.5,Math.sqrt(90/Math.max(.01,bend)),Math.sqrt(v[i-1]**2+ds*11.6))
  }
  for(let i=n-1;i>0;i--)v[i]=Math.min(v[i],Math.sqrt(v[i+1]**2+ds*16.6))
  for(let i=1;i<=n;i++)time[i]=time[i-1]+ds*2/(v[i]+v[i-1])
  const factor=session.target/time[n]
  const splits=gates.map(distance=>{
    const index=Math.min(n-1,Math.floor(distance/ds))
    return factor*lerp(time[index],time[index+1],clip(distance/ds-index))
  })
  return {type:'gold',model,splits,sample(t) {
    if(t<0||t>session.target)return
    const at=t/factor
    let low=0,high=n
    while(high-low>1){
      const mid=(low+high)>>1
      if(time[mid]<at)low=mid
      else high=mid
    }
    const q=clip((at-time[low])/(time[high]-time[low]))
    const d=ds*(low+q*(v[low]*2+q*(v[high]-v[low]))/(v[low]+v[high]))
    const p=pointAt(route,d)
    const pitch=p.y>1?Math.atan2(pointAt(route,d+1.5).y-pointAt(route,d-1.5).y,3):undefined
    return {x:p.x,z:p.z,y:p.y,absolute:p.absolute,pitch,heading:bearing(d),
      steering:Math.max(-1,Math.min(1,angle(bearing(d-3),bearing(d+3)))),braking:v[high]<v[low]-.2}
  }}
}
