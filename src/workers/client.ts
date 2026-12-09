import type { TileData, TileJob, TileReply } from '../map/types'

interface Pending {
  job: TileJob
  priority: number
  signal: AbortSignal
  resolve: (data: TileData) => void
  reject: (err: unknown) => void
  cancel: () => void
}
interface Slot {
  worker: Worker
  active?: Pending
}

const abortError = () => new DOMException('Tile job cancelled', 'AbortError')

/** One job per worker. Stale queued jobs release their input immediately;
 * stale running jobs are allowed to finish but never reach the renderer. */
export class WorkerPool {
  private readonly slots: Slot[] = []
  private queue: Pending[] = []
  private nextId = 1
  private stopped = false

  constructor(count = 2) {
    for (let i = 0; i < count; i++) this.slots.push(this.createSlot())
  }

  private createSlot(): Slot {
    const worker = new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' })
    const slot: Slot = { worker }
    worker.onmessage = (event: MessageEvent<TileReply>) => {
      const item = slot.active
      if (!item || event.data.requestId !== item.job.requestId) return
      this.finish(slot)
      if (!item.signal.aborted) {
        if ('error' in event.data) item.reject(new Error(event.data.error))
        else item.resolve(event.data.data)
      }
      this.pump()
    }
    worker.onerror = event => {
      const index = this.slots.indexOf(slot)
      if (index < 0) return
      slot.active?.reject(new Error(event.message || 'Vector tile worker failed'))
      this.finish(slot)
      worker.terminate()
      this.slots.splice(index, 1)
      // A script-load failure can affect every worker. Do not enter a
      // terminate/respawn loop when that happens.
      if (this.slots.length === 0) this.dispose()
      else this.pump()
    }
    return slot
  }

  run(input: Omit<TileJob, 'requestId'>, signal: AbortSignal, priority: number): Promise<TileData> {
    if (signal.aborted || this.stopped) return Promise.reject(abortError())
    return new Promise((resolve, reject) => {
      const item: Pending = {
        job: { ...input, requestId: this.nextId++ }, priority, signal, resolve, reject,
        cancel: () => {
          const index = this.queue.indexOf(item)
          if (index >= 0) this.queue.splice(index, 1)
          reject(abortError())
        },
      }
      signal.addEventListener('abort', item.cancel, { once: true })
      this.queue.push(item)
      this.queue.sort((a, b) => a.priority - b.priority)
      this.pump()
    })
  }

  private finish(slot: Slot): void {
    if (slot.active) slot.active.signal.removeEventListener('abort', slot.active.cancel)
    slot.active = undefined
  }

  private pump(): void {
    for (const slot of this.slots) {
      if (slot.active) continue
      const item = this.queue.shift()
      if (!item) break
      slot.active = item
      try {
        slot.worker.postMessage(item.job, item.job.bytes ? [item.job.bytes] : [])
      } catch (error) {
        item.reject(error)
        this.finish(slot)
        this.pump()
      }
    }
  }

  dispose(): void {
    this.stopped = true
    const error = abortError()
    for (const slot of this.slots) {
      slot.active?.reject(error)
      this.finish(slot)
      slot.worker.terminate()
    }
    this.slots.length = 0
    for (const item of this.queue) {
      item.signal.removeEventListener('abort', item.cancel)
      item.reject(error)
    }
    this.queue.length = 0
  }
}
