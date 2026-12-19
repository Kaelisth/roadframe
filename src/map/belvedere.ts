import hotel from '../data/relief/belvedere.json'
import type { Grade } from './grade'
import { ROAD_TRIPS } from '../core/cities'
import { LocalFrame } from '../core/geo'
import type { TileId } from './types'

/** One survey frame for the detailed model and the OSM replacement test.
 * The local X axis runs SE along the valley-facing wall. */
export { hotel }
export const SWISS_WIDTH=6.18
const [a,b]=hotel.axis,[ox,oz]=hotel.origin

export function toPass(x:number,z:number) {
  return {x:ox+x*a-z*b,z:oz+x*b+z*a}
}
export function toInn(x:number,z:number) {
  return {x:(x-ox)*a+(z-oz)*b,z:(z-oz)*a-(x-ox)*b}
}

export function hotelFootprint(g:Grade,ring:readonly {x:number;z:number}[]) {
  const scale=g.step/12,dx=(g.lowX+g.highX)*.5,dz=(g.lowZ+g.highZ)*.5
  function inside(x:number,z:number){
    if(x>6||x< -36||z> -7||z< -57)return false
    const p=toInn(x,z),m=hotel.mask
    let hit=false
    for(let i=0,j=m.length-1;i<m.length;j=i++){
      const [u,v]=m[i],[s,t]=m[j]
      if((v>p.z)!==(t>p.z)&&p.x<u+(s-u)*(p.z-v)/(t-v))hit=!hit
    }
    return hit
  }
  let sumX=0,sumZ=0
  for(const p of ring){
    const x=(p.x-dx)/scale,z=(p.z-dz)/scale
    if(inside(x,z))return true
    sumX+=x;sumZ+=z
  }
  return inside(sumX/ring.length,sumZ/ring.length)
}


type Point={x:number;z:number}
const pass=ROAD_TRIPS.find(p=>p.id==='furka')!
const stationFrame=new LocalFrame(pass.lon,pass.lat)

export function stationLot(id:TileId,span:number){
  const tr=stationFrame.tileTransform(id)
  const scale=1/tr.scale,x=(-2063-tr.x)*scale,z=(1584-tr.z)*scale
  if(x< -25||z< -25||x>span+25||z>span+25)return
  return {x,z,scale}
}

/** The low-resolution service way in Gletsch has one chord running
 * through the 3 by 5 m outbuilding beside the station forecourt. Retain
 * the entrance, the far end and the measured shed. Only replace the
 * simplified bend if all three control points still match the survey.
 * A more detailed upstream line is left untouched, in either direction. */
export function stationAccess({x,z,scale}:NonNullable<ReturnType<typeof stationLot>>,path:Point[]){
  const near=(p:Point,u:number,v:number)=>Math.hypot(p.x-x-scale*u,p.z-z-scale*v)<1.05*scale
  for(let i=1;i<path.length-1;i++){
    if(!near(path[i],1.66,3.77))continue
    for(const d of [-1,1]){
      const a=path[i-d],b=path[i+d]
      if(!near(a,-6.14,-12.65)||!near(b,5.36,13.22))continue
      const bend=[[.39,-6.98],[3.21,-3.72],[4.94,-.32],[5.69,3.76],[5.76,8.45]]
      if(d===-1)bend.reverse()
      return [...path.slice(0,i),...bend.map(([u,v])=>({x:x+u*scale,z:z+v*scale})),...path.slice(i+1)]
    }
  }
  return path
}
