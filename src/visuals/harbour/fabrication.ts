import { pack,type Packet } from '../assembly'
export { buffers,unpack,type Assembly } from '../assembly'
import { bayTerrain } from '../bayBasin'
import { buildTown } from './blocks'
import { temporaryWorks } from './course'
import { fleet,waterlines } from './flotilla'
import { vegetation,treesIn } from './garden'

export type Part='stands'|'coast'|'blocks'|'trees'|'marina'
export interface Job { part:Part;bytes?:ArrayBuffer }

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
