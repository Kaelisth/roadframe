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
      buffers.push(mesh.positions.buffer, mesh.normals.buffer, mesh.colors.buffer, mesh.indices.buffer)
    }
    for (const road of data.centerlines) buffers.push(road.points.buffer)
    port.postMessage({ requestId: job.requestId, data }, buffers)
  } catch (error) {
    port.postMessage({ requestId: job.requestId, error: error instanceof Error ? error.message : 'Tile decode failed' })
  }
}
