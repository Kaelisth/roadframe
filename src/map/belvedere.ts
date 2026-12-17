import hotel from '../data/relief/belvedere.json'
import type { Grade } from './grade'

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
