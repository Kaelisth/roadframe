import type { Crossing } from './eastRiver'
import { mercatorOf, tileCorner, WORLD_SIZE } from '../core/geo'
import type { TileId } from './types'

export const gate={lat:37.81973912,lon:-122.47856122,yaw:.09234}
export const MARIN_STEP=12, MARIN_N=512, SEA=-60
const width=MARIN_N+1, gridSize=width**2
const sin=Math.sin(gate.yaw),cos=Math.cos(gate.yaw)

export interface MarinProfile {
  height:Float32Array
  crown:Float32Array
}
export interface Marin extends MarinProfile {
  cover:Uint8Array
  trees:Int16Array
}

// One copy per JS realm. No texture, scene or tile references survive here.
// A worker needs the profile but never receives canopy or cover pixels.
let profile:MarinProfile|undefined
let survey:Marin|undefined
export const marinProfile=()=>profile
export const marinSurvey=()=>survey
export function installMarin(data:MarinProfile) {
  profile=data
  if('cover' in data)survey=data as Marin
}

export function decodeMarin(buffer:ArrayBuffer):Marin {
  if(buffer.byteLength<8)throw Error('Missing headland chart')
  const view=new DataView(buffer)
  const n=view.getUint16(4,true), count=view.getUint16(6,true)
  const pixels=8+(n+gridSize)*2
  if(view.getUint32(0)!==0x47475431||n!==121||count>8000||
    buffer.byteLength!==pixels+1024**2+count*8)throw Error('Invalid headland chart')
  const crown=new Float32Array(n)
  for(let i=0;i<n;i++){
    crown[i]=view.getInt16(8+i*2,true)/100
    if(crown[i]<-10||crown[i]>25||i&&Math.abs(crown[i]-crown[i-1])>1.4)
      throw Error('Invalid crossing profile')
  }
  const height=new Float32Array(gridSize)
  for(let j=0,k=0;j<width;j++){
    let delta=0
    for(let i=0;i<width;i++,k++){
      delta+=view.getInt16(8+(k+n)*2,true)
      height[k]=delta/32+(j?height[k-width]:0)
      if(height[k]<SEA-13||height[k]>350)throw Error('Invalid ground profile')
    }
  }
  const cover=new Uint8Array(buffer,pixels,1024**2)
  const trees=new Int16Array(buffer,pixels+cover.length,count*4)
  return {height,crown,cover,trees}
}

/** Interpolate the 25 m bridge return medians in the axial coordinate.
 * This value includes the subtraction of the asphalt's +420 mm offset. */
export function gateCrown(data:MarinProfile,t:number) {
  return interpolate(data.crown,t/25+60)
}
function interpolate(y:ArrayLike<number>,v:number){
  const n=y.length-1,u=Math.max(0,Math.min(n,v)), i=Math.min(n-1,Math.floor(u))
  const d=u-i, a=y[i], b=y[i+1]
  const left=(b-y[Math.max(0,i-1)])*.5, right=(y[Math.min(n,i+2)]-a)*.5
  return a+d*(left+d*(3*(b-a)-2*left-right+d*(2*(a-b)+left+right)))
}

// Transverse metres, every 25 m, along the median of the two OSM
// carriageways. The centre section is straight between the anchorages.
const north=[-96,-75.75,-57.54,-42.06,-29.28,-19,-11.45,-5.84,-2.24,-.4,0,0]
const south=[0,0,.955,4.195,9.81,17.5,27.735,40.245,54.425,72.145,93]
export const gateMedian=(t:number)=>t< -1200?interpolate(north,(t+1450)/25)
  :t>1125?interpolate(south,(t-1100)/25):0
export const gateStretch=(t:number)=>Math.hypot(1,gateMedian(t+.5)-gateMedian(t-.5))

/** The MVT assigns the full motorway width to each half of the northern
 * viaduct. Keep each three-lane ribbon on its side of the median, reducing
 * the correction to zero at the original interchange nodes on dry land.
 * Run before clipping so both tiles agree on every point of the curve. */
export function carriageway(axis:Crossing,p:{x:number;z:number}){
  const x=p.x*axis.south-axis.transverse!,z=p.z*axis.south+axis.offset
  const r=x*cos-z*sin,t=x*sin+z*cos
  const blend=ease((t+1390)/85)*ease((1290-t)/70)
  if(!blend)return p
  const centre=gateMedian(t),gap=r-centre
  if(Math.abs(gap)>10||Math.abs(gap)<1)return p
  const delta=(Math.sign(gap)*4.60*gateStretch(t)-gap)*blend/axis.south
  return {x:p.x+delta*cos,z:p.z-delta*sin}
}

/** Fixed NE to SW diagonal. Identical to Grade's ground sampler. */
export function marinGround(data:MarinProfile,x:number,z:number){
  const u=x/MARIN_STEP+256,v=z/MARIN_STEP+256
  if(u<=0||v<=0||u>=MARIN_N||v>=MARIN_N)return 0
  const i=u|0,j=v|0,k=i+j*width,a=u-i,b=v-j,h=data.height
  return a+b<=1 ? h[k]*(1-a-b)+h[k+1]*a+h[k+width]*b
    : h[k+width+1]*(a+b-1)+h[k+1]*(1-b)+h[k+width]*(1-a)
}

/** An axis always converts tile/world metres into the same chart metres.
 * The coast is underneath the motorway and remains available to local
 * traffic. Neither the road nor the suspension system follows its folds. */
const origin=mercatorOf(gate.lon,gate.lat),unit=Math.cos(gate.lat*Math.PI/180)
export function gateAxis(id:TileId,span:number) {
  const corner=tileCorner(id)
  const south=unit*WORLD_SIZE/(span*2**id.z)
  const transverse=(origin.x-corner.x)*unit,offset=(corner.z-origin.z)*unit
  if(transverse< -380||transverse>span*south+380||offset>1520||offset+span*south< -1520)return
  const axis:Crossing={east:0,south,offset,transverse,gate:true}
  return (points:{x:number;z:number}[])=>{
    // A second motorway can join or cross at an abutment. Require two
    // points following the same carriageway, not just a common vertex.
    let lastT=0,lastR=0,lastSide=0
    for(const p of points) {
      const x=p.x*south-transverse,z=p.z*south+offset
      const r=cos*x-sin*z,t=sin*x+cos*z
      const gap=r-gateMedian(t)
      const side=t>=-1418&&t<=1316&&Math.abs(gap)>1&&Math.abs(gap)<10?Math.sign(gap):0
      if(side&&side===lastSide&&Math.abs(t-lastT)>.93*Math.abs(r-lastR))return axis
      lastT=t; lastR=r; lastSide=side
    }
  }
}

const ease=(u:number)=>u<=0?0:u>=1?1:u*u*(3-2*u)
export function marinHeight(axis:Crossing,x:number,z:number,absolute=false) {
  if(!profile)return 0
  const u=axis.south*x-axis.transverse!,v=axis.offset+axis.south*z
  const t=u*sin+v*cos
  const join=ease((t+1411)/18)*ease((1304-t)/16)
  const y=gateCrown(profile,t)
  if(absolute&&join===1)return y
  const ground=marinGround(profile,u,v)
  return (absolute?ground:0)+join*(y-ground)
}
