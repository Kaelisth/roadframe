import type { TileData } from './types'

/** One owner for each packed array. Keep the byte budget and the worker
 * transfer list in sync, including optional layers and centreline data. */
export function tileBuffers(data: TileData) {
  const buffers: ArrayBuffer[] = []
  const add = (array: ArrayBufferView) => buffers.push(array.buffer as ArrayBuffer)
  if (data.plan) add(data.plan)
  for (const mesh of Object.values(data.meshes)) {
    for (const array of Object.values(mesh)) if (array) add(array)
  }
  if (data.furniture) {
    for (const array of Object.values(data.furniture)) if (array) add(array)
  }
  for (const road of data.centerlines) add(road.points)
  return buffers
}

interface Cached {
  data?: TileData
  byteLength?: number
  lastUse: number
}

/** Limit only the warm CPU rim. The nine visible tiles and the forward
 * prediction are never evicted. Recent U-turns take precedence over old data. */
export function limitRim(cells: Map<string, Cached>, wanted: ReadonlySet<string>, limit: number) {
  let bytes = 0
  const eligible = [...cells.entries()].filter(([key, cell]) => cell.data && !wanted.has(key))
  eligible.sort((a,b) => b[1].lastUse-a[1].lastUse)
  for (const [key, cell] of eligible) {
    cell.byteLength ??= tileBuffers(cell.data!).reduce((n, b) => n + b.byteLength, 0)
    if (bytes + cell.byteLength > limit) cells.delete(key)
    else bytes += cell.byteLength
  }
  return bytes
}

export function rimBudget() {
  const memory = typeof navigator === 'undefined' ? undefined :
    (navigator as Navigator & { deviceMemory?: number }).deviceMemory
  const small = (memory && memory <= 4) || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches)
  return (small ? 20 : 44) * 1024 ** 2
}
