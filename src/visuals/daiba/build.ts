import { pack,type Job,type Packet } from '../assembly'
import { bayTerrain } from '../bayBasin'
import { buildings } from './city'

import { expressways } from './streets'

export type Survey='decks'|'streets'|'towers'|'basin'
export function make({part,bytes}:Job<Survey>):Packet{
  if(part==='decks'){
    const {city,near,metal,trees}=expressways(bytes)
    return {meshes:[pack(city.geometry(),71),pack(near.geometry(),41)],components:metal.components(),trees}
  }
  if(!bytes)throw Error('Missing coastal survey')
  if(part==='basin')return {meshes:[pack(bayTerrain(bytes),122)]}
  return {meshes:[pack(buildings(bytes),part==='streets'?91:192)]}
}
