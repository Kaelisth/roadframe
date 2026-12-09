import { roofDetails, setback } from './roof'
import { landmarkFootprints, overlapsLandmark } from '../map/landmarkFootprints'
import { GROUND_COLOR } from '../core/palette'
import { roadRank, roadSurfaceY } from '../map/roadSurface'
import { type GroupName, type MeshData, type RoadClass, type RoadLine, type Source, type TileData, type TileId } from '../map/types'
import { RoadEdges } from './roadEdges'
import { FurnitureSampler, streetSeed } from './furniture'
import { clipFace, clipLine, overlapsTile, samePoint, signedArea, triangulate, type Point } from './clipping'

export type { Point } from './clipping'
export interface RoadOptions {
  class: RoadClass
  width: number
  layer?: number
  lanes?: number
  oneWay?: -1 | 0 | 1
  access?: string
  id?: string
  startNode?: boolean
  endNode?: boolean
  bridge?: boolean
  tunnel?: boolean
}

const srgb = Array.from({ length: 256 }, (_, value) => {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})
// Parks and water have different vertex colors and elevations but share one material.
const batchNames = ['buildings', 'roads', 'surfaces'] as const

/** Affine UVs on a source triangle. Evaluating this frame after clipping is
 * equivalent to interpolating the original vertex UVs at every cut. */
interface UvFrame {
  origin: Point
  u: number
  v: number
  ux: number
  uz: number
  vx: number
  vz: number
}

class Batch {
  readonly positions: number[] = []
  readonly colors: number[] = []
  readonly normals: number[] = []
  readonly indices: number[] = []

  private readonly uvs?: number[]
  private readonly roadInfo?: number[]
  private roadWidth = 0
  private laneCount = 0
  private finishKind = 0

  constructor(textured = false, road = false) {
    if (textured) this.uvs = []
    if (road) this.roadInfo = []
  }

  setFinish(width: number, lanes: number, kind: number) {
    this.roadWidth = width
    this.laneCount = lanes
    this.finishKind = kind
  }

  vertex(p: Point, y: number, tint: number, ao = 1, nx = 0, ny = 1, nz = 0, u = 0, v = 0): number {
    const index = this.positions.length / 3
    this.positions.push(p.x, y, p.z)
    this.colors.push(ao * srgb[(tint >> 16) & 255], ao * srgb[(tint >> 8) & 255], ao * srgb[tint & 255])
    this.normals.push(nx, ny, nz)
    this.uvs?.push(u, v)
    this.roadInfo?.push(this.roadWidth, this.laneCount, this.finishKind)
    return index
  }

  face(points: Point[], y: number, tint: number, span: number, shade?: (p: Point) => number, uv?: UvFrame) {
    const clipped = clipFace(points, span)
    if (clipped.length < 3) return
    const area = signedArea(clipped)
    if (Math.abs(area) < 1e-8) return
    const start = this.positions.length / 3
    for (const point of clipped) {
      if (uv) {
        const dx = point.x - uv.origin.x, dz = point.z - uv.origin.z
        this.vertex(point, y, tint, 1, 0, 1, 0, uv.u + dx * uv.ux + dz * uv.uz, uv.v + dx * uv.vx + dz * uv.vz)
      } else this.vertex(point, y, tint, shade?.(point))
    }
    for (let i = 1; i < clipped.length - 1; i++) {
      if (area > 0) this.indices.push(start, start + i + 1, start + i)
      else this.indices.push(start, start + i, start + i + 1)
    }
  }

  /** A/B form a road cross-section and C lies on the same side as A at the
   * other end. This preserves longitudinal UVs through angled miter joins. */
  roadTriangle(a: Point, b: Point, c: Point, uA: number, uB: number, vA: number, vC: number,
    y: number, tint: number, span: number) {
    const dx = b.x - a.x, dz = b.z - a.z, ex = c.x - a.x, ez = c.z - a.z
    const det = dx * ez - dz * ex
    if (Math.abs(det) < 1e-8) return
    this.face([a, b, c], y, tint, span, undefined, {
      origin: a, u: uA, v: vA, ux: (uB - uA) * ez / det, uz: -(uB - uA) * ex / det,
      vx: -(vC - vA) * dz / det, vz: (vC - vA) * dx / det,
    })
  }

  pack(): MeshData {
    return {
      positions: Float32Array.from(this.positions), normals: Float32Array.from(this.normals),
      colors: Float32Array.from(this.colors), indices: Uint32Array.from(this.indices),
      ...(this.uvs && { uvs: Float32Array.from(this.uvs) }),
      ...(this.roadInfo && { roadInfo: Float32Array.from(this.roadInfo) }),
    }
  }
}

function cleanRing(ring: Point[]) {
  const clean = ring.filter((p, i) => i === 0 || !samePoint(p, ring[i - 1]))
  if (clean.length > 1 && samePoint(clean[0], clean[clean.length - 1])) clean.pop()
  return clean
}

export class TileBuilder {
  private readonly batches = { buildings: new Batch(true), roads: new Batch(true, true), surfaces: new Batch() }
  private readonly lines: RoadLine[] = []
  private readonly furniture: FurnitureSampler
  private readonly edges: RoadEdges
  private waySequence = 0

  private readonly landmarks: ReturnType<typeof landmarkFootprints>

  constructor(readonly span: number, id?: TileId) {
    this.landmarks = id ? landmarkFootprints(id,span) : []
    this.furniture = new FurnitureSampler(span)
    this.edges = new RoadEdges(span)
    for (const site of this.landmarks) {
      this.furniture.footprint([site.ring])
      this.edges.footprint([site.ring])
    }
  }

  private surface(batch: Batch, rings: Point[][], y: number, tint: number) {
    const { points, indices: tris } = triangulate(rings)
    const isInside = points.every(p => p.x >= 0 && p.x <= this.span && p.z >= 0 && p.z <= this.span)
    if (isInside) {
      const start = batch.positions.length / 3
      for (const p of points) batch.vertex(p, y, tint)
      // Earcut's triangles have positive signed area in the X/Z plane.
      for (let i = 0; i < tris.length; i += 3) batch.indices.push(start + tris[i], start + tris[i + 2], start + tris[i + 1])
    } else {
      for (let i = 0; i < tris.length; i += 3) batch.face([points[tris[i]], points[tris[i + 1]], points[tris[i + 2]]], y, tint, this.span)
    }
  }

  building(input: Point[][], height: number, base = 0, tint = 0xe1e2df, facadePhase = ((tint ^ Math.round(height * 10)) & 1023) * 2.8) {
    const shadowLength = base === 0 ? Math.max(0.75, Math.min(3.4, height * 0.10)) : 0
    if (!(height > base) || !input.length || !overlapsTile(input[0], this.span, shadowLength)) return
    const rings = input.map(cleanRing).filter(r => r.length >= 3 && Math.abs(signedArea(r)) > 1e-6)
    if (!rings.length || this.landmarks.some(site => overlapsLandmark(site, rings))) return
    if (base < 6) {
      this.furniture.footprint(rings)
      this.edges.footprint(rings)
    }
    this.furniture.frontage(rings[0], base, height, facadePhase)
    const batch = this.batches.buildings
    const phase = ((Math.round(facadePhase / 2.8) * 131) >>> 0) % 257 / 256
    const upper = height >= 32 ? setback(rings,phase) : undefined
    const shoulder = upper ? height - (height-base) * (.20 + .08*phase) : height
    this.walls(rings,base,shoulder,height,base,tint,facadePhase,shadowLength)
    if (upper) {
      // The lower slab continues beneath the upper volume; its only exposed
      // part is the horizontal terrace. Both tiers respect courtyard holes.
      this.surface(batch,rings,shoulder,tint)
      this.walls(upper,shoulder,height,height,base,tint,facadePhase,0)
    }
    const roof = upper ?? rings
    this.surface(batch,roof,height,tint)
    const mast = roofDetails(batch,roof,height,phase,this.span)
    if (mast) this.furniture.beacon(mast.p,mast.top)
  }

  private walls(rings: Point[][], bottom: number, top: number, height: number, base: number,
    tint: number, facadePhase: number, shadowLength: number) {
    const batch = this.batches.buildings
    const ao = (y: number) => .64 + .31 * (y-base) / (height-base)
    rings.forEach((ring, ringIndex) => {
      // Orient walls outward for the exterior, inward for a courtyard.
      const reverse = (signedArea(ring) < 0) !== (ringIndex > 0)
      let edgeOffset = facadePhase
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const first = reverse ? ring[i] : ring[j]
        const last = reverse ? ring[j] : ring[i]
        const len = Math.hypot(last.x - first.x, last.z - first.z)
        const edgeStart = edgeOffset
        edgeOffset += len
        const nx = (last.z - first.z) / len
        const nz = (first.x - last.x) / len
        if (shadowLength && ringIndex === 0) {
          // Extrude only the silhouette facing away from the NW sun. Keep the
          // strip below parks, water and asphalt without another draw call.
          const dx = 0.65 * shadowLength, dz = 0.76 * shadowLength
          const reach = nx * dx + nz * dz
          if (reach > 0.12) {
            const shade = (p: Point) => 0.57 + 0.43 * Math.min(1, Math.max(0, ((p.x - first.x) * nx + (p.z - first.z) * nz) / reach))
            batch.face([first, last, { x: last.x + dx, z: last.z + dz }, { x: first.x + dx, z: first.z + dz }],
              -0.022, GROUND_COLOR, this.span, shade)
          }
        }
        const edge = clipLine(first, last, this.span)
        if (!edge) continue
        const [a, b] = edge
        // Measure from the original wall, not from the first visible vertex.
        const uA = edgeStart + Math.hypot(a.x - first.x, a.z - first.z)
        const uB = edgeStart + Math.hypot(b.x - first.x, b.z - first.z)
        const start = batch.vertex(a, bottom, tint, ao(bottom), nx, 0, nz, uA, bottom)
        batch.vertex(a, top, tint, ao(top), nx, 0, nz, uA, top)
        batch.vertex(b, top, tint, ao(top), nx, 0, nz, uB, top)
        batch.vertex(b, bottom, tint, ao(bottom), nx, 0, nz, uB, bottom)
        batch.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
      }
    })
  }

  area(kind: 'park' | 'water', input: Point[][], tint?: number) {
    if (!input.length || !overlapsTile(input[0], this.span)) return
    const rings = input.map(cleanRing).filter(r => r.length >= 3)
    if (!rings.length) return
    if (kind === 'water') this.furniture.footprint(rings)
    else this.furniture.park(rings, signedArea(rings[0]) > 0)
    this.surface(this.batches.surfaces, rings,
      kind === 'park' ? 0.025 : 0.04, tint ?? (kind === 'park' ? 0x9fb59b : 0x93b7bd))
  }

  road(input: Point[], options: RoadOptions) {
    const half = options.width * 0.5
    const rank = roadRank[options.class]
    if (!(half > 0) || !overlapsTile(input, this.span, Math.max((half + 2.6) * 2.5, half + (rank >= 2 ? 20 : 4)))) return
    const points = input.filter((p, i) => i === 0 || !samePoint(p, input[i - 1]))
    if (points.length < 2) return
    const y = roadSurfaceY(options.class, options.layer ?? 0)
    const tint = rank === 0 ? 0x8b9194 : rank === 1 ? 0x797f85 : 0x626d74
    const segments = points.slice(1).map((p, i) => {
      const dx = p.x - points[i].x
      const dz = p.z - points[i].z
      const len = Math.hypot(dx, dz)
      return { nx: -dz / len, nz: dx / len, len }
    })
    const miters = points.map((_, i) => {
      const prev = segments[Math.max(0, i - 1)]
      const next = segments[Math.min(i, segments.length - 1)]
      const d = Math.max(0.4, 1 + prev.nx * next.nx + prev.nz * next.nz)
      return { x: (prev.nx + next.nx) / d, z: (prev.nz + next.nz) / d }
    })
    const pairs = points.map((p, i) => {
      const x = miters[i].x * half, z = miters[i].z * half
      return [{ x: p.x + x, z: p.z + z }, { x: p.x - x, z: p.z - z }]
    })
    const lanes = Math.max(1, Math.min(16, Math.round(options.lanes || options.width / 3.4)))
    const owner = this.waySequence++
    const seed = streetSeed(options.id ?? '')
    let length = 0
    for (let i = 0; i < segments.length; i++) {
      const a = pairs[i], b = pairs[i + 1]
      const batch = this.batches.roads
      // Use triangles before clipping. Very sharp bends can produce a concave quad.
      const seg = segments[i]
      this.edges.add({
        a: points[i], b: points[i+1], miterA: miters[i], miterB: miters[i+1],
        width: options.width, lanes, deck: y, layer: options.layer ?? 0, owner, ordinal: i,
        distance: length, length: seg.len, curb: rank >= 1,
        sidewalk: rank >= 1 && options.class !== 'motorway' && !options.bridge && !options.tunnel, rail: !!options.bridge || options.class === 'motorway',
      })
      batch.setFinish(options.width, lanes, 0)
      batch.roadTriangle(a[0], a[1], b[0], options.width, 0, length, length + seg.len, y, tint, this.span)
      batch.roadTriangle(b[1], b[0], a[1], 0, options.width, length + seg.len, length, y, tint, this.span)
      if (!options.tunnel) {
        this.furniture.roadway(points[i], points[i + 1], half)
        if (rank >= 2) this.furniture.street(points[i], seg.nx, seg.nz, seg.len, length, half,
          y, seed, !options.bridge && !(options.layer ?? 0),
          !options.bridge && !(options.layer ?? 0) && options.class !== 'motorway' && options.class !== 'trunk')
      }
      if (rank >= 2 && (options.lanes ?? 2) >= 2) {
        batch.setFinish(options.width, lanes, 1)
        const p = points[i]
        const nx = seg.nx * 0.13, nz = seg.nz * 0.13
        // Accumulate path length across vertices so a dash does not restart at each bend.
        for (let d = Math.floor(length / 13) * 13; d < length + seg.len; d += 13) {
          const start = Math.max(0, d - length), end = Math.min(seg.len, d + 4.6 - length)
          if (end <= start) continue
          const ax = p.x + seg.nz * start, az = p.z - seg.nx * start
          const bx = p.x + seg.nz * end, bz = p.z - seg.nx * end
          batch.face([{ x: ax + nx, z: az + nz }, { x: ax - nx, z: az - nz },
            { x: bx - nx, z: bz - nz }, { x: bx + nx, z: bz + nz }], y + 0.008, 0xe4e3dc, this.span,
            undefined, { origin: p, u: half, v: length, ux: seg.nx, uz: seg.nz, vx: seg.nz, vz: -seg.nx })
        }
      }
      length += seg.len
    }
    this.recordLine(points, options)
  }

  private recordLine(points: Point[], opts: RoadOptions) {
    let part: Point[] = []
    let startNode = false
    let endNode = false
    const flush = () => {
      if (part.length >= 2) this.lines.push({
        points: Float32Array.from(part.flatMap(p => [p.x, p.z])),
        id: opts.id ?? '', roadClass: opts.class, width: opts.width, layer: opts.layer ?? 0,
        oneWay: opts.oneWay ?? 0, access: opts.access ?? 'unspecified',
        startNode, endNode,
        brunnel: opts.bridge ? 'bridge' : opts.tunnel ? 'tunnel' : '',
      })
      part = []
    }
    for (let i = 1; i < points.length; i++) {
      const edge = clipLine(points[i - 1], points[i], this.span)
      if (!edge) { flush(); continue }
      // Use half-open ownership for a centreline coincident with a seam.
      if (edge.every(p => Math.abs(p.x - this.span) < 1e-7) || edge.every(p => Math.abs(p.z - this.span) < 1e-7)) {
        flush()
        continue
      }
      if (part.length && !samePoint(part[part.length - 1], edge[0])) flush()
      if (!part.length) {
        startNode = i === 1 && opts.startNode !== false && samePoint(edge[0], points[0])
        part.push(edge[0])
      }
      endNode = i === points.length - 1 && opts.endNode !== false && samePoint(edge[1], points[i])
      part.push(edge[1])
    }
    flush()
  }

  finish(id: TileId, source: Source): TileData {
    this.edges.emit(this.batches.roads)
    const meshes: Partial<Record<GroupName, MeshData>> = {}
    for (const key of batchNames) if (this.batches[key].indices.length) meshes[key] = this.batches[key].pack()
    return { id, source, meshes, centerlines: this.lines, furniture: this.furniture.finish() }
  }
}
