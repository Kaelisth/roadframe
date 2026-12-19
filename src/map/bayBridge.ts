import { LocalFrame, WORLD_SIZE, mercatorOf, tileCorner } from '../core/geo'
import alignments from '../data/atlas/habitat/i80.json'
import survey from '../data/city/suspension.json'
import type { Crossing } from './eastRiver'
import { islandRamps,islandLink } from './islandRamps'
import { Grade } from './grade'
import { roadSurfaceY } from './roadSurface'
import type { TileId } from './types'

type Point={x:number;z:number}
export type BayWay='west'|'east'
export const bayCity={lat:37.7913,lon:-122.4014}
const base=mercatorOf(bayCity.lon,bayCity.lat)
const cos=Math.cos(bayCity.lat*Math.PI/180)
export const bayAngle=Math.atan2(1800,2128)
const dx=Math.sin(bayAngle),dz=-Math.cos(bayAngle)
const x0=1203,z0=256
export const bayWidth=17.86
let ground:Grade|undefined

/** One continuous survey coordinate along the SW -> NE axis. The east
 * viaduct turns progressively east, yet remains single-valued in u. */
export function pointST(u:number,t:number){
  return {x:x0+dx*u-dz*t,z:z0+dz*u+dx*t}
}
export function bayST(x:number,z:number){
  return {u:(x-x0)*dx+(z-z0)*dz,t:(z-z0)*dx-(x-x0)*dz}
}
function smooth(x:number) {return x<0?0:x>1?1:x*x*(3-2*x)}

function interval(knots:number[][],u:number){
  let a=0,b=knots.length-1
  while(a+1<b){
    const i=(a+b)>>1
    if(u<knots[i][0])b=i
    else a=i
  }
  return a
}

function interpolate(curve:number[][],u:number) {
  const i=interval(curve,u)
  const [a,h,k]=curve[i],[b,g,m]=curve[i+1]
  const l=b-a,t=(u-a)/l
  if(t<=0)return h+k*(u-a)
  if(t>=1)return g+m*(u-b)
  return h+(g-h)*t*t*(3-2*t)+l*t*(1-t)*((1-t)*k-t*m)
}

export function bayLevel(u:number,way:BayWay='west'){
  if(way==='east'&&u>=3380)return interpolate(survey.tail,u)
  const h=interpolate(survey.top,u)
  if(way==='west')return h
  const lower=h-survey.gap
  if(u<=3170)return lower
  return lower+(interpolate(survey.tail,u)-lower)*smooth((u-3170)/210)
}

/** Fit the measured truss centre once for both levels. Return gently to
 * the two distinct, signed motorway alignments before the slip roads. */
function rawSide(u:number,way:BayWay){
  const track=alignments[way],j=interval(track,u)
  const [a,b]=track[j],[c,d]=track[j+1]
  return b+(d-b)*((u-a)/(c-a))
}
export function baySide(u:number,way:BayWay='west'){
  const centre=2.974+.000343*u
  if(u>=-245&&u<=3090)return centre
  const t=rawSide(u,way)
  return t+(centre-t)*smooth(Math.min((u+444)/199,(3260-u)/170))
}
export function bayPoint(u:number,way:BayWay='west',side=0){
  const t=baySide(u,way)
  if(!side)return pointST(u,t)
  // On bends the section normal is no longer parallel to the transverse axis.
  const slope=(baySide(u+1.5,way)-baySide(u-1.5,way))/3
  const d=side/Math.hypot(1,slope)
  return pointST(u-d*slope,t+d)
}

/** The player, debug lines and route records use height above the terrain.
 * A beam or a tyre on a bridge needs the level in the absolute datum,
 * even over the 104 m hill. The two expressions share one profile. */
function terrain(x:number,z:number) {
  if(x>4000||x< -2400||z>2400||z< -3340)return 0
  ground??=Grade.at(new LocalFrame(bayCity.lon,bayCity.lat))
  return ground!.elevation(x,z)
}
export function bayHeight(axis:Crossing,x:number,z:number,absolute:boolean) {
  const u=axis.offset+x*axis.east+z*axis.south
  const way=axis.bay!
  let amount=smooth(Math.min((u+(way==='west'?1135:1018))/290,(6494-u)/268))
  const ramp=axis.bayRamp
  if(ramp){
    const v=axis.transverse!-x*axis.south+z*axis.east
    if('island' in ramp){
      // Stay exactly level with the parent carriageway while there is
      // shared asphalt. Beyond the gore, ease to the far landing. The
      // raw island ground can drop by 40 m under an elevated off-ramp.
      const route=islandRamps[ramp.island],s=route.station(u,v).s
      const f=smooth((s-route.hold)/(route.length-route.hold))
      const end=pointST(route.u,route.t),p=pointST(u,v)
      const bed=terrain(p.x,p.z)
      const land=terrain(end.x,end.z)
      const blend=smooth((route.length-s-.35)/7)
      const street=bed+blend*(land-bed)+roadSurfaceY('motorway',0)
      const height=bayLevel(u,way)*(1-f)+street*f-axis.bias!
      return height-(absolute?0:bed)
    }
    amount*=smooth(((u-ramp.u)*ramp.du+(v-ramp.v)*ramp.dv-.065)/.79)
  }
  const target=bayLevel(u,way)-axis.bias!
  if(absolute&&amount===1)return target
  const t=axis.transverse!-x*axis.south+z*axis.east
  const y=terrain(x0+dx*u-dz*t,z0+dz*u+dx*t)
  return (absolute?y:0)+(target-y)*amount
}

export function bayAxis(id:TileId,size:number){
  const corner=tileCorner(id)
  const x=(corner.x-base.x)*cos,z=(corner.z-base.z)*cos
  const factor=WORLD_SIZE/2**id.z*cos/size
  const length=size*factor
  if(x+length<184||z+length< -3650||x>7160||z>1350)return
  const {u:offset,t:transverse}=bayST(x,z)
  const east=dx*factor,south=dz*factor
  return {
    axis(way:BayWay,layer:number):Crossing{
      return {offset,transverse,east,south,bay:way,bias:roadSurfaceY('motorway',layer)}
    },
    island(path:Point[],sign:number,layer:number){
      if(!sign||path.length<2)return
      const toBridge=({x,z}:Point):[number,number]=>[offset+x*east+z*south,transverse-x*south+z*east]
      const [u,t]=toBridge(path[0])
      if(u<3110||u>3630||Math.abs(t)>116)return
      const points=path.map(toBridge)
      const island=islandLink(points,sign)
      if(island===undefined)return
      const link=islandRamps[island]
      const corrected=path.slice()
      const k=1/(factor*factor)
      for(const i of [0,path.length-1]){
        const [s,v]=points[i]
        if(link.station(s,v).s>1)continue
        // The two decks use a common measured truss alignment in
        // the tunnel. Move the merge node with its actual carriageway.
        const diff=baySide(s,link.way)-v
        if(Math.abs(diff)>2.6)continue
        corrected[i]={x:path[i].x-south*diff*k,z:path[i].z+east*diff*k}
      }
      const axis:Crossing={...this.axis(link.way,layer),bayRamp:{island}}
      return {points:corrected,axis}
    },
    /** The SF approaches share OSM nodes with the elevated motorway.
     * Grounding the feeders right up to that node leaves a 6–15 m step.
     * Match the signed endpoint and tangent, never a projected crossing. */
    ramp(path:Point[],sign:number,layer:number):Crossing|undefined{
      if(!sign||path.length<2)return
      for(const way of ['east','west'] as const){
        const atEnd=(way==='east')===(sign>0)
        const a=path[atEnd?0:path.length-1],b=path[atEnd?path.length-1:0]
        const c=path[atEnd?path.length-2:1]
        const end=offset+b.x*east+b.z*south
        const freeway=way==='east'&&layer===1&&Math.abs(end+904.77)<6
        if(!freeway&&(end< -557||end> -420))continue
        const side=transverse-b.x*south+b.z*east
        if(Math.abs(side-baySide(end,way))>.52)continue
        const dx=b.x-c.x,dz=b.z-c.z
        if(dx*east+dz*south<.62*factor*Math.hypot(dx,dz))continue
        const u=offset+a.x*east+a.z*south,v=transverse-a.x*south+a.z*east
        const du=end-u,dv=side-v,d=du*du+dv*dv
        if(d<35**2||d>(freeway?560:280)**2)continue
        return {...this.axis(way,layer),bayRamp:{u,v,du:du/d,dv:dv/d}}
      }
    },
    match(path:Point[],sign:number,layer:number){
      const u=(p:Point)=>offset+p.x*east+p.z*south
      const v=(p:Point)=>transverse-p.x*south+p.z*east
      const a=u(path[0]),b=u(path[path.length-1])
      if(Math.abs(a-b)<.012)return
      const way:BayWay=(b-a)*(sign||1)>0?'east':'west'
      const track=alignments[way]
      if(Math.min(a,b)>track[track.length-1][0]-.32||Math.max(a,b)<track[0][0]+.32)return
      // A merge, parallel ramp or an off-axis link can share one endpoint.
      // Require a match along the interior, including in overlapping tiles.
      let matched=false
      for(let i=1;i<path.length;i++){
        const lo=path[i-1],hi=path[i]
        const a=u(lo),b=u(hi)
        if((b-a)*(sign||1)*(way==='east'?1:-1)<-.02)return
        for(const t of [0,.5,1]){
          const d=a+(b-a)*t
          if(d<track[0][0]-1||d>track[track.length-1][0]+1)continue
          if(Math.abs(v(lo)+(v(hi)-v(lo))*t-rawSide(d,way))>2.4)return
          matched=true
        }
      }
      if(!matched)return
      // Sample in survey coordinates *before* clipping to the z15 cell.
      const points:Point[]=[]
      const add=(d:number,lateral:number)=>{
        const diff=d-offset,off=lateral-transverse,k=1/(factor*factor)
        points.push({x:(east*diff-south*off)*k,z:(south*diff+east*off)*k})
      }
      for(let i=1;i<path.length;i++){
        const lo=path[i-1],hi=path[i]
        const a=u(lo),b=u(hi),c=v(lo),d=v(hi)
        const n=Math.ceil(Math.hypot(hi.x-lo.x,hi.z-lo.z)/5)
        for(let j=i===1?0:1;j<=n;j++){
          const k=j/n,s=a+(b-a)*k
          add(s,s>=-444&&s<=3260?baySide(s,way):c+(d-c)*k)
        }
      }
      if(points.length>=2)return {points,axis:this.axis(way,layer)}
    },
  }
}

export const skyExposure={shelter:0,tunnel:0,compact:0}

/** A soft handoff at the mouths keeps headlamps, spray and reverberation
 * in the same place as the actual structure. Climb away later than the
 * rear camera, which is behind the driver and has a longer field of view. */
export function exposure(axis:Crossing|undefined,car:Point) {
  if(axis?.viaduct){
    const v=axis.viaduct
    const t=Math.max(0,Math.min(1,axis.offset+car.x*axis.east+car.z*axis.south))
    return {shelter:v.shelter+v.change*t,tunnel:0,compact:v.low+v.approach*t}
  }
  if(!axis?.bay)return skyExposure
  const u=axis.offset+car.x*axis.east+car.z*axis.south
  const tunnel=smooth(Math.min(u-2909,3089-u)/15)
  const east=axis.bay==='east'
  const deck=east?smooth(Math.min(u+542,3390-u)/102):0
  const shelter=Math.max(tunnel,deck)
  const compact=east?smooth(Math.min(u+771,3660-u)/156):smooth(Math.min(u-2700,3259-u)/115)
  return {tunnel,shelter,compact}
}
