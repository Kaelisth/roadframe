import { airResistance, garage, shaftLoad, topSpeed, type VehicleModel } from '../vehicle/garage'
import type { CupChange, Division, Place } from './cup'
import { pointAt } from './itinerary'
import { gateRadius } from './regularity'
import type { Route, RoutePoint } from './roadGraph'
import type { Driver, Session } from './session'

/** Starting order is the reverse of the drivers' pace on fast roads.
 * A wider line in a bend trades distance for a larger turn radius. */
export const opponents=[
  {name:'Sol',number:35,tint:'#ffd356',top:.906,corner:1.03,power:.93,reaction:.21},
  {name:'Kai',number:8,tint:'#38e4cc',top:.956,corner:1.14,power:1.07,reaction:.14},
  {name:'Rei',number:91,tint:'#ff577e',top:1,corner:.96,power:1,reaction:.078},
] as const
export type Competitor=0|1|2

export interface RacePose {
  id:Competitor
  x:number; y:number; z:number; absolute?:boolean
  heading:number; pitch:number; roll:number; steer:number
  speed:number; braking:boolean; spin:number
  s:number; lane:number
  finish?:number
}
interface Racer extends RacePose {
  pass:0|1|-1
  commit:number
  splits:number[]
}

const clamp=(v:number,a:number,b:number)=>Math.max(a,Math.min(b,v))
const angle=(v:number)=>Math.atan2(Math.sin(v),Math.cos(v))
const toward=(x:number,y:number,step:number)=>x+clamp(y-x,-step,step)
const spacing=2.5
function bearing(a:RoutePoint,b:RoutePoint){
  return Math.atan2(b.x-a.x,a.z-b.z)
}
export function gridHeading(route:Route){
  return bearing(route.path[0],pointAt(route,Math.min(route.length,6.4)))
}

interface Line {
  limit:Float32Array
  turn:Float32Array
  side:Float32Array
  room:Float32Array
}
/** One short speed envelope per entry on the grid. A backwards braking
 * pass limits the speed before the corner. Nothing here depends on the
 * player's lap time or the frame rate. */
function survey(route:Route,id:Competitor,division:Division,model:VehicleModel):Line {
  const n=Math.max(2,Math.ceil(route.length/spacing)+1)
  const limit=new Float32Array(n),turn=new Float32Array(n)
  const room=new Float32Array(n),side=new Float32Array(n)
  const tune=opponents[id],pro=division==='pro'
  const redline=topSpeed(model)/3.6,car=garage[model]
  const deceleration=pro?car.brakes*.812:7.6
  const grip=pro?9.2*clamp(car.grip/14,.79,1.32):5.8
  for(let i=n-1;i>=0;i--) {
    const s=i*spacing
    const ahead=pointAt(route,s+6),p=pointAt(route,s),behind=pointAt(route,s-6)
    const theta=p.s>.01&&route.length-p.s>.01?angle(bearing(p,ahead)-bearing(behind,p)):0
    const curvature=Math.abs(theta)/Math.max(4,(ahead.s-behind.s)*.5)
    const clear=Math.min(p.width,ahead.width,behind.width)
    const width=clamp((clear-4.3)/5.8,0,1)
    // Club is an introductory field. In Pro, wide straights are now
    // power-limited, with a smaller envelope on narrow local links.
    const clearRun=p.expressLane||p.kind==='motorway'||p.kind==='trunk'||route.lap
    const opening=clearRun?.77+.23*width:.38+.62*width
    const access=p.kind==='service'?.44:p.kind==='minor'?.72:1
    const pace=(pro?redline*.978*Math.min(access,opening):15.9+width*5.9)*tune.top
    const corner=Math.sqrt(grip*tune.corner/Math.max(.00001,curvature))
    const vmax=clamp(corner,3.65,pace)
    const braking=i+1<n?Math.sqrt(limit[i+1]**2+2*spacing*deceleration):pace
    limit[i]=Math.min(vmax,braking)
    turn[i]=theta
    room[i]=Math.max(0,Math.min(3.65,clear*.5-1.27)-Math.min(1,Math.abs(theta))*.67)
    // Look through multiple bends. Approach on the outside and clip
    // a late apex. The driver is still bounded by the physical corridor.
    side[i]=clamp(theta*2.9-(turn[i+5]??0)*1.75,-1,1)
    if(i+1<n)room[i]=Math.min(room[i],room[i+1]+.28)
  }
  return {limit,turn,side,room}
}
function value(a:Float32Array,s:number) {
  const u=clamp(s/spacing,0,a.length-1)
  const i=Math.floor(u)
  return a[i]+((a[i+1]??a[i])-a[i])*(u-i)
}

export function raceFinish(check:RoutePoint,controlled:boolean){
  return Math.max(0,check.s-gateRadius(check,controlled))
}

export interface Entry {id:Competitor|'player';s:number;finish?:number}

/** Four-place non-contact racing. AI use metres on the same route that
 * produced the player's gates. Visual poses are derived from the live
 * path each frame, so no separate world origin or tile ownership is needed. */
export class Race {
  readonly cars:Racer[]
  readonly sequence:Entry[]=[]
  private readonly line:Line[]
  private readonly timing:number[]
  private readonly home:number
  private player:Entry={id:'player',s:0}
  private lateral=0
  private near=false
  private elapsed=0
  private readonly end:number
  private start=3
  private inWake=false
  award?:CupChange
  private readonly redline:number
  constructor(readonly route:Route,checks:readonly RoutePoint[],readonly division:Division,side:1|-1,
    private readonly model:VehicleModel='gt') {
    this.redline=topSpeed(model)/3.6
    this.timing=checks.map(p=>route.lap?p.s:raceFinish(p,!!route.controls))
    this.end=this.timing.at(-1)??route.length
    this.home=-side
    this.line=opponents.map((_,i)=>survey(route,i as Competitor,division,model))
    this.cars=opponents.map((_,i)=>{
      const s=(3-i)*Math.min(6.57,this.end*.115)
      const lane=this.home*(i===1?-1:1)*Math.min(1.54,value(this.line[i].room,s))
      return {id:i as Competitor,s,lane,pass:0,commit:i===1?1.34:.62,
        x:0,y:0,z:0,heading:0,pitch:0,roll:0,steer:0,speed:0,spin:0,braking:false,splits:[]}
    })
    this.refresh()
  }
  get locked(){return this.start>0}
  get countdown(){return Math.ceil(this.start)}
  get clock(){return this.elapsed}
  get place(){return (1+this.sequence.indexOf(this.player)) as Place}
  get finished(){return this.player.finish!==undefined}
  get drafting(){return this.inWake}
  get gap(){
    const p=this.player
    return this.place===1?p.s-this.sequence[1].s:p.s-this.sequence[this.place-2].s
  }
  split(index:number,seconds:number){
    const t=Math.min(...this.cars.map(c=>c.splits[index]??Infinity))
    return Number.isFinite(t)?seconds-t:undefined
  }
  private refresh(){
    for(const c of this.cars)this.pose(c)
    this.sequence.length=0
    this.sequence.push(this.player,...this.cars)
    this.sequence.sort((a,b)=>(a.finish??Infinity)-(b.finish??Infinity)||(a.finish!==undefined?0:b.s-a.s))
  }

  /** Hold the grid with the same simulation step as the car. No hidden
   * wall-clock timeout, so a menu or a background tab freezes the lights. */
  tickLights(dt:number) {
    if(!this.locked)return false
    this.start=Math.max(0,this.start-clamp(dt,0,.05))
    if(this.start<1e-6)this.start=0
    return true
  }
  private pose(car:Racer) {
    const {s}=car,route=this.route
    const p=pointAt(route,s),a=pointAt(route,s-1.68),b=pointAt(route,s+1.68)
    const heading=bearing(a,b)
    const offset=clamp(car.lane,-Math.max(0,p.width/2-1.17),Math.max(0,p.width/2-1.17))
    // Filter the centre at a vertex only. Short MVT fragments should
    // never push a wheel off the inner edge of the road.
    const mix=Math.min(1,Math.abs(s-a.s)/1.68,Math.abs(b.s-s)/1.68)*.14
    car.x=p.x+mix*(a.x+b.x-2*p.x)+Math.cos(heading)*offset
    car.z=p.z+mix*(a.z+b.z-2*p.z)+Math.sin(heading)*offset
    car.y=p.y
    car.absolute=p.absolute
    car.heading=heading+car.steer
    car.pitch=Math.atan2(b.y-a.y,Math.max(.01,b.s-a.s))
    car.roll=clamp(-value(this.line[car.id].turn,s)*car.speed*.008,-.056,.056)
  }
  shift(){this.refresh()}

  private playerSpeed=0
  private drive(c:Racer,dt:number){
    const data=this.line[c.id],spec=opponents[c.id],pro=this.division==='pro'
    const car=garage[this.model]
    const ratio2=(c.speed/this.redline)**2
    const acceleration=pro?
      car.acceleration*shaftLoad(c.speed,this.redline)*spec.power-airResistance(car.acceleration,ratio2)
      :6.55*spec.power
    const braking=pro?car.brakes*.978*(1+.24*ratio2):9.6
    if(this.elapsed<spec.reaction)return
    const room=value(data.room,c.s)
    const ahead=Math.min(room,value(data.room,c.s+6+c.speed*.42))
    let target=value(data.limit,c.s)
    let lane=(this.home*(c.id===1?-1:1))*Math.min(room*.68,1.36)
    const corner=value(data.side,c.s)
    lane=lane*(1-Math.abs(corner))+corner*room*.76
    // Reserve the inside or outside lane for long enough to make a pass.
    // Check both the current and the predicted positions, including a car
    // coming up from behind. There is no player-position-based speed bonus.
    c.commit=Math.max(0,c.commit-dt)
    let leader=Infinity,slow=0,otherLane=0,left=true,right=true
    let beside=false
    const see=(s:number,offset:number,speed:number)=>{
      const d=s-c.s
      if(d< -Math.max(14,(speed-c.speed)*.75)||d>Math.max(42,(c.speed-speed)*1.35))return
      const future=d+(speed-c.speed)*.68
      if((d>=-5 || future>=-5) && (d<8 || future<8)){
        if(Math.abs(offset-ahead)<2.11)right=false
        if(Math.abs(offset+ahead)<2.11)left=false
        if(Math.abs(d)<6.3 && Math.abs(offset-c.lane)>1.7)beside=true
      }
      if(d>0 && d<leader && Math.abs(offset-c.lane)<2.09 && d<Math.max(9,6+(target-speed)*2.1)){
        leader=d;slow=speed;otherLane=offset
      }
    }
    for(const car of this.cars)if(car!==c && !car.finish)see(car.s,car.lane,car.speed)
    if(this.near)see(this.player.s,this.lateral,this.playerSpeed)
    if(leader<Infinity && ahead>1.08 && (left||right) && !c.commit){
      c.pass=left&&right?(otherLane<=0?1:-1):left?-1:1
      c.commit=1.65
    }else if(!c.commit&&!beside)c.pass=0
    if(c.pass)lane=room*c.pass*.94
    else if(beside)lane=clamp(c.lane,-room,room)
    if(leader<Infinity){
      // Tight streets are explicitly non-contact. Don't park the grid
      // behind a player who stops in a single lane.
      const headway=Math.max(0,leader-5.25)
      target=Math.min(target,Math.max(4,slow+headway*.8-Math.max(0,5.25-leader)*2))
    }
    const shift=c.lane
    c.lane=clamp(toward(c.lane,lane,Math.min(2.7,c.speed*.23)*dt),-room,room)
    const yaw=clamp(Math.atan2(c.lane-shift,Math.max(.001,c.speed*dt)),-.205,.205)
    c.steer+=(yaw-c.steer)*(1-Math.exp(-7.4*dt))
    const last=c.speed
    c.speed=toward(last,target,(last<target?acceleration:braking)*dt)
    c.braking=c.speed<last-.5*dt
    const dist=(last+c.speed)*.5*dt
    const was=c.s
    c.spin=(c.spin-dist/.348)%(2*Math.PI)
    c.s=Math.min(this.route.length,was+dist)
    while(c.splits.length<this.timing.length && c.s>=this.timing[c.splits.length]){
      const fraction=clamp((this.timing[c.splits.length]-was)/Math.max(.000001,dist),0,1)
      c.splits.push(this.elapsed+fraction*dt)
    }
    if(!c.finish && c.s>=this.end)c.finish=c.splits.at(-1)??this.elapsed+dt
  }

  step(dt:number,driver:Driver,session:Session) {
    if(this.locked||this.finished||dt<=0||session.ended)return
    dt=Math.min(.05,dt)
    const progress=session.guide
    this.near=!driver.recovering&&!progress.lost&&!session.redirect
    this.inWake=false
    if(this.near){
      // A nearby overpass or a missed gate must not steal a position.
      const s=this.player.s=clamp(progress.cursor,0,this.timing[session.stage]??this.end)
      const here=pointAt(this.route,s)
      const heading=bearing(pointAt(this.route,s-1.5),pointAt(this.route,s+1.5))
      this.lateral=(driver.x-here.x)*Math.cos(heading)+(driver.z-here.z)*Math.sin(heading)
      this.playerSpeed=driver.speed
      this.near=Math.abs(this.lateral)<here.width*.5+1 && Math.abs(angle(heading-driver.heading))<.92
      if(this.near && driver.speed>6) {
        this.inWake=this.cars.some(c=>!c.finish && c.s-s>4.7 && c.s-s<20 &&
          Math.abs(this.lateral-c.lane)<1.24 && Math.abs(angle(c.heading-driver.heading))<.23)
      }
    }
    const steps=Math.ceil(dt*60)
    for(let i=0;i<steps;i++){
      for(const car of this.cars)if(car.s<this.route.length)this.drive(car,dt/steps)
      this.elapsed+=dt/steps
    }
    if(session.result){
      this.player.finish=this.elapsed
      this.player.s=this.end
      this.inWake=false
    }
    this.refresh()
    if(session.result){
      const medals=['Gold','Silver','Bronze','Finish'] as const
      session.result={seconds:this.elapsed,grade:medals[this.place-1],value:this.place}
    }
  }
}
