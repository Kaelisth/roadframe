import { topSpeed, type VehicleModel } from '../vehicle/garage'

export const quarterMile=402.336
const hundred=100/3.6
const splits=['to100','to200','to300','to400','sprint','quarter','kilometre','brake','peak'] as const
export type Split=typeof splits[number]
type Readings=Partial<Record<Split,number>>
type TimerPhase='off'|'waiting'|'armed'|'timing'|'runout'|'done'|'invalid'
type Invalid='motion'|'boundary'|'turn'|'reverse'|'short'
type Store=Pick<Storage,'getItem'|'setItem'>
export interface TimingSample {
  dt:number
  dx:number
  dz:number
  heading:number
  from:number
  speed:number
  braking:boolean
  handbrake?:boolean
  throttle:number
  sliding:boolean
  eligible:boolean
  model:VehicleModel
}

export const supportsSplit=(model:VehicleModel,k:Split)=>{
  if(k==='to300')return topSpeed(model)>=300
  return k!=='to400'&&k!=='sprint'||topSpeed(model)>=400
}

const key=(model:VehicleModel)=>'roadframe.accel.v1.'+model
const clamp=(n:number)=>Math.min(1,Math.max(0,n))
function local():Store|undefined {
  try{return globalThis.localStorage}catch{return undefined}
}
function bestTimes(store:Store|undefined,model:VehicleModel):Readings {
  const best:Readings={}
  try{
    const raw=JSON.parse(store?.getItem(key(model))??'null') as Readings|null
    for(const name of splits){
      const value=raw?.[name]
      if(supportsSplit(model,name) && typeof value==='number' && Number.isFinite(value) && value>0 &&
        value<=(name==='peak'?topSpeed(model)+.1:name==='brake'?350:120))best[name]=value
    }
  }catch{ /* A new run still works in private browsing. */ }
  return best
}

/** Optional standing-start timing, measured at the physics step. Local
 * displacements are taken before floating-origin movement. No absolute
 * coordinates, routes, driving history or frame timestamps are stored. */
export class LaunchTimer {
  phase:TimerPhase='off'
  reason:Invalid='motion'
  model:VehicleModel='gt'
  elapsed=0
  distance=0
  trap=0
  current:Readings={}
  previous:Readings={}
  private saved:Readings={}
  private readonly session=new Map<VehicleModel,Readings>()
  private yaw=0
  private cross=0
  private brakeAt=-1
  private rollout=0
  // A long-geared car may cross 400 after the standing kilometre.
  // Its clock runs independently so the 1 km result stays immutable.
  private fullTime=0
  private blockSprint=false
  private stopping=false
  get challenge(){
    if(!supportsSplit(this.model,'sprint'))return 'off'
    if(this.current.sprint)return 'complete'
    if(this.blockSprint)return 'missed'
    if(this.stopping)return 'stop'
    return this.current.to400?'brake':'go'
  }
  get sprintClock(){return this.fullTime}
  get fullDistance(){return this.covered}
  private covered=0
  constructor(private readonly store=local()){}
  get active(){return this.phase!=='off'}
  get recording(){return this.phase==='timing'||this.phase==='runout'}
  get braking(){return this.brakeAt>=0}

  open(model:VehicleModel) {
    this.model=model
    this.phase='waiting'
    this.distance=this.elapsed=this.cross=this.trap=this.rollout=this.covered=0
    this.brakeAt=-1
    this.blockSprint=this.stopping=false
    this.fullTime=0
    this.current={}
    this.previous=this.session.get(model)??bestTimes(this.store,model)
    this.saved={...this.previous}
  }
  close(){this.phase='off'}

  private commit() {
    let changed=false
    for(const name of splits) {
      const next=this.current[name],last=this.saved[name]
      if(next===undefined||next<=0)continue
      if(last===undefined||(name==='peak'?next>last:next<last)){
        this.saved[name]=next
        changed=true
      }
    }
    if(changed){
      this.session.set(this.model,this.saved)
      try{this.store?.setItem(key(this.model),JSON.stringify(this.saved))}catch{ /* Timing remains available. */ }
    }
  }

  interrupt(reason:Invalid='motion'){
    if(this.phase==='armed')this.phase='waiting'
    if(!this.recording)return
    this.reason=reason
    this.blockSprint=true
    this.stopping=false
    // Leaving the straight after a clean kilometre cannot spoil its time.
    this.phase=this.current.kilometre?'done':'invalid'
    this.brakeAt=-1
  }

  sample(f:TimingSample) {
    if(!this.active)return
    if(f.model!==this.model)this.open(f.model)
    if(this.phase==='invalid'||this.phase==='done')return
    if(!f.eligible){this.interrupt();return}
    if(!Number.isFinite(f.dt)||!(f.dt>0))return
    const dt=Math.min(.05,f.dt)
    const dist=Math.hypot(f.dx,f.dz)
    const hi=topSpeed(this.model)/3.6
    if(!Number.isFinite(dist+f.from+f.speed+f.heading)||Math.max(f.speed,f.from)>hi+.02||
        dist>dt*(Math.max(0,f.from,f.speed)+1.2)+.018){
      this.interrupt()
      return
    }
    if(this.phase==='waiting') {
      if(Math.abs(f.from)>.03)return
      this.phase='armed'
    }
    if(this.phase==='armed'){
      if(Math.abs(f.from)>.03||f.speed<-.03){this.phase='waiting';return}
      if(f.throttle<=0||f.speed<=.0001)return
      this.yaw=f.heading
      this.phase='timing'
    }

    if(f.sliding){this.interrupt('boundary');return}
    this.cross+=f.dx*Math.cos(this.yaw)+f.dz*Math.sin(this.yaw)
    if(Math.cos(f.heading-this.yaw)<.966||Math.abs(this.cross)>Math.max(7,(this.covered+dist)*.045)){
      this.interrupt('turn');return
    }
    const a=Math.max(0,f.from),b=Math.max(0,f.speed),runs=this.current
    const was=this.covered
    this.covered+=dist
    this.fullTime+=dt
    if(this.phase==='timing'){
      // Crossing times use speed at either end of the step. For a distance
      // split, integrate the same linear velocity and invert its integral.
      const atSpeed=(threshold:number)=>{
        const portion=clamp((threshold-a)/Math.max(1e-8,b-a))
        return this.elapsed+dt*portion
      }
      if(!runs.to100 && b>=hundred)runs.to100=atSpeed(hundred)
      if(!runs.to200 && b>=2*hundred)runs.to200=atSpeed(2*hundred)
      if(!runs.to300 && b>=3*hundred)runs.to300=atSpeed(3*hundred)
      const atDistance=(target:number)=>{
        const fraction=clamp((target-was)/Math.max(1e-8,dist))
        const speed=Math.sqrt(Math.max(0,a*a+(b*b-a*a)*fraction))
        const part=clamp(fraction*(a+b)/Math.max(1e-8,a+speed))
        return {seconds:this.elapsed+dt*part,speed}
      }
      if(!runs.quarter&&this.covered>=quarterMile) {
        const split=atDistance(quarterMile)
        runs.quarter=split.seconds
        this.trap=split.speed*3.6
      }
      this.distance=Math.min(1000,this.covered)
      if(this.covered>=1000){
        const line=atDistance(1000)
        this.rollout=this.fullTime-line.seconds
        runs.kilometre=this.elapsed=line.seconds
        runs.peak=Math.max(runs.peak??0,line.speed*3.6)
        this.phase='runout'
        this.commit()
      }else{
        this.elapsed+=dt
        runs.peak=Math.max(runs.peak??0,b*3.6)
      }
    }else{
      this.rollout+=dt
      if(this.rollout>12&&!this.braking&&!this.stopping){
        this.phase='done'
        this.commit()
        return
      }
    }
    if(supportsSplit(this.model,'sprint')){
      // Full throttle through the marker, then one uninterrupted stop.
      // Reaction time and any coasting count in the combined time.
      const first=!runs.to400 && b>=4*hundred
      const terminal=(runs.peak??0)<hi*3.6-.001 && b>=hi-.0001
      runs.peak=Math.max(runs.peak??0,b*3.6)
      if(first)runs.to400=this.fullTime-dt+dt*clamp((4*hundred-a)/Math.max(1e-8,b-a))
      if((first||terminal)&&this.phase==='runout')this.commit()
      if(f.handbrake){this.blockSprint=true;this.stopping=false}
      if(runs.to400&&!this.blockSprint){
        if(f.braking)this.stopping=true
        else if(this.stopping){
          this.stopping=false
          this.blockSprint=true
        }
      }
    }

    // A single uninterrupted pedal application across the 100 km/h line.
    // Release, handbrake, or a wall must never produce a record stop.
    if(f.braking && !f.handbrake && a>=hundred && b<hundred){
      this.brakeAt=was+dist*clamp((a*a-hundred*hundred)/Math.max(1e-8,a*a-b*b))
    }else if(!f.braking||f.handbrake)this.brakeAt=-1
    if(b<=.03 && this.elapsed>.2){
      if(!runs.to100&&!runs.quarter){this.interrupt('short');return}
      if(this.braking)runs.brake=this.covered-this.brakeAt
      if(this.stopping && this.braking && runs.to400)runs.sprint=this.fullTime
      this.stopping=false
      this.brakeAt=-1
      this.phase='done'
      this.commit()
    }else if(f.speed<-.03)this.interrupt('reverse')
    else if(this.elapsed>=120)this.interrupt('short')
  }
}
