import type { TileFurniture } from '../map/types'
import type { Point } from './clipping'

const CELL = 32
type ClearanceTest = (p: Point, radius: number) => boolean
type Placement = { x: number; z: number; yaw: number; value: number; priority: number }
const MAX_CROWN = 2.6
const TREE_CAP = 168
const SHRUB_CAP = 240

/** The same source feature can be decoded by several child tiles. Seed its
 * planting pattern in source-edge/grid coordinates, before tile clipping. */
function noise(i: number, j: number, seed: number): number {
  let h = Math.imul(i, 0x45d9f3b) ^ Math.imul(j, 0x27d4eb2d) ^ seed
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 0x100000000
}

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
  private readonly shrubs: Placement[] = []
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
    const holes = rings.slice(1)
    this.register(minX - MAX_CROWN, minZ - MAX_CROWN, maxX + MAX_CROWN, maxZ + MAX_CROWN, (p, radius) => {
      if (p.x < minX - radius || p.z < minZ - radius || p.x > maxX + radius || p.z > maxZ + radius) return false
      if (inRing(p, outer) && !holes.some(hole => inRing(p, hole))) return true
      return rings.some(ring => ring.some((a, i) => nearSegment(p, a, ring[(i + 1) % ring.length], radius)))
    })
  }

  roadway(a: Point, b: Point, half: number) {
    const pad = half + MAX_CROWN
    this.register(Math.min(a.x, b.x) - pad, Math.min(a.z, b.z) - pad,
      Math.max(a.x, b.x) + pad, Math.max(a.z, b.z) + pad, (p, radius) => nearSegment(p, a, b, half + radius))
  }

  private owns(x: number, z: number) {
    return x >= 0 && x < this.span && z >= 0 && z < this.span
  }

  private candidate(list: Placement[], x: number, z: number, yaw: number, value: number, priority = 0) {
    if (this.owns(x, z)) list.push({ x, z, yaw, value, priority })
  }

  private shrubCluster(x: number, z: number, tx: number, tz: number, seed: number,
    fits?: ClearanceTest) {
    const count = 2 + Math.floor(noise(0, 1, seed) * 4)
    const priority = noise(0, 2, seed)
    for (let i = 0; i < count; i++) {
      const along = (i - (count - 1) / 2) * 1.8 + (noise(i, 3, seed) - .5) * .55
      const across = (noise(i, 4, seed) - .5) * .95
      const px = x + tx * along - tz * across, pz = z + tz * along + tx * across
      const scale = .68 + noise(i, 5, seed) * .57
      if (!this.owns(px, pz) || (fits && !fits({ x: px, z: pz }, .85 * scale))) continue
      // Rank a cluster together when thinning a dense tile, retaining its shape.
      this.candidate(this.shrubs, px, pz, noise(i, 6, seed) * Math.PI * 2, scale, priority)
    }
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
    }
    if (!plant) return
    // Trees use their own staggered spacing. Short urban ways often end before
    // the first lamp, and buildings can leave planting space on only one side.
    const interval = 29 + seed % 6
    for (const side of [-1, 1]) {
      const first = 5 + (seed % 8) + (side > 0 ? interval * .5 : 0)
      for (let i = Math.ceil((distance - first) / interval); ; i++) {
        const d = first + i * interval - distance
        if (d >= length) break
        const scale = .78 + .40 * noise(i, side, seed + 7)
        const offset = side * (half + .65 + scale * 2 + .40 * noise(i, side, seed + 8))
        this.candidate(this.trees, a.x + nz * d + nx * offset, a.z - nx * d + nz * offset,
          noise(i, side, seed + 9) * Math.PI * 2, scale, noise(i, side, seed + 10))
        if (noise(i, side, seed + 11) > .42) {
          const along = d + 4.0 + 2.5 * noise(i, side, seed + 12)
          const setback = side * (half + 1.7 + .5 * noise(i, side, seed + 13))
          this.shrubCluster(a.x + nz * along + nx * setback, a.z - nx * along + nz * setback,
            nz, -nx, Math.imul(i + 1, 0x27d4eb2d) ^ Math.imul(side, 19349663) ^ seed)
        }
      }
    }
  }

  park(rings: Point[][], clockwiseXZ: boolean) {
    const outer = rings[0], holes = rings.slice(1)
    const fits: ClearanceTest = (p, radius) => inRing(p, outer) && !holes.some(ring => inRing(p, ring)) &&
      !rings.some(ring => ring.some((a, i) => nearSegment(p, a, ring[(i + 1) % ring.length], radius)))
    let minX = Infinity, minZ = Infinity, maxX = -Infinity, maxZ = -Infinity
    for (const p of outer) {
      minX = Math.min(minX, p.x); minZ = Math.min(minZ, p.z)
      maxX = Math.max(maxX, p.x); maxZ = Math.max(maxZ, p.z)
    }
    // Aspect ratio and topology agree in neighbouring rows even where the
    // Mercator ground scale changes; raw metric extents can round differently.
    const aspect = (maxX - minX) / Math.max(.001, maxX - minX + maxZ - minZ)
    const seed = Math.imul(Math.round(aspect * 4096), 73856093) ^ Math.imul(outer.length, 19349663)
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i], b = outer[(i + 1) % outer.length]
      const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz)
      if (length < 14) continue
      const tx = dx / length, tz = dz / length, side = clockwiseXZ ? 1 : -1
      for (let j = 0, d = 10; d < length - 4; j++, d += 27) {
        const x = a.x + tx * d, z = a.z + tz * d
        const px = x - tz * side * 4.0, pz = z + tx * side * 4.0
        const scale = .82 + .34 * noise(i, j, seed)
        if (j % 2 === 0 && this.owns(px, pz) && fits({ x: px, z: pz }, scale * 2)) {
          this.candidate(this.trees, px, pz, noise(i, j, seed + 1) * Math.PI * 2, scale, noise(i, j, seed + 2))
        }
        if (noise(i, j, seed + 3) > .2) {
          this.shrubCluster(x - tz * side * 2.3, z + tx * side * 2.3, tx, tz,
            seed ^ Math.imul(i, 83492791) ^ Math.imul(j, 2654435761), fits)
        }
      }
    }

    // Anchor the lattice to the source polygon, then visit only cells intersecting
    // this tile. A coarser density field creates groves separated by open lawn.
    const step = 19
    const firstX = Math.max(0, Math.floor(-minX / step)), firstZ = Math.max(0, Math.floor(-minZ / step))
    const endX = Math.ceil((Math.min(maxX, this.span) - minX) / step)
    const endZ = Math.ceil((Math.min(maxZ, this.span) - minZ) / step)
    for (let j = firstZ; j < endZ; j++) {
      for (let i = firstX; i < endX; i++) {
        const grove = noise(Math.floor(i / 3), Math.floor(j / 3), seed + 4)
        if (noise(i, j, seed + 5) > .24 + .66 * grove) continue
        const x = minX + (i + .16 + .68 * noise(i, j, seed + 6)) * step
        const z = minZ + (j + .16 + .68 * noise(i, j, seed + 7)) * step
        const scale = .78 + noise(i, j, seed + 8) * .50
        if (!this.owns(x, z) || !fits({ x, z }, scale * 2)) continue
        this.candidate(this.trees, x, z, noise(i, j, seed + 9) * Math.PI * 2, scale, noise(i, j, seed + 10))
      }
    }
  }

  finish(): TileFurniture {
    const occupied = new Map<number, { x: number; z: number; radius: number }[]>()
    const pack = (list: Placement[], radius: number, spacingRadius: number, cap: number) => {
      const values: number[] = []
      // Distribute limited vegetation slots throughout the tile, including later
      // park polygons even when the transport layer already filled the budget.
      if (list.length > cap) list.sort((a, b) => a.priority - b.priority)
      for (const p of list) {
        const col = Math.floor(p.x / CELL), row = Math.floor(p.z / CELL)
        const key = row * this.columns + col
        const scale = list === this.lamps ? 1 : p.value
        if (this.blockers.get(key)?.some(test => test(p, radius * scale))) continue
        const gap = spacingRadius * scale
        let crowded = false
        for (let z = Math.max(0, row - 1); z <= Math.min(this.columns - 1, row + 1) && !crowded; z++) {
          for (let x = Math.max(0, col - 1); x <= Math.min(this.columns - 1, col + 1) && !crowded; x++) {
            crowded = occupied.get(z * this.columns + x)?.some(q =>
              (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < (q.radius + gap) ** 2) ?? false
          }
        }
        if (crowded) continue
        values.push(p.x, p.z, p.yaw, p.value)
        const accepted = occupied.get(key)
        const site = { x: p.x, z: p.z, radius: gap }
        if (accepted) accepted.push(site)
        else occupied.set(key, [site])
        if (values.length === cap * 4) break
      }
      return Float32Array.from(values)
    }
    return {
      lamps: pack(this.lamps, .32, 2, 192),
      trees: pack(this.trees, 2, 1.8, TREE_CAP),
      shrubs: pack(this.shrubs, .85, .60, SHRUB_CAP),
    }
  }
}
