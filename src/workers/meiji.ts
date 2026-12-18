import plan from '../data/city/meiji-lanes.bin?url&inline'
import { Sections } from './sections'
import type { RoadBatch } from './markings'
import type { Point } from './clipping'
import { triangulate,signedArea } from './clipping'
import { facet } from './facets'

/** Meiji-dori and the station's eastern plaza. Coordinates are relative
 * to SPAWN, in two-centimetre units. The asphalt fills irregular junctions
 * *below* the OSM deck, keeping its topology and road physics untouched. */
const bands=[
  [-1,.328,0x626d74], // carriageway
  [ 2,.504,0xc6c2b9], // pedestrian space
  [ 2,.516,0xc5c5bd], // kerb
  [ 1,.375,0xe8e6de], // zebras, stop bars, arrows, lane markings
  [ 1,.377,0xf0aa4b], // centre divider
  [ 1,.527,0xe7b244], // tactile wayfinding
  [ 1,.371,0x414b52], // manholes
  [ 1,.373,0x555d60], // drainage channel
] as const

let layers:Point[][][][]|undefined
export function meijiPlan(){
  if(layers)return layers
  const source=new Sections(plan)
  const surfaces=bands.map(()=>source.polygons(.02))
  if(!source.done)throw Error('Unexpected Meiji surface data')
  return layers=surfaces
}

/** TileJSON does not publish a measured width for these two one-way
 * roads. The 13 m primary-road estimate would place the outer tyres
 * through guard rails on both sides of the station. Use the narrower
 * cross sections between the surveyed kerbs and the median. Leave the
 * wider turning lanes open at the station and Route 246 junctions.
 * Each bound applies to the entire segment, in either storage direction. */
export function carriageway(north:number,south:number,east:boolean,width:number){
  if(north< -9)return Math.min(east?6.32:6.72,width)
  if(north<72 && south>9 && east)return Math.min(width,10.12)
  if(south>71 && north<133 && !east)return Math.min(width,6.34)
  if(south>131 && north<158 && !east)return Math.min(width,7.4)
  if(south>148 && north<175 && east)return Math.min(width,11.36)
  return width
}

/** Hand measured limits of the district, not a replacement road graph. */
export function measuredApproach(x:number,z:number){
  if(z< -272||z>178)return false
  if(z< -31)return x>147 && x<196
  if(z<18)return x>94 && x<237
  return Math.abs(x-(183+z*.36))<22
}

export function stationRoad(batch:RoadBatch,at:(x:number,z:number)=>Point,span:number){
  const a=at(94,-276),b=at(305,200)
  if(a.x>=span||a.z>=span||b.x<=0||b.z<=0)return
  for(const [i,layer] of meijiPlan().entries()){
    const [kind,level,tint]=bands[i]
    batch.setFinish(25,1,kind)
    const vertex=(p:Point,y=level as number)=>({...at(p.x,p.z),y,u:p.x,v:p.z})
    for(const rings of layer){
      const {points,indices}=triangulate(rings)
      for(let j=0;j<indices.length;j+=3){
        const a=points[indices[j]],b=points[indices[j+1]],c=points[indices[j+2]]
        facet(batch,[vertex(a),vertex(c),vertex(b)],tint,span)
      }
      if(i!==1)continue
      for(const [hole,ring] of rings.entries()){
        const reverse=(signedArea(ring)<0)!==(hole>0)
        for(let j=0;j<ring.length;j++){
          const a=ring[j],b=ring[(j+1)%ring.length]
          const side=[vertex(a,0),vertex(a),vertex(b),vertex(b,0)]
          facet(batch,reverse?side.reverse():side,0x888983,span)
        }
      }
    }
  }
}
