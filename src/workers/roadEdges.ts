import earcut from 'earcut'
import type { FurnitureSampler } from './furniture'
import { PavingClearance, mask, type PavingMask } from './paving'
import type { Point } from './clipping'
import { facet as face, type FacetVertex as Vertex } from './facets'
import { paintRoad, type RoadBatch, type Interval, type Section } from './markings'

type Profile = readonly [offset: number, height: number]

const CELL = 48
// Offsets are measured outwards from the paved shoulder, heights above its deck.
const curb: Profile[] = [[0, .002], [.035, .15], [.31, .15], [.31, -.69]]
const beam: Profile[] = [[.50, .46], [.40, .50], [.46, .61], [.39, .72], [.48, .76], [.51, .47]]

// The pressed beam cross-section is concave. Triangulate its end plate
// once, before projecting it onto the end plane of a junction cut.
const curbEnd = earcut(curb.flat())
const beamEnd = earcut(beam.flat())

function mix(a: number, b: number, t: number) { return a + (b - a) * t }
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
  private readonly paving: PavingClearance
  constructor(private readonly span: number) {
    this.stride = Math.ceil(span/CELL)+2
    this.paving = new PavingClearance(span)
  }

  footprint(rings: Point[][]) { this.paving.footprint(rings) }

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
    const pad = 2.5*(s.width/2+2.51)
    if (Math.min(s.a.x,s.b.x)>this.span+pad || Math.max(s.a.x,s.b.x)<-pad ||
        Math.min(s.a.z,s.b.z)>this.span+pad || Math.max(s.a.z,s.b.z)<-pad) return
    this.cells(s.a,s.b,pad,key => {
      const bucket = this.grid.get(key)
      if (bucket) bucket.push(s)
      else this.grid.set(key,[s])
    })
    if (s.curb || s.rail || s.paint || s.country) this.edges.push(s)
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
    const atGrade: Interval[] = []
    const covered: Interval[] = []
    for (const other of candidates) {
      const hit = deckOverlap(a,b,other)
      if (hit) {
        covered.push(hit)
        const sine = ((other.b.x-other.a.x)*(s.b.z-s.a.z)-(other.b.z-other.a.z)*(s.b.x-s.a.x)) / (s.length*other.length)
        if (s.layer === other.layer && other.sidewalk && Math.abs(sine) > .29) atGrade.push(hit)
      }
    }
    covered.sort((a,b) => a[0] - b[0])
    const runs: Interval[] = []
    let start = 0
    for (const [lo,hi] of covered) {
      if (lo > start) runs.push([start,lo])
      start = Math.max(start,hi)
    }
    if (start < 1) runs.push([start,1])
    return { runs, atGrade }
  }

  private walk(batch:RoadBatch, s:Section, side:number, lo:number, hi:number) {
    const inner:Profile = [.31,.15], outer:Profile = [2.51,.15]
    const a=vertex(s,side,lo,inner), b=vertex(s,side,hi,inner)
    const c=vertex(s,side,hi,outer), d=vertex(s,side,lo,outer)
    const neighbours=new Set<Section>()
    this.cells(a,b,6,key=>{
      for (const other of this.grid.get(key) ?? []) {
        if ((other.owner !== s.owner || Math.abs(other.ordinal-s.ordinal)>1) && s.layer <= other.layer) neighbours.add(other)
      }
    })
    const cuts:PavingMask[]=[]
    for (const other of neighbours) {
      // Shared corners belong to one way. Both streets always yield to the
      // carriageway; the order only affects coincident paving outside the curb.
      const first=other.owner<s.owner || (other.owner===s.owner && other.ordinal<s.ordinal)
      const offset=other.sidewalk && first ? 2.51 : other.curb ? .31 : 0
      const edge:Profile=[offset,0]
      const p=vertex(other,1,0,edge), q=vertex(other,-1,0,edge)
      const r=vertex(other,-1,1,edge), t=vertex(other,1,1,edge)
      cuts.push(mask([p,q,t]),mask([q,r,t]))
    }
    this.paving.emit(batch,side>0 ? [a,d,c,b] : [a,b,c,d],cuts,
      a.u, lo===0 && s.ordinal>0 ? a.v : NaN, hi===1 && !s.last ? b.v : NaN)
  }

  emit(batch: RoadBatch, furniture: FurnitureSampler) {
    for (const s of this.edges) {
      const left = this.runs(s,-1), right = this.runs(s,1)
      paintRoad(batch,s,left.runs,right.runs,left.atGrade.concat(right.atGrade),this.span,furniture)
      for (const side of [-1,1]) {
        for (const [lo,hi] of (side<0 ? left : right).runs) {
          if ((hi-lo)*s.length < .08) continue
          if(s.country){
            batch.setFinish(s.width,s.lanes,2)
            // Drop a solid shoulder below the road edge. Outside of a
            // bridge its final face feathers into the sculpted roadbed.
            const verge:Profile[]=s.layer!==0 ? [[0,-.004],[.31,-.058],[.38,-1.04]] :
              [[0,-.004],[.47,-.051],[1.08,-.54],[1.08,-3.92]]
            const pieces=Math.ceil((hi-lo)*s.length/4.5)
            for(let j=0;j<pieces;j++)sweep(batch,s,side,mix(lo,hi,j/pieces),mix(lo,hi,(j+1)/pieces),verge,s.country==='coast'?0x9b8e78:0x5f5e59,this.span)
          }
          if (s.curb) {
            batch.setFinish(s.width,s.lanes,2)
            sweep(batch,s,side,lo,hi,curb,0xc2c3be,this.span)
            capCut(batch,s,side,lo,curb,curbEnd,0xb9bbb6,this.span,true)
            capCut(batch,s,side,hi,curb,curbEnd,0xb9bbb6,this.span,false)
          }
          if (s.sidewalk) this.walk(batch,s,side,lo,hi)
          if (s.rail) {
            batch.setFinish(s.width,s.lanes,3)
            const parts=s.country?Math.ceil((hi-lo)*s.length/4.8):1
            for(let j=0;j<parts;j++)
              sweep(batch,s,side,mix(lo,hi,j/parts),mix(lo,hi,(j+1)/parts),beam,
                s.country==='coast'?0x97918c:s.country==='pass'?0xe5e1cf:0xb0c0c6,this.span)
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
    this.paving.clear()
  }
}
