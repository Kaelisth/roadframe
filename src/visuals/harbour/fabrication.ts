import { BufferAttribute,BufferGeometry,type TypedArray } from 'three'
import { partition,preparePages } from '../pages'
import { bayTerrain } from '../bayBasin'
import type { Structure } from '../structure'
import { buildTown } from './blocks'
import { temporaryWorks } from './course'
import { fleet,waterlines } from './flotilla'
import { vegetation,treesIn } from './garden'
import type { Crowd } from './spectators'

export type Part='stands'|'coast'|'blocks'|'trees'|'marina'
export interface Job { part:Part;bytes?:ArrayBuffer }
interface GeometryRecord {
  channels:{name:string;array:TypedArray;itemSize:number;normalized:boolean}[]
  partition:ReturnType<typeof partition>
}
interface Kit<G> {
  meshes:G[]
  components?:ReturnType<Structure['components']>
  seats?:ReturnType<Crowd['seats']>
}
export type Assembly=Kit<BufferGeometry>
type Packet=Kit<GeometryRecord>
export type Answer={part:Part;value?:Packet}

/** Partition the indices in the worker. No scene references, DOM images
 * or three.js prototypes pass through the channel. Original small survey
 * buffers stay available if a browser disallows workers or a job fails. */
function pack(g:BufferGeometry,size:number):GeometryRecord{
  const channels=Object.entries(g.attributes).map(([name,a])=>({
    name,array:a.array,itemSize:a.itemSize,normalized:a.normalized,
  }))
  return {channels,partition:partition(g,size)}
}
export function make({part,bytes}:Job):Packet {
  if(part==='stands'){
    const {b,fences,steelwork,crowd}=temporaryWorks()
    return {meshes:[pack(b.geometry(),55),pack(fences.geometry(),37)],
      components:steelwork.components(),seats:crowd.seats()}
  }
  if(!bytes)throw new Error('Missing harbour survey')
  switch(part){
    case 'coast':return {meshes:[pack(bayTerrain(bytes),122)]}
    case 'trees':return {meshes:[pack(vegetation(treesIn(bytes)),53)]}
    case 'marina':return {meshes:[pack(fleet(waterlines(bytes)),61)]}
    case 'blocks':{
      const {city,detail}=buildTown(bytes)
      return {meshes:[pack(city,72),pack(detail,48)]}
    }
  }
}

export function buffers(packet:Packet){
  const transfer=new Set<ArrayBuffer>()
  for(const {channels,partition:{grid,pages}} of packet.meshes){
    for(const a of channels)transfer.add(a.array.buffer as ArrayBuffer)
    transfer.add(grid.buffer)
    transfer.add(pages.buffer as ArrayBuffer)
  }
  return [...transfer]
}

export function unpack(packet:Packet):Assembly {
  const meshes=packet.meshes.map(({channels,partition})=>{
    const geometry=new BufferGeometry()
    for(const a of channels)geometry.setAttribute(a.name,new BufferAttribute(a.array,a.itemSize,a.normalized))
    // The index starts in page order. It becomes a reusable, compact
    // list of visible triangles when the camera first visits this mesh.
    geometry.setIndex(new BufferAttribute(partition.pages.slice(),1))
    preparePages(geometry,partition)
    return geometry
  })
  return {...packet,meshes}
}
