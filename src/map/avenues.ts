import { LocalFrame } from '../core/geo'
import type { TileId } from './types'
import type { Point } from '../workers/clipping'

/** OSM positions rounded in a metre chart around West 45th. Endpoints
 * follow the direction of the real façades (not a rectangular street grid).
 * Review these alignments whenever the packaged vector data is refreshed. */
export const midtown={lon:-73.9855,lat:40.758}
export const walls={
  theatre:[-26.8,13,-49.4,54.6],
  wing:[-62,-17.8,-29.9,-.2],
  east:[-9.1,70.4,8.1,20.2],
  eastWing:[8.1,20.2,75.5,59.1],
  studio:[-39.9,156.3,-22.7,97.1],
  hotel:[-60.2,74.5,-89.6,127.8],
  hotelWing:[-86.9,61.8,-60.2,74.5],
  south:[-109.1,148.7,-124.9,175.3],
  north:[13.9,3.9,39.7,-44],
  northWing:[63.7,31,13.9,3.9],
  playhouse:[-20.9,-32.7,-15.5,-29.6],
  playCorner:[-15.5,-29.6,-19.1,-16.9],
  playFront:[-19.1,-16.9,-26.8,-21.4],
  west:[-20.9,-32.7,-27.7,-20.1],
  ball:[-92.4,196.1,-81,201.6],
  bow:[-81,175.8,-75.2,179.4],
  westBow:[-92.4,196.1,-81,175.8],
  eastBow:[-75.2,179.4,-81,201.6],
  ballSide:[-102.8,212.4,-92.4,196.1],
  ballEast:[-81,201.6,-86,221.9],
  steps:[48.8,-116.9,39.7,-121.8],
  tickets:[44.3,-139.9,56.9,-132.7],
  duffyFront:[62.8,-151.2,52.8,-157.1],
  duffy:[72.3,-159.8,55.1,-167.1],
} as const
export const monuments={ ball:[-91,208], duffy:[42.9,-117.8], cohan:[29.8,-84.8] } as const

const chart=new LocalFrame(midtown.lon,midtown.lat)
const home=chart.tileAt(0,0)
const pose=chart.tileTransform(home)
export function midtownSite(id:TileId) {
  if (id.x!==home.x||id.y!==home.y||id.z!==home.z) return
  return (ring:Point[],height:number,base:number)=>{
    if (height!==5 && height!==80 && height!==111 && base!==110) return
    let x=0,z=0
    for (const p of ring) { x+=p.x;z+=p.z }
    x=x*pose.scale/ring.length+pose.x
    z=z*pose.scale/ring.length+pose.z
    if (height===5&&Math.hypot(x-47.4,z+128.2)<5) return 'stairs'
    if (base===110&&Math.hypot(x+91,z-208)<2) return 'mast'
    if (height===80&&Math.hypot(x+82.4,z-188.2)<5) return 'tower'
    if (height===111&&Math.hypot(x+91,z-208)<5) return 'tower'
  }
}
