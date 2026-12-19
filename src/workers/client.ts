import type { MarinProfile } from '../map/marin'
import type { Relief } from '../map/terrainDecode'
import { createTileWorker } from './createTileWorker'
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
  private fallback?: Pending
  private timer?: ReturnType<typeof setTimeout>

  constructor(count = 2) {
    for (let i = 0; i < count; i++) {
      try { this.slots.push(this.createSlot()) }
      catch { break } // Some embedded browsers forbid worker creation.
    }
  }

  /** One copy per persistent worker, always posted before any tile jobs.
   * The original arrays stay available to the scene and workerless mode. */
  marin(data:MarinProfile){
    for(const slot of this.slots){
      const height=data.height.slice(),crown=data.crown.slice()
      slot.worker.postMessage({marin:{height,crown}},[height.buffer,crown.buffer])
    }
  }

  terrain(data:Relief){
    for(const slot of this.slots){
      const road=data.road.slice()
      const inset=data.inset?{...data.inset,levels:data.inset.levels.slice()}:undefined
      const range=data.id==='monument'||data.id==='furka'||data.id==='fuji'?data.range.slice():new Float32Array()
      const payload={...data,road,inset,floor:road,coast:undefined,mesas:undefined,alps:undefined,volcano:undefined,lakeshore:undefined,ecology:new Uint8Array(0),clearance:new Uint8Array(0),range}
      const transfer=[road.buffer]
      if(inset)transfer.push(inset.levels.buffer)
      if(range.length)transfer.push(range.buffer)
      slot.worker.postMessage({terrain:payload},transfer)
    }
  }

  private createSlot(): Slot {
    const worker = createTileWorker()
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
      event.preventDefault()
      // A script-load failure cannot return a transferred PBF buffer. The
      // network scheduler will retry that request. A placeholder is replayable.
      const item = slot.active
      if (item?.job.source === 'mock' && !item.signal.aborted) {
        this.queue.unshift(item)
        slot.active = undefined
      } else {
        item?.reject(new Error('Vector tile worker failed'))
        this.finish(slot)
      }
      worker.terminate()
      this.slots.splice(index, 1)
      this.pump()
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

  // Workerless previews degrade to one job per event-loop turn. Keep the
  // decoder out of the main entry bundle and never respawn a blocked script.
  private renderOne(item: Pending) {
    this.fallback = item
    this.timer = setTimeout(async () => {
      try {
        if (this.stopped || item.signal.aborted) return
        const { assemble } = await import('./assemble')
        if (!this.stopped && !item.signal.aborted) item.resolve(assemble(item.job))
      } catch (error) { item.reject(error) }
      finally {
        item.signal.removeEventListener('abort',item.cancel)
        this.fallback = undefined
        this.pump()
      }
    }, 0)
  }

  private pump(): void {
    if (this.stopped) return
    if (!this.slots.length && !this.fallback) {
      const item = this.queue.shift()
      if (item) this.renderOne(item)
      return
    }
    for (const slot of this.slots) {
      if (slot.active) continue
      const item = this.queue.shift()
      if (!item) break
      slot.active = item
      try {
        const transfer=item.job.bytes?[item.job.bytes]:[]
        if(item.job.buildings)transfer.push(item.job.buildings)
        slot.worker.postMessage(item.job,transfer)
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
    clearTimeout(this.timer)
    if (this.fallback) {
      this.fallback.signal.removeEventListener('abort',this.fallback.cancel)
      this.fallback.reject(error)
      this.fallback = undefined
    }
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
