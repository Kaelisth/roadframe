import plan from '../data/atlas/harbour/lap.bin?url&inline'
import { CIRCUITS } from '../core/cities'
import { WORLD_SIZE,type LocalFrame } from '../core/geo'
import { roadSurfaceY } from './roadSurface'

export const marina=CIRCUITS[0]
const cells=2048,mask=cells-1
export const tunnelEntry=1513,tunnelExit=1862
export const datum=roadSurfaceY('primary',0)
export const harbourBends=[
  [0,'Albert Ier'],[218,'Sainte Dévote'],[374,'Beau Rivage'],[761,'Massenet'],
  [898,'Casino'],[1123,'Mirabeau Haute'],[1252,'Grand Hôtel'],[1346,'Mirabeau Bas'],
  [1432,'Portier'],[1679,'Tunnel'],[2083,'Nouvelle Chicane'],[2366,'Tabac'],
  [2525,'Louis Chiron'],[2689,'Piscine'],[2912,'La Rascasse'],[3002,'Anthony Noghès'],
] as const
export const sectors=[0,1004,2212] as const
const streets:[number,string][]=[
  [255,'Boulevard Albert Ier'],[637,"Avenue d'Ostende"],[833,'Avenue de Monte-Carlo'],
  [933,'Place du Casino'],[1284,'Avenue des Spélugues'],[1457,'Avenue Princesse Grace'],
  [2106,'Boulevard Louis II'],[2310,'Quai des États-Unis'],[2904,'Route de la Piscine'],
  [2964,'Quai Antoine Ier'],[3060,'Avenue du Port'],[3500,'Boulevard Albert Ier'],
]
export function streetAt(s:number){return streets.find(([end])=>s<end)![1]}

export interface Section {
  x:number;z:number;y:number;s:number
  tx:number;tz:number
  slope:number; width:number
  bend:number
}
const unit=WORLD_SIZE*Math.cos(marina.lat*Math.PI/180)
export function chart(frame:LocalFrame) {
  const {x,z}=frame.toLocal(marina.lon,marina.lat)
  return {x,z,scale:frame.tileSize(0)/unit}
}

const clamp=(x:number)=>Math.min(1,Math.max(0,x))
function ramp(x:number){const t=clamp(x);return t*t*(3-2*t)}
const slot=(a:number,b:number)=>a*4096+b

/** A single ordered cross section table underlies the tyre contacts,
 * rendered ribbons, temporary armco, timing line and the public road graph.
 * Positive lateral metres are to a driver's right in the direction of travel. */
class Circuit {
  readonly rows:Section[]=[]
  readonly length:number
  private readonly grid=new Map<number,number[]>()
  constructor() {
    const text=atob(plan.slice(plan.indexOf(',')+1))
    if(text.length!==8*cells)throw new Error('Incomplete circuit')
    const short=(k:number)=>(text.charCodeAt(k)|text.charCodeAt(k+1)<<8)<<16>>16
    let x=0,z=0,length=0
    const q=this.rows
    for(let i=0;i<cells;i++){
      x+=short(i*8)/1024
      z+=short(i*8+2)/1024
      if(i)length+=Math.hypot(x-q[i-1].x,z-q[i-1].z)
      q.push({x,z,s:length,y:short(i*8+4)/512,width:short(i*8+6)/512,tx:0,tz:0,slope:0,bend:0})
      const u=Math.floor(x/23),v=Math.floor(z/23)
      for(let a=u-1;a<=u+1;a++)for(let b=v-1;b<=v+1;b++){
        const key=slot(a,b)
        let list=this.grid.get(key)
        if(!list)this.grid.set(key,list=[])
        list.push(i)
      }
    }
    this.length=length+Math.hypot(x,z)
    for(let i=0;i<cells;i++){
      const a=q[(i-1)&mask],b=q[(i+1)&mask],p=q[i]
      const d=Math.hypot(b.x-a.x,b.z-a.z)
      p.tx=(b.x-a.x)/d;p.tz=(b.z-a.z)/d;p.slope=(b.y-a.y)/d
    }
    for(let i=0;i<cells;i++){
      const a=q[(i-3)&mask],b=q[(i+3)&mask]
      q[i].bend=(a.tx*b.tz-a.tz*b.tx)*cells/(6*this.length)
    }
  }
  at(distance:number,side=0,rise=0):Section {
    const s=((distance%this.length)+this.length)%this.length
    let i=Math.floor(s*cells/this.length)
    while(i>0&&this.rows[i].s>s)i--
    while(i+1<cells&&this.rows[i+1].s<=s)i++
    const a=this.rows[i],b=this.rows[(i+1)&mask]
    const t=(s-a.s)/((b.s||this.length)-a.s),u=1-t
    const tx=u*a.tx+t*b.tx,tz=u*a.tz+t*b.tz
    return {s,x:a.x*u+b.x*t-tz*side,z:a.z*u+b.z*t+tx*side,y:a.y*u+b.y*t+rise,
      width:a.width*u+b.width*t,slope:a.slope*u+b.slope*t,bend:a.bend*u+b.bend*t,tx,tz}
  }
  nearest(x:number,z:number) {
    let best=Infinity,i=0,part=0
    const bucket=this.grid.get(slot(Math.floor(x/23),Math.floor(z/23)))
    if(!bucket)return
    for(let j=0;j<bucket.length;j++){
      const k=bucket[j],a=this.rows[k],b=this.rows[(k+1)&mask]
      const dx=b.x-a.x,dz=b.z-a.z
      const t=clamp(((x-a.x)*dx+(z-a.z)*dz)/(dx*dx+dz*dz))
      const r=x-a.x-t*dx,v=z-a.z-t*dz,d=r*r+v*v
      if(d<best){best=d;i=k;part=t}
    }
    const a=this.rows[i],b=this.rows[(i+1)&mask]
    // Project into the strip bounded by the two normal planes. This
    // avoids pitching the car to the next sample while changing lanes
    // in a very tight corner on a steep descent.
    const l0=(x-a.x)*a.tx+(z-a.z)*a.tz
    const l1=(b.x-x)*b.tx+(b.z-z)*b.tz
    if(l0+l1>.001)part=clamp(l0/(l0+l1))
    return {i,s:a.s+part*((b.s||this.length)-a.s),y:a.y+part*(b.y-a.y),distance:Math.sqrt(best)}
  }
}
let packed:Circuit|undefined
export function circuit(){return packed??=new Circuit()}

// Distance, bearing from the car (east of south), horizontal/vertical
// ratio. A constant south-west view is behind the Casino and the hotel.
// These easings were tested against the full-resolution street envelope.
// On the two open quays the same long lens can show the harbour skyline.
const overlooks=[
  [0,72,.87],[364,75,.89],[524,75,.58],[610,75,.87],
  [725,112,.568],[748,113,.568],[811,117,.071],[831,127,.071],
  [910,144,.83],[971,149,.86],[1029,147,.866],[1141,77,.092],
  [1160,66,.11],[1231,41,.733],[1253,43,.618],[1314,65,.09],
  [1361,111,.12],[1403,121,.465],[1448,151,.572],[1491,177,.891],
  [1855,117,.7],[1900,110,.641],[1949,105,.756],[1993,105,.805],
  [2239,68,.91],[2721,70,.91],[2926,115,.895],[3032,106,.812],
  [3200,72,.87],[3309,72,.87],
] as const

export function overlook(s:number){
  let i=1
  while(i<overlooks.length-1&&overlooks[i][0]<s)i++
  const [a,x,r]=overlooks[i-1],[b,y,q]=overlooks[i]
  const f=ramp((s-a)/(b-a))
  const angle=(x+(y-x)*f)*Math.PI/180
  const tilt=r+(q-r)*f
  const h=116/Math.sqrt(1+tilt*tilt)
  return {dx:Math.sin(angle)*h*tilt,dz:Math.cos(angle)*h*tilt,h,lead:Math.min(3,tilt*4)}
}

/** Isolate the event's vertical datum from ordinary city/free-roam tiles.
 * This is essential under the hotel, where the surveyed surface includes
 * several storeys of occupied buildings immediately above the tunnel. */
export class CircuitFrame {
  readonly pose:ReturnType<typeof chart>
  constructor(frame:LocalFrame){this.pose=chart(frame)}
  near(x:number,z:number){
    const p=this.pose
    return circuit().nearest((x-p.x)/p.scale,(z-p.z)/p.scale)
  }
  overlook(car:{x:number;z:number}){return overlook(this.near(car.x,car.z)?.s??0)}
  elevation(x:number,z:number){return (this.near(x,z)?.y??0)-datum}
  /** A low eye, including an orbit, has to stay inside the same piece of
   * armco as the subject. Test the camera footprint in route metres. */
  confine(eye:{x:number;z:number}) {
    const anchor=this.near(eye.x,eye.z)
    if(!anchor)return
    const c=circuit().at(anchor.s),p=this.pose
    const dx=(eye.x-p.x)/p.scale-c.x,dz=(eye.z-p.z)/p.scale-c.z
    const across=dz*c.tx-dx*c.tz
    const edge=c.width*.5-.38
    const t=Math.max(0,Math.abs(across)-edge+.52)
    const diff=Math.sign(across)*(t>=1.04?t-.52:t*t/2.08)*p.scale
    eye.x+=diff*c.tz
    eye.z-=diff*c.tx
  }
  exposure(car:{x:number;z:number}){
    const s=this.near(car.x,car.z)?.s??0
    const tunnel=ramp(Math.min(s-tunnelEntry+2,tunnelExit-s+2)/11)
    const compact=ramp(Math.min(s-tunnelEntry+55,tunnelExit-s+65)/32)
    return {tunnel,shelter:tunnel,compact}
  }
}
