import { bayAngle, bayCity, pointST } from './bayBridge'
import { WORLD_SIZE, tileCorner, mercatorOf } from '../core/geo'
import type { TileId } from './types'

/** Survey points and bridge axes from the matching OSM footprints. +Z runs
 * along each span, positive yaw rotates it toward the east. */
export const sights=[
  { id:'gate',name:'Golden Gate Bridge',lat:37.81973912,lon:-122.47856122,yaw:.09234,radius:2170,clarity:1,
    footprints:[[-640,39,21],[640,39,21]] },
  { id:'brooklyn',name:'Brooklyn Bridge',lat:40.70568705,lon:-73.99634359,yaw:.7614,radius:1460,clarity:.68,
    footprints:[[-243.4,44,17],[243.4,44,17]] },
  { id:'eiffel',name:'Tour Eiffel',lat:48.8582592,lon:2.29449958,yaw:.802,radius:1610,clarity:.65,
    footprints:[[0,118,118]] },
  { id:'tokyo-tower',name:'Tokyo Tower',lat:35.65859113,lon:139.74544562,yaw:.28,radius:1280,clarity:.59,
    footprints:[[0,89,89]] },
  { id:'fuji',name:'Kawaguchi Bridge',lat:35.51174501,lon:138.76456892,yaw:-.624,radius:2650,clarity:.99,
    footprints:[] },
] as const
export type Sight=typeof sights[number]
export const iena={lat:48.85981551,lon:2.29207907,yaw:.802}
// In metres relative to the Brooklyn Bridge axis, from z14 OSM
// footprints of the two suspension piers and the museum fleet.
export const manhattanSpan={x:457.39,z:239.6114,yaw:-.36275,tower:223.23}
export const waterfront={
  wavertree:{x:-441.55,z:-354.5,yaw:-.062,w:13.9,d:84.5},
  ambrose:{x:-402.5,z:-326.2,yaw:-.064,w:8,d:40},
  carousel:{x:145.5,z:331.6,yaw:-.771,w:20.8,d:20.8},
}
const base=sights[1]
function harbourMask({x,z,yaw,w:width,d:depth}:typeof waterfront.ambrose){
  return {...base,yaw:base.yaw+yaw,width,depth,
    east:x*Math.cos(base.yaw)+z*Math.sin(base.yaw),south:z*Math.cos(base.yaw)-x*Math.sin(base.yaw)}
}
const {x,z,yaw,tower}=manhattanSpan
// OpenMapTiles records concrete piers and suspension towers in the
// building layer. Only these surveyed footprints are replaced.
const bayPiers=[
  [257,3,32,11],[963,3.5,34,12],[1343,3.5,36,69],
  [1722,3.6,35,14],[2427,3.8,35,13],[2913,4,52,6],
  [3894,76,19,27],[3800,58,56,23],[3539,25,25,24],
].map(([u,t,width,depth])=>{
  const p=pointST(u,t)
  return {...bayCity,east:p.x,south:p.z,width,depth,yaw:Math.PI-bayAngle}
})
export const structureMasks=[
  ...bayPiers,
  ...Object.values(waterfront).map(harbourMask),
  ...[-tower,tower].map(u=>harbourMask({x:x+u*Math.sin(yaw),z:z+u*Math.cos(yaw),yaw,w:36,d:14})),
  ...sights.flatMap(site=>site.footprints.map(([along,width,depth])=>({
  ...site,width,depth,east:Math.sin(site.yaw)*along,south:Math.cos(site.yaw)*along,
}))),
]

const spans=[
  {...sights[0],length:1960,width:25},
  {...sights[1],length:911,width:37},
  {...sights[4],length:575,width:14},
  {...iena,id:'eiffel' as const,length:160,width:30},
].map(b=>({...b,...mercatorOf(b.lon,b.lat),cos:Math.cos(b.yaw),sin:Math.sin(b.yaw)}))

/** Find the surveyed span only on the few tiles that can touch it. */
export function spanInTile(id:TileId,size:number) {
  const origin=tileCorner(id), m=size*2**id.z/WORLD_SIZE
  for (const b of spans) {
    const x=(b.x-origin.x)*m, z=(b.z-origin.z)*m
    if (Math.hypot(x-size*.5,z-size*.5)>size*.72+b.length*.51) continue
    const scale=m/Math.cos(b.lat*Math.PI/180)
    return (px:number,pz:number)=>{
      const dx=(px-x)/scale,dz=(pz-z)/scale
      return Math.abs(dx*b.cos-dz*b.sin)<b.width*.5 && Math.abs(dx*b.sin+dz*b.cos)<b.length*.5 ? b.id : undefined
    }
  }
}
