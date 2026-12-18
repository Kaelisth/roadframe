import { parking,trails } from '../map/eldhusoya'
import { fishingBoat } from '../map/fishingGrounds'
import type { CoastWatch } from './coastWatch'

export const lookouts=[
  {s:91,title:'Storseisundbrua',zh:'斯托尔塞松桥',en:'The bridge crest'},
  {s:318,title:'Hustadvika',zh:'海上渔船',en:'The fishing boat'},
  {s:602,title:'Eldhusøya',zh:'停放的座驾',en:'Your parked car'},
] as const
const tau=Math.PI*2
const clamp=(n:number,a:number,b:number)=>Math.max(a,Math.min(b,n))
const approach=(t:number,r:number)=>1-Math.exp(-t*r)
export const difference=(a:number,b:number)=>Math.atan2(Math.sin(a-b),Math.cos(a-b))

/** All eye and target coordinates live in the immutable Norwegian chart.
 * Pass game time, not wall time, to keep a moving sight centred at pause.
 * A running step is under .31 m even on the slowest embedded renderer. */
export class IslandWalk {
  readonly path=trails()[0]
  distance=0
  speed=0
  aim=0
  pitch=-.04
  scope=false
  zoom=0
  auto=false
  dwell=0
  at=-1
  yawError=0
  pitchError=0
  range=0
  private lastTurn=0
  private smooth=0
  private travel=0
  get stride(){return this.travel*6.68/tau}
  private turn=0
  private look=-.04
  private base=0
  constructor(readonly book:CoastWatch){
    this.base=this.tangent()
    this.aim=this.base
  }
  get eye(){
    const v=this.speed
    const sway=this.smooth*.031*Math.sin(this.travel*3.34)
    const bob=this.smooth*(.023+.003*Math.abs(v))*Math.sin(this.travel*6.68)
    const p=this.path.at(this.distance,sway,1.624+bob)
    return {x:p.x,y:p.y,z:p.z,heading:this.aim,pitch:this.pitch,fov:67-46*this.zoom}
  }
  get next(){
    let distance=Infinity,index=-1
    for(const [i,p] of lookouts.entries()){
      const d=this.path.wrap(p.s-this.distance)
      if(d<distance&&!this.book.seen(i)){index=i;distance=d}
    }
    return index===-1?{distance:this.path.length-this.distance,index:0}:{distance,index}
  }
  private tangent(){
    const a=this.path.at(this.distance-1.8),b=this.path.at(this.distance+5.)
    return Math.atan2(b.x-a.x,a.z-b.z)
  }
  target(index:number,time:number){
    const [x,z,y]=parking
    if(index===0)return {x:-298.32,z:121.01,y:28.65}
    if(index===1)return {...fishingBoat(time),y:4.3}
    return {x,z,y:y+.96}
  }
  turnBy(yaw:number,pitch:number){
    this.turn=difference(this.turn+yaw,0)
    this.look=clamp(this.look+pitch,-1.23,1.37)
    this.lastTurn=2.3
  }
  centre(){
    this.turn=0
    this.look=-.04
    this.lastTurn=0
  }
  binoculars(){
    this.scope=!this.scope
    this.auto=false
    this.dwell=0
  }
  toggleAuto(){
    this.auto=!this.auto
    this.scope=false
    this.centre()
  }
  update(step:number,time:number,pedal=0,fast=false,pan=0,tilt=0){
    const dt=clamp(step,0,.05)
    if(!dt)return
    if(pan||tilt){
      const rate=dt*(this.scope?.558:1.57)
      this.turnBy(rate*pan,rate*.761*tilt)
    }
    if(pedal)this.auto=false
    const next=this.next
    let targetSpeed=this.auto?(fast?5.95:3.48):clamp(pedal,-1,1)*(fast?5.95:1.81)
    if(this.scope)targetSpeed*=.291
    if(this.auto&&next.distance<4)targetSpeed=Math.min(targetSpeed,Math.max(.53,next.distance*1.76))
    this.speed+=(targetSpeed-this.speed)*approach(dt,targetSpeed===0?13.:6.)
    const ds=this.speed*dt
    if(this.auto&&next.distance<=ds){
      this.auto=false
      this.distance=this.book.complete?0:lookouts[next.index].s
      this.speed=0
    }else this.distance=this.path.wrap(this.distance+ds)
    // Lengthen the stride at a run before raising its frequency further.
    this.travel+=Math.abs(ds)/(1+.187*Math.max(0,Math.abs(this.speed)-1.8))
    this.zoom+=(Number(this.scope)-this.zoom)*approach(dt,10.)
    this.smooth+=(Math.min(1,Math.abs(this.speed)*.69)*(1.-this.zoom)-this.smooth)*approach(dt,9.)
    this.lastTurn=Math.max(0,this.lastTurn-dt)
    if(!this.scope&&!this.lastTurn&&Math.abs(ds)>.0001){
      this.turn*=Math.exp(-dt*1.41)
      this.look+=(-.04-this.look)*approach(dt,1.41)
    }
    this.base+=difference(this.tangent(),this.base)*approach(dt,7.4)
    this.aim=difference(this.aim+difference(this.base+this.turn,this.aim)*approach(dt,17.),0)
    this.pitch+=(this.look-this.pitch)*approach(dt,17.)

    const near=lookouts.findIndex(p=>Math.abs(p.s-this.distance)<=16.)
    if(this.at!==near)this.dwell=0
    this.at=near
    if(near<0)return
    const mark=this.target(near,time),eye=this.eye
    const dx=mark.x-eye.x,dz=mark.z-eye.z
    this.range=Math.hypot(dx,dz)
    this.yawError=difference(Math.atan2(dx,-dz),this.aim)
    this.pitchError=Math.atan2(mark.y-eye.y,this.range)-this.pitch
    const linedUp=this.scope&&this.zoom>.79&&Math.hypot(this.yawError,this.pitchError)<.057
    const settled=linedUp&&Math.abs(this.speed)<.19
    this.dwell=clamp(this.dwell+dt*(settled?.921:-2.7),0,1)
    if(this.dwell===1&&this.book.record(near))return near
  }
}
