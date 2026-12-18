import type { BayCircuit } from '../core/cities'
import type { LocalFrame } from '../core/geo'
import { circuitPair,datum,type Ribbon } from '../map/daiba'
import type { Crossing } from '../map/eastRiver'
import { passTime,passBands } from './passBands'
import type { Driver,Grade } from './session'

type Store=Pick<Storage,'getItem'|'setItem'>
const wrap=(s:number,L:number)=>s<0?(s%L+L)%L:s>=L?s%L:s
const signed=(s:number,L:number)=>wrap(s+.5*L,L)-.5*L
const clamp=(f:number)=>Math.max(0,Math.min(1,f))
const lanes=[-1,1,-1,-1,1,1,-1,1,-1,-1,1,-1,1,1,-1]
const tag='roadframe.traffic.v1.'

export interface ExpressCar {
  /** Persistent ID controls silhouette, paint and wheel phase even when
   * the nearest twenty change at a viaduct crossing. */
  id:number;s:number;side:number;x:number;y:number;z:number;distance:number
  yaw:number;pitch:number;steer:number;spin:number;braking:boolean
}
export interface FlowPosition {s:number;side:number;forward:number}
type Chord=Pick<Driver,'x'|'z'|'heading'>

/** Project onto the complete chord, never the part of the road that
 * survived tile clipping. A parallel deck or crossing is not a pass. */
export function drivingArc(frame:LocalFrame,line:Ribbon,axis:Crossing|undefined,p:Chord):FlowPosition|undefined {
  const v=axis?.viaduct
  if(!axis||!v||v.count!==line.rows.length)return
  const a=line.rows[v.phase],b=line.rows[(v.phase+1)%v.count]
  if(!a||!b)return
  const t=clamp(axis.offset+axis.east*p.x+axis.south*p.z)
  const o=datum(frame)
  const arc=a.s+t*((b.s||line.length)-a.s)
  const r=line.at(arc)
  return {s:r.s,side:((p.z-o.z)*r.tx-(p.x-o.x)*r.tz)/o.scale-r.z*r.tx+r.x*r.tz,
    forward:Math.sin(p.heading)*r.tx-Math.cos(p.heading)*r.tz}
}

/** Every vehicle shares a non-uniform running chart. Speed is limited
 * by curvature and two circular acceleration sweeps. Time headways
 * remain positive when the passing lane tapers to one lane. */
export class Motorway {
  readonly seconds:Float64Array
  readonly speeds:Float64Array
  readonly shift:Float64Array
  readonly period:number
  readonly count:number
  readonly lead:number
  readonly cars:ExpressCar[]=[]
  readonly road:Ribbon
  clock=0
  constructor(readonly name:BayCircuit){
    const road=this.road=circuitPair()[name]
    const a=road.rows,n=a.length,upper=name==='rainbow'
    const s=this.speeds=Float64Array.from(a,p=>Math.min(upper?16.76:13.89,Math.sqrt(4.8/(.002+Math.abs(p.bend)))))
    const lane=this.shift=Float64Array.from(a,p=>Math.max(0,Math.min(.242*p.width,(p.width-6.16)*2.13)))
    const seconds=this.seconds=new Float64Array(n+1)
    const gap=(i:number)=>(a[i+1]?.s??road.length)-a[i].s
    for(let k=0;k<2;k++){
      for(let i=n-1;i>=0;i--){
        const j=(i+1)%n,d=gap(i)
        s[i]=Math.min(s[i],Math.sqrt(s[j]**2+5.17*d))
        lane[i]=Math.min(lane[i],lane[j]+.036*d)
      }
      for(let i=0;i<n;i++){
        const j=(i+1)%n,d=gap(i)
        s[j]=Math.min(s[j],Math.sqrt(s[i]**2+3.93*d))
        lane[j]=Math.min(lane[j],lane[i]+.036*d)
      }
    }
    for(let i=0;i<n;i++)seconds[i+1]=seconds[i]+2*gap(i)/(s[i]+s[(i+1)%n])
    this.period=seconds[n]
    this.count=Math.round(this.period/(upper?5.86:6.46))
    this.lead=this.period/this.count
    for(let i=0;i<this.count;i++){
      this.cars.push({id:i+(upper?0:1000),s:0,side:0,x:0,y:0,z:0,distance:0,yaw:0,pitch:0,
        steer:0,spin:0,braking:false})
    }
    this.dispatch(a[road.grid].s)
  }
  dispatch(station:number){
    const rows=this.road.rows
    let i=0
    while(i<rows.length-1&&rows[i+1].s<=station)i++
    const u=clamp((station-rows[i].s)/((rows[i+1]?.s??this.road.length)-rows[i].s))
    this.clock=this.seconds[i]+(this.seconds[i+1]-this.seconds[i])*u+this.lead*.544
  }
  at(clock:number,index:number){
    const a=this.road.rows,n=a.length,t=this.seconds
    const jitter=.126*Math.sin(index*11.382)+.069*Math.sin(index*1.41+clock*.139)
    const time=wrap(clock+this.lead*(index+jitter),this.period)
    let i=0,k=n
    while(k-i>1){
      const j=(i+k)>>1
      if(t[j]>time)k=j
      else i=j
    }
    const u=(time-t[i])/(t[i+1]-t[i]),l=a[i],r=a[(i+1)%n]
    const span=(r.s||this.road.length)-l.s
    // Invert the constant-acceleration distance law on this chord.
    const q=this.speeds[i],v=this.speeds[(i+1)%n]
    const f=u*(2*q+u*(v-q))/(q+v)
    const s=l.s+span*f
    const side=lanes[index%lanes.length]*(this.shift[i]*(1-f)+this.shift[(i+1)%n]*f)
    const car=this.cars[index]
    car.s=s;car.side=side
    const tx=l.tx+(r.tx-l.tx)*f,tz=l.tz+(r.tz-l.tz)*f
    car.x=l.x+(r.x-l.x)*f-tz*side;car.z=l.z+(r.z-l.z)*f+tx*side
    car.y=l.y+(r.y-l.y)*f
    const deflection=lanes[index%lanes.length]*(this.shift[(i+1)%n]-this.shift[i])/span
    car.yaw=Math.atan2(-tx+deflection*tz,-tz-deflection*tx)
    car.pitch=Math.atan((l.slope+(r.slope-l.slope)*f)/(1-side*l.bend))
    car.steer=Math.atan((l.bend*(1-f)+r.bend*f)*2.65)
    car.spin=(-s/.335)%(Math.PI*2)
    car.braking=v<q-.071
    return car
  }
  advance(dt:number){
    this.clock+=dt
    for(let i=0;i<this.count;i++)this.at(this.clock,i)
  }
}

export class PassRound {
  readonly visited:Int8Array
  /** Quarter-second lateral trace for the debrief. No frame recording
   * or saved coordinates. Positive is the driver's right. */
  readonly line=new Float32Array(passTime*4+1)
  readonly events:{t:number;points:number;side:number}[]=[]
  elapsed=0
  bank=0
  passes=0
  bestChain=0
  chain=0
  contacts=0
  flash=0
  last=0
  gain=0
  improved=false
  grade?:Grade
  ended?:'done'|'changed'
  private bad=false
  private side=0
  private previous?:number
  constructor(readonly way:Motorway){this.visited=new Int8Array(way.count)}
  step(dt:number,p:FlowPosition,d:Pick<Driver,'speed'|'recovering'|'sliding'>){
    if(!dt||this.ended)return
    if(!this.elapsed && Math.abs(d.speed)<.91){this.previous=p.s;return}
    const road=this.way.road
    const travel=this.previous===undefined?0:signed(p.s-this.previous,road.length)
    this.previous=p.s
    this.elapsed=Math.min(passTime,this.elapsed+dt)
    this.line[Math.floor(this.elapsed*4)]=Math.min(1,Math.max(-1,p.side/2.52))
    this.flash=Math.max(0,this.flash-dt)
    const repositioned=d.recovering||Math.abs(travel)>dt*40+.72
    const against=d.speed*p.forward< -1.4 || travel< -.38
    let contact=repositioned||against||d.sliding
    for(const [i,car] of this.way.cars.entries()){
      const delta=signed(car.s-p.s,road.length)
      if(delta>130||delta< -32)continue
      const gap=Math.abs(p.side-car.side)
      const overlap=Math.abs(delta)<4.66 && gap<2.13
      if(overlap)contact=true
      if(this.visited[i]===-1)continue
      if(overlap||repositioned||against||(d.sliding&&Math.abs(delta)<8)){
        if(Math.abs(delta)<14)this.visited[i]=-1
        continue
      }
      if(delta>8&&delta<112)this.visited[i]=1
      if(this.visited[i]!==1||delta> -5.35)continue
      this.visited[i]=-1
      if(contact||delta< -8||travel<=0||d.speed<6||p.forward<.68)continue
      const nextSide=Math.sign(car.side)
      const switchLane=this.chain&&nextSide!==this.side
      this.chain++
      this.bestChain=Math.max(this.bestChain,this.chain)
      this.side=nextSide
      this.passes++
      this.gain=100+Math.min(5,this.chain-1)*20+(switchLane?35:0)
      this.bank+=this.gain
      this.events.push({t:this.elapsed,points:this.gain,side:p.side})
      this.last=this.gain
      this.flash=1.44
    }
    if(contact){
      if(!this.bad){
        this.events.push({t:this.elapsed,points:0,side:p.side})
        this.flash=1.234;this.last=-1;this.contacts++
      }
      this.chain=0
    }
    this.bad=contact
    if(this.elapsed>=passTime){
      this.ended='done'
      this.grade=this.bank>=passBands.Gold?'Gold':this.bank>=passBands.Silver?'Silver':
        this.bank>=passBands.Bronze?'Bronze':'Finish'
    }
  }
}

/** Simulation survives camera, quality and origin changes. Ordinary laps
 * reserve the active road. The other deck continues to carry traffic. */
export class ExpressTraffic {
  readonly roads=[new Motorway('rainbow'),new Motorway('shibaura')]
  readonly active:Motorway
  readonly nearby:ExpressCar[]=[]
  round?:PassRound
  record=0
  private store?:Store
  constructor(readonly name:BayCircuit,private frame:LocalFrame,store?:Store){
    this.active=this.roads[name==='rainbow'?0:1]
    try{
      this.store=store??globalThis.localStorage
      const n=Number(this.store?.getItem(tag+name))
      if(Number.isSafeInteger(n)&&n>0&&n<1e6)this.record=n
    }catch{/* Records remain local to this visit. */}
  }
  arc(axis:Crossing|undefined,driver:Driver){
    return drivingArc(this.frame,this.active.road,axis,driver)
  }
  start(s:number){
    this.active.dispatch(s)
    this.round=new PassRound(this.active)
  }
  update(dt:number,driver:Driver|undefined,axis:Crossing|undefined,reserved:boolean){
    const round=this.round
    const arc=driver&&this.arc(axis,driver)
    const running=round&&!round.ended
    const start=!!round&&!round.elapsed&&Math.abs(driver?.speed??0)<.91
    const step=Math.min(.05,Math.max(0,dt))
    this.nearby.length=0
    const origin=datum(this.frame)
    for(const way of this.roads){
      const driven=way===this.active
      if(driven&&reserved)continue
      way.advance(driven&&start?0:step)
      if(!driver)continue
      for(const car of way.cars){
        const dx=origin.x+car.x*origin.scale-driver.x,dz=origin.z+car.z*origin.scale-driver.z
        car.distance=dx*dx+dz*dz
        if(car.distance>425**2)continue
        const layer=Math.abs(car.y-(driver.deck??car.y))
        if(driven&&layer<2.18){
          const lateral=Math.abs(dx*Math.cos(driver.heading)+dz*Math.sin(driver.heading))
          const forward=Math.abs(dx*Math.sin(driver.heading)-dz*Math.cos(driver.heading))
          // Non-contact opponents clear the lens before an overlap.
          if(lateral<2.074&&forward<4.67)continue
        }
        this.nearby.push(car)
      }
    }
    this.nearby.sort((a,b)=>a.distance-b.distance)
    if(!running||!step)return
    if(!arc||!driver||driver.source!=='archive'){round.ended='changed';return}
    round.step(step,arc,driver)
    if(round.ended==='done'&&round.bank>this.record){
      this.record=round.bank
      round.improved=true
      try{this.store?.setItem(tag+this.name,String(this.record))}catch{/* Session only. */}
    }
  }
  get origin(){return datum(this.frame)}
}
