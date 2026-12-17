import { sameNetwork, type Source } from '../map/types'
import type { Driver, Grade } from './session'
import type { Point } from './roadGraph'

export const heatSeconds=60
export const levels={Gold:3200,Silver:1600,Bronze:600}
type Store=Pick<Storage,'getItem'|'setItem'>
interface Round {
  source:Source
  elapsed:number
  bank:number
  chains:number
  longest:number
  top:number
  ended?:'changed'|'done'
  grade?:Grade
  improved?:boolean
}

const tag='roadframe.drifts.v1'
const chainWindow=1.8
type Slip=Pick<Driver,'speed'|'heading'|'steering'|'handbrake'|'vx'|'vz'|'sliding'|'recovering'>
export function slip(d:Slip) {
  if(d.recovering || d.sliding || d.speed<5.2)return 0
  const sin=Math.sin(d.heading),cos=Math.cos(d.heading)
  const vx=d.vx??0,vz=d.vz??0
  const forward=sin*vx-cos*vz, across=cos*vx+sin*vz
  if(forward<3.2)return 0
  return Math.atan2(across,forward)*180/Math.PI
}

/** Visual slip and scored drift are separate. Wheel marks can appear on
 * any real slide. Points require a deliberate initiation, forward travel
 * and space to recover without leaning on the road constraint. */
export class Drifting {
  private store?:Store
  private previous?:Point
  private link=0
  private entry=0
  private grace=0
  private lastDirection=0
  private segment=0
  private dry=0
  private lastSource?:Source
  round?:Round
  chain=0
  distance=0
  multiple=1
  angle=0
  best=0
  record=0
  last=0
  message:'Banked'|'Chain lost'|'Best drift'='Banked'
  flash=0
  get lit() {return this.chain>=12 || this.flash>0}
  get meter() {return Math.max(0,Math.min(1,this.link/chainWindow))}
  constructor(store?:Store) {
    try {
      this.store=store??globalThis.localStorage
      const {best,record}=JSON.parse(this.store?.getItem(tag)??'{}')||{}
      const valid=(n:number)=>Number.isSafeInteger(n)&&n>0&&n<1e9?n:0
      this.best=valid(best)
      this.record=valid(record)
    } catch { /* session-only records */ }
  }
  private save() {
    try{this.store?.setItem(tag,JSON.stringify({best:this.best,record:this.record}))}catch { /* session-only */ }
  }
  private clear(){
    this.chain=this.distance=this.lastDirection=this.segment=this.entry=this.angle=this.dry=this.link=this.grace=0
    this.multiple=1
  }
  reset(){
    this.clear()
    this.last=this.flash=0
    this.previous=this.round=this.lastSource=undefined
  }
  begin(source:Source) {
    this.reset()
    this.round={source,elapsed:0,bank:0,chains:0,longest:0,top:0}
  }
  shift(dx:number,dz:number) {
    if(this.previous){this.previous.x+=dx;this.previous.z+=dz}
  }
  private settle(clean:boolean) {
    const value=Math.round(this.chain)
    if(value>=12) {
      this.last=value
      this.message=clean?'Banked':'Chain lost'
      this.flash=clean?1.85:1.16
      if(clean) {
        if(value>this.best) {this.best=value;this.message='Best drift';this.save()}
        if(this.round) {
          const r=this.round
          r.bank+=value
          r.chains++
          r.top=Math.max(r.top,value)
          r.longest=Math.max(r.longest,this.distance)
        }
      }
    }
    this.clear()
  }
  update(step:number,d?:Driver) {
    if(!d || !(step>0))return
    const dt=Math.min(.05,step)
    const run=this.round
    if(run?.ended)return
    if((run && !sameNetwork(run.source,d.source)) || (this.lastSource && !sameNetwork(this.lastSource,d.source))) {
      this.reset()
      if(run){this.round=run;run.ended='changed'}
      return
    }
    this.lastSource=d.source
    this.flash=Math.max(0,this.flash-dt)
    if(run && (run.elapsed>0 || Math.abs(d.speed)>.34)) run.elapsed=Math.min(heatSeconds,run.elapsed+dt)
    const ds=this.previous?Math.hypot(d.x-this.previous.x,d.z-this.previous.z):0
    this.previous={x:d.x,z:d.z}
    this.angle=slip(d)
    const a=Math.abs(this.angle)
    if(d.recovering || ds>dt*36+.05 || (d.sliding && Math.abs(d.speed)>2) || d.speed< -1.7) {
      this.settle(false)
    }else{
      this.entry=d.handbrake && Math.abs(d.steering??0)>.14?.38:Math.max(0,this.entry-dt)
      const sliding=(this.entry>0 || this.chain>0) && a>=8.5 && a<=69 && ds>.02
      if(sliding) {
        const direction=Math.sign(this.angle)
        const reversed=this.lastDirection && direction!==this.lastDirection
        if(reversed || this.dry>.32) {
          if(this.segment>2.2)this.multiple=Math.min(5,this.multiple+.5)
          this.segment=0
        }
        this.lastDirection=direction
        this.link=chainWindow
        this.grace=0
        this.dry=0
        this.distance+=ds
        this.segment+=ds
        this.chain+=ds*(2.2+a*.286)*(1+Math.min(.65,d.speed/50))*this.multiple
        this.flash=0
      }else if(this.chain>0) {
        this.dry+=dt
        this.link-=dt
        if(a>69)this.grace+=dt
        if(this.grace>.24)this.settle(false)
        else if(this.link<=0)this.settle(true)
      }
    }
    if(run && run.elapsed>=heatSeconds) {
      this.settle(true)
      run.grade=run.bank>=levels.Gold?'Gold':run.bank>=levels.Silver?'Silver':run.bank>=levels.Bronze?'Bronze':'Finish'
      run.ended='done'
      run.improved=run.bank>this.record
      if(run.improved){this.record=run.bank;this.save()}
    }
  }
}
