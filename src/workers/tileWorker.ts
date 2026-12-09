import type { TileJob, TileReply } from '../map/types'
import { buildLive, buildMock } from './decode'

const port = self as unknown as {
  onmessage: ((event: MessageEvent<TileJob>) => void) | null
  postMessage(reply: TileReply, transfer?: Transferable[]): void
}
port.onmessage = ({ data: job }) => {
  try {
    const data = job.source === 'mock' ? buildMock(job) : buildLive(job)
    const buffers: Transferable[] = []
    for (const mesh of Object.values(data.meshes)) {
      if (mesh.roadInfo) buffers.push(mesh.roadInfo.buffer)
      if (mesh.uvs) buffers.push(mesh.uvs.buffer)
      buffers.push(mesh.positions.buffer, mesh.normals.buffer, mesh.colors.buffer, mesh.indices.buffer)
    }
    if (data.furniture) {
      for (const placements of Object.values(data.furniture)) buffers.push(placements.buffer)
    }
    for (const road of data.centerlines) buffers.push(road.points.buffer)
    port.postMessage({ requestId: job.requestId, data }, buffers)
  } catch (error) {
    port.postMessage({ requestId: job.requestId, error: error instanceof Error ? error.message : 'Tile decode failed' })
  }
}
