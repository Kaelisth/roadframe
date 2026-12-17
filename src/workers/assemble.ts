import type { TileJob } from '../map/types'
import { partitionMesh } from './blocks'
import { buildLive, buildMock } from './decode'

/** Both execution paths use the same clipping and streaming contract. */
export function assemble(job: TileJob) {
  let data
  try {
    data=job.source==='mock'?buildMock(job,true):buildLive(job,true)
  } catch(error) {
    if(!job.buildings)throw error
    // A corrupt optional survey must never take out the real road graph.
    data=buildLive({...job,buildings:undefined},true)
  }
  for (const mesh of Object.values(data.meshes)) partitionMesh(mesh,job.size)
  return data
}
