import type { TileFurniture } from '../map/types'
import type { Point } from './clipping'

const CELL = 32
type ClearanceTest = (p: Point, radius: number) => boolean
type Placement = { x: number; z: number; yaw: number; value: number }

function inRing(p: Point, ring: readonly Point[]) {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j]
    if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x - a.x) * (p.z - a.z) / (b.z - a.z) + a.x)
      inside = !inside
  }
  return inside
}

function nearSegment(p: Point, a: Point, b: Point, radius: number) {
  const dx = b.x - a.x, dz = b.z - a.z
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)))
  return (p.x - a.x - t * dx) ** 2 + (p.z - a.z - t * dz) ** 2 < radius * radius
}

export function streetSeed(id: string) {
  let h = 2166136261
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619)
  return h >>> 0
}

/** Candidates follow the unclipped source line. The tile owning the fixture's
 * base accepts it after all roads, building footprints and water are known. */
export class FurnitureSampler {
  private readonly lamps: Placement[] = []
  private readonly trees: Placement[] = []
  private readonly blockers = new Map<number, ClearanceTest[]>()
  private readonly columns: number

  constructor(private readonly span: number) { this.columns = Math.ceil(span / CELL) }

  private register(minX: number, minZ: number, maxX: number, maxZ: number, test: ClearanceTest) {
    const last = this.columns - 1
    for (let z = Math.max(0, Math.floor(minZ / CELL)); z <= Math.min(last, Math.floor(maxZ / CELL)); z++) {
      for (let x = Math.max(0, Math.floor(minX / CELL)); x <= Math.min(last, Math.floor(maxX / CELL)); x++) {
        const key = z * this.columns + x
        const items = this.blockers.get(key)
        if (items) items.push(test)
        else this.blockers.set(key, [test])
      }
    }
  }

  footprint(rings: Point[][]) {
    const outer = rings[0]
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
    for (const p of outer) {
      minX = Math.min(minX, p.x); minZ = Math.min(minZ, p.z)
      maxX = Math.max(maxX, p.x); maxZ = Math.max(maxZ, p.z)
    }
    this.register(minX - 2, minZ - 2, maxX + 2, maxZ + 2, (p, radius) => {
      if (p.x < minX - radius || p.z < minZ - radius || p.x > maxX + radius || p.z > maxZ + radius) return false
      if (inRing(p, outer) && !rings.slice(1).some(hole => inRing(p, hole))) return true
      return rings.some(ring => ring.some((a, i) => nearSegment(p, a, ring[(i + 1) % ring.length], radius)))
    })
  }

  roadway(a: Point, b: Point, half: number) {
    const pad = half + 2
    this.register(Math.min(a.x, b.x) - pad, Math.min(a.z, b.z) - pad,
      Math.max(a.x, b.x) + pad, Math.max(a.z, b.z) + pad, (p, radius) => nearSegment(p, a, b, half + radius))
  }

  private candidate(list: Placement[], x: number, z: number, yaw: number, value: number) {
    if (x >= 0 && x < this.span && z >= 0 && z < this.span) list.push({ x, z, yaw, value })
  }

  street(a: Point, nx: number, nz: number, length: number, distance: number,
    half: number, deck: number, seed: number, plant: boolean) {
    const spacing = 38 + (seed % 5)
    const phase = 13 + (seed % 14)
    for (let i = Math.ceil((distance - phase) / spacing); ; i++) {
      const d = phase + i * spacing - distance
      if (d >= length) break
      const side = (i + seed) % 2 === 0 ? 1 : -1
      const x = a.x + nz * d, z = a.z - nx * d
      const offset = side * (half + 1.35)
      this.candidate(this.lamps, x + nx * offset, z + nz * offset, Math.atan2(-nx * side, -nz * side), deck)
      if (plant && (i + seed) % 3 === 0) {
        const treeOffset = -side * (half + 3.3)
        this.candidate(this.trees, x + nx * treeOffset, z + nz * treeOffset, i + (seed % 17), 0.78 + ((seed + i) % 7) * 0.06)
      }
    }
  }

  park(rings: Point[][], clockwiseXZ: boolean) {
    const outer = rings[0]
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i], b = outer[(i + 1) % outer.length]
      const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz)
      for (let d = 13; d < length - 5; d += 34) {
        const inset = clockwiseXZ ? 3.8 : -3.8
        const x = a.x + (dx * d - dz * inset) / length
        const z = a.z + (dz * d + dx * inset) / length
        if (x < 0 || z < 0 || x >= this.span || z >= this.span) continue
        const p = { x, z }
        if (!inRing(p, outer) || rings.slice(1).some(hole => inRing(p, hole))) continue
        this.candidate(this.trees, x, z, i + d, 0.9 + (i % 4) * 0.10)
      }
    }
  }

  finish(): TileFurniture {
    const occupied = new Map<number, Placement[]>()
    const pack = (list: Placement[], radius: number, cap: number) => {
      const values: number[] = []
      for (const p of list) {
        const key = Math.floor(p.z / CELL) * this.columns + Math.floor(p.x / CELL)
        if (this.blockers.get(key)?.some(test => test(p, radius))) continue
        // Four metres clears both foliage and duplicate fixtures at split ways.
        const neighbours = [-1, 0, 1]
        if (neighbours.some(z => neighbours.some(x => occupied.get(key + z * this.columns + x)
          ?.some(q => (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < 16)))) continue
        values.push(p.x, p.z, p.yaw, p.value)
        const accepted = occupied.get(key)
        if (accepted) accepted.push(p)
        else occupied.set(key, [p])
        if (values.length === cap * 4) break
      }
      return Float32Array.from(values)
    }
    return { lamps: pack(this.lamps, 0.32, 192), trees: pack(this.trees, 1.65, 96) }
  }
}
