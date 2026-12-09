import earcut from 'earcut'
import type { Point } from './clipping'

type Section = {
  a: Point; b: Point; miterA: Point; miterB: Point
  width: number; lanes: number; deck: number; layer: number; owner: number
  distance: number; length: number; curb: boolean; rail: boolean
}
interface Vertex extends Point { y: number; u: number; v: number }
type Profile = readonly [offset: number, height: number]
type Interval = [number, number]
interface RoadBatch {
  indices: number[]
  setFinish(width: number, lanes: number, kind: number): void
  vertex(p: Point, y: number, tint: number, ao: number, nx: number, ny: number, nz: number, u: number, v: number): number
}

const CELL = 48
// Offsets are measured outwards from the paved shoulder, heights above its deck.
const curb: Profile[] = [[0, .002], [.035, .15], [.31, .15], [.31, -.03]]
const beam: Profile[] = [[.50, .46], [.40, .50], [.46, .61], [.39, .72], [.48, .76], [.51, .47]]

// The pressed beam cross-section is concave. Triangulate its end plate
// once, before projecting it onto the end plane of a junction cut.
const curbEnd = earcut(curb.flat())
const beamEnd = earcut(beam.flat())

function mix(a: number, b: number, t: number) { return a + (b - a) * t }
function interp(a: Vertex, b: Vertex, t: number): Vertex {
  return { x: mix(a.x,b.x,t), z: mix(a.z,b.z,t), y: mix(a.y,b.y,t), u: mix(a.u,b.u,t), v: mix(a.v,b.v,t) }
}

/** Unlike clipping a road-top polygon in XZ, vertical kerb faces have zero
 * projected area. Keep height and both metric UVs when a tile boundary cuts them. */
function clipProfile(vertices: Vertex[], span: number) {
  if (vertices.every(v => v.x >= 0 && v.x <= span && v.z >= 0 && v.z <= span)) return vertices
  for (const axis of ['x', 'z'] as const) {
    for (const limit of [0, span]) {
      const input = vertices
      if (!input.length) return input
      vertices = []
      let prev = input[input.length-1]
      for (const next of input) {
        const wasInside = limit === 0 ? prev[axis] >= limit : prev[axis] <= limit
        const inside = limit === 0 ? next[axis] >= limit : next[axis] <= limit
        if (wasInside !== inside) {
          const cut = interp(prev, next, (limit - prev[axis]) / (next[axis] - prev[axis]))
          cut[axis] = limit
          vertices.push(cut)
        }
        if (inside) vertices.push(next)
        prev = next
      }
    }
  }
  return vertices
}

function face(batch: RoadBatch, vertices: Vertex[], tint: number, span: number) {
  const [a,b,c] = vertices
  const ux = b.x-a.x, uy = b.y-a.y, uz = b.z-a.z
  const vx = c.x-a.x, vy = c.y-a.y, vz = c.z-a.z
  const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx
  const n = Math.hypot(nx,ny,nz)
  if (n < 1e-9) return
  vertices = clipProfile(vertices, span)
  if (vertices.length < 3) return
  // Give vertical faces coincident with a seam a single owner. Other faces
  // clip to the exact seam and share only an edge with their neighbour.
  if (vertices.every(v => v.x === span) || vertices.every(v => v.z === span)) return
  const start = batch.vertex(vertices[0], vertices[0].y, tint, 1, nx/n, ny/n, nz/n, vertices[0].u, vertices[0].v)
  for (let i = 1; i < vertices.length; i++) {
    const p = vertices[i]
    batch.vertex(p, p.y, tint, 1, nx/n, ny/n, nz/n, p.u, p.v)
    if (i >= 2) batch.indices.push(start, start+i-1, start+i)
  }
}

function vertex(s: Section, side: number, t: number, [offset, height]: Profile): Vertex {
  const lateral = side * (s.width / 2 + offset)
  return {
    x: mix(s.a.x, s.b.x, t) + mix(s.miterA.x, s.miterB.x, t) * lateral,
    z: mix(s.a.z, s.b.z, t) + mix(s.miterA.z, s.miterB.z, t) * lateral,
    y: s.deck + height, u: s.width / 2 + lateral, v: s.distance + s.length*t,
  }
}

function sweep(batch: RoadBatch, s: Section, side: number, lo: number, hi: number, profile: Profile[], tint: number, span: number) {
  const a = profile.map(p => vertex(s, side, lo, p)), b = profile.map(p => vertex(s, side, hi, p))
  for (let i = 1; i < profile.length; i++) {
    const quad = [a[i-1], a[i], b[i], b[i-1]]
    if (side < 0) quad.reverse()
    face(batch, quad, tint, span)
  }
}

function capCut(batch: RoadBatch, s: Section, side: number, t: number, profile: Profile[], triangles: number[], tint: number, span: number, atStart: boolean) {
  // Only cap the new cuts at road openings. Adjacent sections meet at the
  // original miter, and the tile clipper must never cap a continuous rail.
  if (t === 0 || t === 1) return
  const corners = profile.map(p => vertex(s,side,t,p))
  for (let i=0; i<triangles.length; i+=3) {
    const polygon = [corners[triangles[i]], corners[triangles[i+1]], corners[triangles[i+2]]]
    if ((side > 0) !== atStart) polygon.reverse()
    face(batch,polygon,tint,span)
  }
}

function support(batch: RoadBatch, s: Section, side: number, t: number, span: number) {
  const left = t - .065/s.length, right = t + .065/s.length
  const section: Profile[] = [[.47,.01],[.47,.62],[.56,.62],[.56,.01]]
  const tint = 0x8a9a9e
  sweep(batch, s, side, left, right, section, tint, span)
  const near = section.map(p => vertex(s,side,left,p)), far = section.map(p => vertex(s,side,right,p))
  if (side > 0) near.reverse()
  else far.reverse()
  face(batch,near,tint,span)
  face(batch,far,tint,span)
}

/** Range of this shoulder covered by a different same-layer road. Test
 * against its oriented deck, so openings also work at unsplit T-junctions. */
function deckOverlap(a: Point, b: Point, other: Section): Interval | undefined {
  const tx = (other.b.x-other.a.x) / other.length, tz = (other.b.z-other.a.z) / other.length
  const x = a.x-other.a.x, z = a.z-other.a.z, dx = b.x-a.x, dz = b.z-a.z
  let lo = 0, hi = 1
  const slab = (start: number, step: number, min: number, max: number) => {
    if (Math.abs(step) < 1e-9) return start >= min && start <= max
    const a = (min-start)/step, b = (max-start)/step
    lo = Math.max(lo, Math.min(a,b))
    hi = Math.min(hi, Math.max(a,b))
    return hi > lo
  }
  const half = other.width/2 + .25
  if (slab(x*tx+z*tz, dx*tx+dz*tz, -.25, other.length+.25) &&
      slab(-x*tz+z*tx, -dx*tz+dz*tx, -half, half)) return [lo,hi]
}

/** For every raised edge, subtract the deck footprints that cross it. Deferring
 * just the trim lets line features arrive in any order. A tile-local grid keeps
 * the number of shoulder/deck intersection tests proportional to nearby roads. */
export class RoadEdges {
  private readonly grid = new Map<number, Section[]>()
  private readonly edges: Section[] = []
  private readonly stride: number
  constructor(private readonly span: number) { this.stride = Math.ceil(span/CELL)+2 }

  private cells(a: Point, b: Point, pad: number, visit: (key: number) => void) {
    const minX = Math.max(-1, Math.floor((Math.min(a.x,b.x)-pad)/CELL))
    const maxX = Math.min(this.stride-2, Math.floor((Math.max(a.x,b.x)+pad)/CELL))
    const minZ = Math.max(-1, Math.floor((Math.min(a.z,b.z)-pad)/CELL))
    const maxZ = Math.min(this.stride-2, Math.floor((Math.max(a.z,b.z)+pad)/CELL))
    for (let z = minZ; z <= maxZ; z++) {
      for (let x = minX; x <= maxX; x++) visit((z+1)*this.stride+x+1)
    }
  }

  add(s: Section) {
    const pad = 2.5*(s.width/2+1)
    if (Math.min(s.a.x,s.b.x)>this.span+pad || Math.max(s.a.x,s.b.x)<-pad ||
        Math.min(s.a.z,s.b.z)>this.span+pad || Math.max(s.a.z,s.b.z)<-pad) return
    this.cells(s.a,s.b,s.width/2+.4,key => {
      const bucket = this.grid.get(key)
      if (bucket) bucket.push(s)
      else this.grid.set(key,[s])
    })
    if (s.curb || s.rail) this.edges.push(s)
  }

  private runs(s: Section, side: number) {
    const a = vertex(s,side,0,[.30,0]), b = vertex(s,side,1,[.30,0])
    const candidates = new Set<Section>()
    this.cells(a,b,.75,key => {
      for (const other of this.grid.get(key) ?? []) {
        // The layer separation of the map decks is centimetres. Also mask
        // lower trim under a higher deck to keep steel from poking through it.
        if (s.owner !== other.owner && s.layer <= other.layer) candidates.add(other)
      }
    })
    const covered: Interval[] = []
    for (const other of candidates) {
      const hit = deckOverlap(a,b,other)
      if (hit) covered.push(hit)
    }
    covered.sort((a,b) => a[0] - b[0])
    const runs: Interval[] = []
    let start = 0
    for (const [lo,hi] of covered) {
      if (lo > start) runs.push([start,lo])
      start = Math.max(start,hi)
    }
    if (start < 1) runs.push([start,1])
    return runs
  }

  emit(batch: RoadBatch) {
    for (const s of this.edges) {
      for (const side of [-1,1]) {
        for (const [lo,hi] of this.runs(s,side)) {
          if ((hi-lo)*s.length < .08) continue
          if (s.curb) {
            batch.setFinish(s.width,s.lanes,2)
            sweep(batch,s,side,lo,hi,curb,0xc2c3be,this.span)
            capCut(batch,s,side,lo,curb,curbEnd,0xb9bbb6,this.span,true)
            capCut(batch,s,side,hi,curb,curbEnd,0xb9bbb6,this.span,false)
          }
          if (s.rail) {
            batch.setFinish(s.width,s.lanes,3)
            sweep(batch,s,side,lo,hi,beam,0xb0c0c6,this.span)
            capCut(batch,s,side,lo,beam,beamEnd,0x98a6ad,this.span,true)
            capCut(batch,s,side,hi,beam,beamEnd,0x98a6ad,this.span,false)
            const from = s.distance+lo*s.length+.07, to = s.distance+hi*s.length-.07
            for (let d = Math.ceil((from-2)/8)*8+2; d < to; d += 8) {
              support(batch,s,side,(d-s.distance)/s.length,this.span)
            }
          }
        }
      }
    }
    this.edges.length = 0
    this.grid.clear()
  }
}
