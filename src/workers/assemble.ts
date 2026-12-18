import type { TileJob } from '../map/types'
import { coastTile } from './coast'
import { circuitTile } from './circuit'
import { reuseVertices } from './vertexReuse'
import { partitionMesh } from './blocks'
import { buildLive, buildMock } from './decode'

/** Both execution paths use the same clipping and streaming contract. */
export function assemble(job: TileJob) {
  let data
  try {
    data=job.atlantic?coastTile(job):job.circuit?circuitTile(job):job.source==='mock'?buildMock(job,true):buildLive(job,true)
  } catch(error) {
    if(!job.buildings)throw error
    // A corrupt optional survey must never take out the real road graph.
    data=buildLive({...job,buildings:undefined},true)
  }
  for (const mesh of Object.values(data.meshes)) {
    reuseVertices(mesh)
    partitionMesh(mesh,job.size)
  }
  return data
}
