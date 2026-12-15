import type { TileJob, TileReply } from '../map/types'
import { tileBuffers } from '../map/tileMemory'
import { assemble } from './assemble'

const port = self as unknown as {
  onmessage: ((event: MessageEvent<TileJob>) => void) | null
  postMessage(reply: TileReply, transfer?: Transferable[]): void
}
port.onmessage = ({ data: job }) => {
  try {
    const data = assemble(job)
    const buffers = tileBuffers(data)
    port.postMessage({ requestId: job.requestId, data }, buffers)
  } catch (error) {
    port.postMessage({ requestId: job.requestId, error: error instanceof Error ? error.message : 'Tile decode failed' })
  }
}
