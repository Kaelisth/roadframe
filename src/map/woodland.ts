import { sights } from './sights'
import { DEPARTURES } from '../core/cities'
import { WORLD_SIZE, type LocalFrame } from '../core/geo'
import type { TileId } from './types'

export const treeCharts=['san-francisco','paris','eiffel'] as const
export type TreeChart = (typeof treeCharts)[number]

export const precincts=treeCharts.map(id=>{
  const site=DEPARTURES.find(d=>d.id===id)!
  const [lon,lat,radius]=id==='eiffel'?[2.2945,48.85826,637]:[site.lon,site.lat,id==='paris'?448:490]
  return {id,site,lon,lat,radius}
})

// The two New York charts already have their own landmark stages.
export const boroughWoods=[
  {...sights[1],radius:1270},
  {...DEPARTURES.find(d=>d.id==='new-york')!,radius:835},
]
const inventories=[...precincts,...boroughWoods]

/** Remove procedural trees only inside the actual inventory circles. The
 * Eiffel chart has its origin at the bridge, but is surveyed around the tower. */
export function offChart(values:Float32Array,frame:LocalFrame,tile:TileId,lights=false) {
  if (!values.length) return values
  const t=frame.tileTransform(tile),span=frame.tileGroundSize(tile)
  for(const area of inventories) {
    const {id,lon,lat}=area
    if(lights&&id!=='paris'&&id!=='eiffel')continue
    const radius=lights?(id==='paris'?406:551):area.radius
    const p=frame.toLocal(lon,lat)
    const x=(p.x-t.x)/t.scale,z=(p.z-t.z)/t.scale
    const r=radius*frame.tileSize(0)/(WORLD_SIZE*Math.cos(lat*Math.PI/180)*t.scale)
    if(x < -r || z < -r || x > span+r || z > span+r) continue
    let n=0
    const positions=new Float32Array(values.length)
    for (let i=0;i<values.length;i+=4) {
      if ((values[i]-x)**2+(values[i+1]-z)**2<=r*r) continue
      positions.set(values.subarray(i,i+4),n)
      n+=4
    }
    if(n!==values.length)values=positions.subarray(0,n)
  }
  return values
}
