import type { TileFurniture } from '../map/types'
import { clipLine, signedArea, type Point } from './clipping'

const CELL = 32
type ClearanceTest = (p: Point, radius: number) => boolean
type Placement = { x: number; z: number; yaw: number; value: number; priority: number }
const MAX_CROWN = 2.6
const TREE_CAP = 168
const SHRUB_CAP = 240
const SIGN_CAP = 96
const MAX_SIGN_SETBACK = 18
interface FacadeMount extends Point {
  nx: number; nz: number; bottom: number; height: number; hue: number; priority: number
}
interface ShopRoad { a: Point; tx: number; tz: number; length: number; half: number }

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
  private readonly crossings: Placement[] = []
  private readonly walks: {x:number,z:number,tx:number,tz:number,deck:number,length:number}[] = []
  private readonly lamps: Placement[] = []
  private readonly trees: Placement[] = []
  private readonly shrubs: Placement[] = []
  private readonly frontages: number[] = []
  private readonly mounts: FacadeMount[] = []
  private readonly roofLights = new Map<string, {x: number; z: number; y: number}>()
  private readonly shopRoads = new Map<number, ShopRoad[]>()
  private readonly blockers = new Map<number, ClearanceTest[]>()
  private readonly columns: number

  constructor(private readonly span: number) { this.columns = Math.ceil(span / CELL) }

  private register<T>(grid: Map<number, T[]>, minX: number, minZ: number, maxX: number, maxZ: number, value: T) {
    const last = this.columns - 1
    for (let z = Math.max(0, Math.floor(minZ / CELL)); z <= Math.min(last, Math.floor(maxZ / CELL)); z++) {
      for (let x = Math.max(0, Math.floor(minX / CELL)); x <= Math.min(last, Math.floor(maxX / CELL)); x++) {
        const key = z * this.columns + x
        const items = grid.get(key)
        if (items) items.push(value)
        else grid.set(key, [value])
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
    this.register(this.blockers, minX - MAX_CROWN, minZ - MAX_CROWN, maxX + MAX_CROWN, maxZ + MAX_CROWN, (p, radius) => {
      if (p.x < minX - radius || p.z < minZ - radius || p.x > maxX + radius || p.z > maxZ + radius) return false
      if (inRing(p, outer) && !holes.some(hole => inRing(p, hole))) return true
      return rings.some(ring => ring.some((a, i) => nearSegment(p, a, ring[(i + 1) % ring.length], radius)))
    })
  }

  roadway(a: Point, b: Point, half: number) {
    const pad = half + MAX_CROWN
    this.register(this.blockers, Math.min(a.x, b.x) - pad, Math.min(a.z, b.z) - pad,
      Math.max(a.x, b.x) + pad, Math.max(a.z, b.z) + pad, (p, radius) => nearSegment(p, a, b, half + radius))
  }

  private owns(x: number, z: number) {
    return x >= 0 && x < this.span && z >= 0 && z < this.span
  }

  /** A blade bracket is mounted on an original exterior wall, never a tile cut.
   * Terrace volumes without street-level walls cannot host a shop sign. */
  frontage(outer: Point[], base: number, height: number, facadePhase: number) {
    if (base > 2.5 || height < 5.8) return
    const sign = Math.sign(signedArea(outer))
    const seed = Math.round(facadePhase * 10)
    for (let i = 0; i < outer.length; i++) {
      const a = outer[i], b = outer[(i + 1) % outer.length]
      const dx = b.x - a.x, dz = b.z - a.z
      const length = Math.hypot(dx, dz)
      if (length < 4.5) continue
      const segment = clipLine(a,b,this.span)
      if (segment) this.frontages.push(segment[0].x,segment[0].z,segment[1].x,segment[1].z,Math.abs(seed+i)%241)
      const nx = sign * dz / length, nz = -sign * dx / length
      const divisions = Math.max(1, Math.floor(length / 28))
      for (let j = 0; j < divisions; j++) {
        const f = (j + .27 + .46 * noise(i, j, seed)) / divisions
        const x = a.x + f * dx, z = a.z + f * dz
        if (!this.owns(x, z)) continue
        const bottom = Math.max(base + .1, 2.9 + 1.3 * noise(i, j, seed + 7))
        const boardHeight = Math.min(height - bottom - .2, 2.4 + 1.2 * noise(i, j, seed + 8))
        if (boardHeight < 1.8) continue
        this.mounts.push({ x, z, nx, nz, bottom, height: boardHeight,
          hue: Math.floor(noise(i, j, seed + 11) * 6), priority: noise(i, j, seed + 13) })
      }
    }
  }

  crossing(x: number, z: number, yaw: number, deck: number) {
    this.candidate(this.crossings,x,z,yaw,deck,noise(x*16,z*16,8021))
  }

  promenade(a: Point,b: Point,deck: number) {
    const dx = b.x-a.x, dz = b.z-a.z, length = Math.hypot(dx,dz)
    if (length<8) return
    const count = Math.max(1,Math.round(length/17))
    for (let i=0; i<count; i++) {
      const t = (i+.5)/count, x = a.x + dx*t, z = a.z + dz*t
      if (!this.owns(x,z)) continue
      this.walks.push({ x,z,tx:dx/length,tz:dz/length,deck,length:Math.min(20,length/count-1.2) })
    }
  }

  private packWalks(occupied: Map<number,{x:number;z:number;radius:number}[]>) {
    const walks: number[] = []
    const score = (p: Point) => noise(p.x*16,p.z*16,6011)
    this.walks.sort((a,b) => score(a)-score(b))
    for (const p of this.walks) {
      // Intersections are removed by RoadEdges. Verify the complete walking
      // span against the final set of obstacles, including later buildings.
      let start = 0, longest = 0, end = 0
      const count = Math.ceil(p.length/.6)
      for (let i=0; i<=count; i++) {
        const d=(i/count-.5)*p.length
        const x=p.x+p.tx*d, z=p.z+p.tz*d
        const col = Math.floor(x/CELL), row = Math.floor(z/CELL)
        const obstacles = this.blockers.get(row*this.columns+col)
        let blocked = !this.owns(x,z) || !!obstacles?.some(test => test({x,z},.41))
        for (let r=Math.max(0,row-1); !blocked && r<=Math.min(row+1,this.columns-1); r++) {
          for (let c=Math.max(0,col-1); !blocked && c<=Math.min(col+1,this.columns-1); c++) {
            blocked = !!occupied.get(r*this.columns+c)?.some(q=>
              (q.x-x)**2+(q.z-z)**2 < (q.radius < 1.5 ? 1.24 : .79)**2)
          }
        }
        if (blocked) start=i+1
        else if (i-start>longest) { longest=i-start; end=i }
      }
      const length=longest/count*p.length
      if (length < 5.75) continue
      const d=((end-longest*.5)/count-.5)*p.length
      walks.push(p.x+p.tx*d,p.z+p.tz*d,Math.atan2(p.tx,p.tz),length,p.deck+.15)
      if (walks.length===5*340) break
    }
    return Float32Array.from(walks)
  }

  beacon(point: Point, topY: number) {
    if (!this.owns(point.x, point.z)) return
    // Overlapping building parts often represent the same tower.
    const key = Math.floor(point.x / 4) + '/' + Math.floor(point.z / 4)
    const y = topY + .15
    if (y > (this.roofLights.get(key)?.y ?? -Infinity)) this.roofLights.set(key, { ...point, y })
  }

  /** Cast a short ray from the bracket towards its nearest facing carriageway.
   * This rejects shared party walls, small enclosed yards and other buildings
   * in front of an apparent frontage. Occupancy includes all source features. */
  private packSigns() {
    const values: number[] = []
    const accepted = new Map<number, Point[]>()
    const cellAt = (x: number, z: number) => Math.floor(z / CELL) * this.columns + Math.floor(x / CELL)
    for (const p of this.mounts.sort((a, b) => a.priority - b.priority || a.x - b.x || a.z - b.z)) {
      const key = cellAt(p.x, p.z)
      const roads = this.shopRoads.get(key)
      if (!roads) continue
      let nearest = Infinity, ux = 0, uz = 0
      for (const road of roads) {
        const along = Math.max(0, Math.min(road.length, (p.x - road.a.x) * road.tx + (p.z - road.a.z) * road.tz))
        const dx = road.a.x + road.tx * along - p.x, dz = road.a.z + road.tz * along - p.z
        const distance = Math.hypot(dx, dz), gap = distance - road.half
        if (gap < 1.4 || gap > MAX_SIGN_SETBACK || gap >= nearest || dx * p.nx + dz * p.nz < .78 * distance) continue
        nearest = gap; ux = dx / distance; uz = dz / distance
      }
      if (!Number.isFinite(nearest)) continue
      let blocked = false
      for (let d = .42; d < nearest - .25; d += 1.1) {
        const q = { x: p.x + d * ux, z: p.z + d * uz }
        if (!this.owns(q.x, q.z)) continue
        if (this.blockers.get(cellAt(q.x, q.z))?.some(test => test(q, .20))) { blocked = true; break }
      }
      if (blocked || accepted.get(key)?.some(q => Math.hypot(p.x-q.x, p.z-q.z) < 15)) continue
      values.push(p.x, p.z, p.bottom, Math.atan2(p.nx, p.nz), p.height, p.hue)
      this.register(accepted, p.x - 15, p.z - 15, p.x + 15, p.z + 15, p)
      if (values.length === SIGN_CAP * 6) break
    }
    return Float32Array.from(values)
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
    half: number, deck: number, seed: number, plant: boolean, shops = plant, plaza = false) {
    if (shops) {
      const tx = nz, tz = -nx
      const bx = a.x + tx * length, bz = a.z + tz * length
      const pad = half + MAX_SIGN_SETBACK
      this.register(this.shopRoads, Math.min(a.x, bx) - pad, Math.min(a.z, bz) - pad,
        Math.max(a.x, bx) + pad, Math.max(a.z, bz) + pad, { a, tx, tz, length, half })
    }
    if (plaza) return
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
        const scale = list === this.lamps || list === this.crossings ? 1 : p.value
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
      crossings: pack(this.crossings,.48,3.5,224),
      lamps: pack(this.lamps, .32, 2, 192),
      trees: pack(this.trees, 2, 1.8, TREE_CAP),
      shrubs: pack(this.shrubs, .85, .60, SHRUB_CAP),
      walks: this.packWalks(occupied),
      signs: this.packSigns(),
      frontages: Float32Array.from(this.frontages),
      beacons: Float32Array.from([...this.roofLights.values()].sort((a,b) => b.y-a.y || a.x-b.x || a.z-b.z)
        .slice(0, 64).flatMap(p => [p.x, p.z, p.y])),
    }
  }
}
