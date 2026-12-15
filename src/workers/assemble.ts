import type { TileJob } from '../map/types'
import { partitionMesh } from './blocks'
import { buildLive, buildMock } from './decode'

/** Both execution paths use the same clipping and streaming contract. */
export function assemble(job: TileJob) {
  const data = job.source === 'mock' ? buildMock(job, true) : buildLive(job, true)
  for (const mesh of Object.values(data.meshes)) partitionMesh(mesh,job.size)
  return data
}
