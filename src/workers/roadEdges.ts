import { joinStreets, fillCorners, streetDeck, type StreetBatch } from './junctionPaving'
import { suspension } from '../map/shuto'
import { elevated, separated } from '../map/eastRiver'
import { streetSpace } from './streetSpace'
import { reserveFrontage } from './easement'
import { toInn } from '../map/belvedere'
import type { Grade } from '../map/grade'
import earcut from 'earcut'
import type { FurnitureSampler } from './furniture'
import { PavingClearance, mask, type PavingMask } from './paving'
import type { Point } from './clipping'
import { facet as face, type FacetVertex as Vertex } from './facets'
import { clearRuns, paintRoad, type RoadBatch, type Interval, type Section } from './markings'

type Profile = readonly [offset: number, height: number]

const CELL = 48
// Offsets are measured outwards from the paved shoulder, heights above its deck.
const curb: Profile[] = [[0, .002], [.035, .15], [.31, .15], [.31, -.69]]
const beam: Profile[] = [[.50, .46], [.40, .50], [.46, .61], [.39, .72], [.48, .76], [.51, .47]]

const passCurb:Profile[]=[[.135,-.023],[.156,.112],[.78,.112],[.814,-.97]]
const passUpper:Profile[]=[[.419,.74],[.418,.802],[.45,.825],[.532,.825],[.548,.76],[.532,.739],[.419,.74]]
const passLower:Profile[]=[[.466,.354],[.466,.433],[.53,.434],[.53,.355],[.466,.354]]
const parapetEnds=[0,5,1,1,5,4,1,4,2,2,4,3]
const postEnds=[0,4,1,1,4,3,1,3,2]
const highway:Profile[]=[
  [.48,.451],[.386,.477],[.387,.506],[.458,.596],[.458,.617],[.385,.703],[.385,.737],[.481,.762],[.517,.745],[.529,.474],[.48,.451],
]
const highwayEnd=earcut(highway.slice(0,-1).flat())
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

// Route 3 is a full-width box girder. The original rail profile alone
// would leave a translucent ribbon when the player drives underneath.
const waist:Profile[]=[[0,-.012],[.34,-.012],[.34,-.33],[.29,-.38]]
const stripe:Profile[]=[[.29,-.38],[.29,-.48]]
const girder:Profile[]=[[.29,-.48],[.29,-.86],[.36,-.92],[.36,-1.07],[.08,-1.07],[.08,-.82],[-.17,-.82]]
const lip:Profile[]=[[0,.006],[.062,.192],[.113,.27],[.132,.93],[.176,1.042],[.327,1.042],[.337,.957],[.337,-.032]]
const silver:Profile[]=[[.337,.831],[.352,.816],[.352,.754],[.337,.752]]
const foot:Profile[]=[[-.54,-.82],[-.54,-1.19],[-.48,-1.19],[-.48,-1.32],[-.93,-1.32],[-.93,-1.19],[-.84,-1.19],[-.84,-.82]]

function boxGirder(batch:RoadBatch,s:Section,span:number){
  const axis=s.approach!
  const lift=(p:Point)=>axis.shuto?suspension(axis.shuto,axis.offset+axis.east*p.x):
    elevated(axis,p.x,p.z)
  const low=lift(s.a),high=lift(s.b)
  if(Math.max(low,high)<.048)return
  const underside:Profile[]=[[-.17,-.82],[-s.width*.5,-.82]]
  batch.setFinish(s.width,s.lanes,3)
  for(const side of [-1,1]){
    sweep(batch,s,side,0,1,waist,0xabafa8,span)
    sweep(batch,s,side,0,1,stripe,0xe9e6cf,span)
    sweep(batch,s,side,0,1,girder,axis.bay?0x789099:0x578581,span)
    sweep(batch,s,side,0,1,underside,0x59696e,span)
    sweep(batch,s,side,0,1,foot,0x486c6e,span)
  }
}

// Lamps and delineators face into oncoming headlight beams. Form them
// in the same cross-section as the parapet so they follow the hill, fit
// the miter and disappear with the road at a merge or tile boundary.
function expressTrim(batch:RoadBatch,s:Section,side:number,lo:number,hi:number,span:number){
  const axis=s.approach!
  const u=axis.offset+axis.east*s.a.x,v=axis.offset+axis.east*s.b.x
  const mid=(u+v)*.5
  const outward=side<0,west=u>v
  const start=lo*s.length+s.distance,end=hi*s.length+s.distance
  const screen=outward&&axis.shuto==='main'&&(
    west&&mid>113&&mid<201||!west&&mid> -168&&mid< -58||mid> -589&&mid< -489)
  if(screen){
    // Splash panels with upright steel stanchions and a slotted upper rail.
    sweep(batch,s,side,lo,hi,[[.21,1.011],[.21,1.59],[.29,1.59]],0x889997,span)
    for(const h of [1.108,1.55,1.97,2.47])
      sweep(batch,s,side,lo,hi,[[.189,h],[.189,h+.059],[.245,h+.059]],0x596865,span)
    for(let q=Math.ceil(start/2.91)*2.91;q<end;q+=2.91){
      const t=(q-s.distance)/s.length,w=.056/s.length
      const A=Math.max(lo,t-w),B=Math.min(hi,t+w)
      sweep(batch,s,side,A,B,[[.149,1.01],[.149,2.59],[.251,2.59]],0x45575e,span)
      for(const e of [A,B]){
        const cap=[[.149,1.01],[.149,2.59],[.256,2.59],[.256,1.01]].map(([a,b])=>vertex(s,side,e,[a,b]))
        face(batch,cap,0x46525a,span)
      }
    }
  }
  for(let q=Math.ceil((start-2)/8)*8+2;q<end;q+=8){
    const t=(q-s.distance)/s.length,w=.158/s.length
    const A=Math.max(lo,t-w),B=Math.min(hi,t+w)
    sweep(batch,s,side,A,B,[[.084,.618],[.084,.89],[.144,.89]],0x323739,span)
    batch.setFinish(s.width,s.lanes,4)
    sweep(batch,s,side,A*.78+B*.22,B*.78+A*.22,[[.078,.674],[.078,.852]],outward?0xffb745:0xfff1c8,span)
    batch.setFinish(s.width,s.lanes,3)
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

/** Actual pressed fastener and a small two-sided retroreflector. These
 * are cut at the same tile seam as the folded steel instead of floating
 * on a separate, ungraded line. All faces stay in the one road buffer. */
function fittings(batch: RoadBatch,s: Section,side:number,t:number,span:number,marker:boolean){
  const v=(d:number,r:number,y:number)=>vertex(s,side,t+d/s.length,[r,y])
  const hex=(r:number,lateral:number)=>Array.from({length:6},(_,i)=>{
    const a=-side*i*Math.PI/3
    return v(Math.cos(a)*r,lateral,.607+Math.sin(a)*r)
  })
  const washer=hex(.038,.434),nut=hex(.027,.398)
  for(let m=0;m<6;m++){
    const j=(m+1)%6
    face(batch,[washer[m],washer[j],nut[j],nut[m]],0x746f68,span)
  }
  face(batch,nut,0xc1bcb2,span)
  if(!marker)return
  const japanese=s.country==='pass'
  const post:Profile[]=[[.471,.748],[.471,.895],[.529,.895],[.529,.748]]
  sweep(batch,s,side,t-.025/s.length,t+.025/s.length,post,0x827f77,span)
  const sides=japanese?8:4
  const enamel=(sign:number,r:number,delta:number)=>Array.from({length:sides},(_,i)=>{
    const a=-(i+.5)*Math.PI*2*sign*side/sides
    return v(sign*delta,.489+r*Math.cos(a),.918+Math.sin(a)*r*(japanese?1:1.42))
  })
  const radius=japanese?.082:.091
  const start=enamel(1,radius,.029),end=enamel(-1,radius,.029).reverse()
  for(let m=0;m<sides;m++){
    const j=(m+1)%sides
    face(batch,[start[m],end[m],end[j],start[j]],0x696960,span)
  }
  for(const direction of [-1,1]){
    face(batch,enamel(direction,radius,.03),0x3c4043,span)
    batch.setFinish(s.width,s.lanes,4)
    const white=(side*direction>0)===japanese
    face(batch,enamel(direction,radius*.792,.0335),white?0xffffe7:0xff990e,span)
    batch.setFinish(s.width,s.lanes,3)
  }
}

function support(batch: RoadBatch, s: Section, side: number, t: number, span: number) {
  const left = t - .065/s.length, right = t + .065/s.length
  const bottom=s.country?-.34:.01
  const section: Profile[] = [[.47,bottom],[.47,.664],[.587,.664],[.587,bottom]]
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

function openRuns(covered:Interval[]){
  const runs:Interval[]=[]
  let start=0
  for(const [lo,hi] of covered){
    if(lo>start)runs.push([start,lo])
    start=Math.max(start,hi)
  }
  if(start<1)runs.push([start,1])
  return runs
}

/** For every raised edge, subtract the deck footprints that cross it. Deferring
 * just the trim lets line features arrive in any order. A tile-local grid keeps
 * the number of shoulder/deck intersection tests proportional to nearby roads. */
export class RoadEdges {
  private readonly grid = new Map<number, Section[]>()
  private readonly edges: Section[] = []
  private readonly stride: number
  private readonly paving: PavingClearance
  constructor(private readonly span: number,private readonly grade?:Grade) {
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
    if (s.urban!==undefined || s.curb || s.rail || s.paint || s.country) this.edges.push(s)
  }

  private around(ring:Point[]) {
    const low={x:Infinity,z:Infinity},high={x:-Infinity,z:-Infinity}
    for(const {x,z} of ring) {
      low.x=Math.min(x,low.x);low.z=Math.min(z,low.z)
      high.x=Math.max(x,high.x);high.z=Math.max(z,high.z)
    }
    const candidates=new Set<Section>()
    this.cells(low,high,0,key=>{
      const roads=this.grid.get(key)
      if(roads)for(const s of roads)candidates.add(s)
    })
    return candidates
  }

  clearFrontage(ring:Point[]) {
    return reserveFrontage(ring,this.around(ring))
  }

  streetSpace(rings:Point[][],datum=0,roof=Infinity,margin?:number){
    return streetSpace(rings,this.around(rings[0]),this.grade,datum,roof,margin)
  }

  private runs(s: Section, side: number) {
    const a = vertex(s,side,0,[.30,0]), b = vertex(s,side,1,[.30,0])
    const candidates = new Set<Section>()
    this.cells(a,b,.75,key => {
      for (const other of this.grid.get(key) ?? []) {
        // The layer separation of the map decks is centimetres. Also mask
        // lower trim under a higher deck to keep steel from poking through it.
        // One Aoyama ramp changes its numeric layer just before the
        // merge. Use the physical profiles across this shared taper.
        if (s.owner !== other.owner && (s.layer<=other.layer ||
            s.approach?.shuto&&other.approach?.shuto||
            s.approach?.bayRamp&&s.approach.bay===other.approach?.bay)) candidates.add(other)
      }
    })
    const atGrade: Interval[] = []
    const guides: Interval[] = []
    const covered: Interval[] = []
    let mergers:Set<Interval>|undefined
    for (const other of candidates) {
      // At the narrowest point of the median the two profiles touch.
      // Preserve the westbound barrier and trim only its duplicate.
      if(side>0&&s.approach?.shuto==='main'&&other.approach?.shuto==='main'&&
          s.a.x>s.b.x&&other.a.x<other.b.x) {
        const ux=(other.b.x-other.a.x)/other.length,uz=(other.b.z-other.a.z)/other.length
        const across=(p:Point)=>Math.abs((p.z-other.a.z)*ux-(p.x-other.a.x)*uz)
        if(Math.min(across(s.a),across(s.b))>=(s.width+other.width)*.5)continue
      }
      if(separated(s.approach,other.approach,(a.x+b.x)*.5,(a.z+b.z)*.5))continue
      const hit = deckOverlap(a,b,other)
      if (hit) {
        covered.push(hit)
        // A shallow one-lane merge removes the shoulder and steel beam
        // but leaves the THROUGH lane dashes on their original cadence.
        // A crossing, an opposing ramp or a higher deck still masks them.
        if(s.motorway&&other.motorway&&s.lanes>=2&&other.lanes===1&&s.layer===other.layer&&
           !s.approach&&!s.span){
          const along=(s.b.x-s.a.x)*(other.b.x-other.a.x)+(s.b.z-s.a.z)*(other.b.z-other.a.z)
          if(along*s.motorway*other.motorway>.96*s.length*other.length){
            mergers??=new Set()
            mergers.add(hit)
          }
        }
        const sine = ((other.b.x-other.a.x)*(s.b.z-s.a.z)-(other.b.z-other.a.z)*(s.b.x-s.a.x)) / (s.length*other.length)
        if (s.layer === other.layer && other.sidewalk && Math.abs(sine) > .29) {
          atGrade.push(hit)
          // One through direction per crossing, so dots never form a
          // grid. Resolve equal classes geometrically, independent of
          // feature order in adjacent vector tiles.
          if(s.urban!==undefined&&other.urban!==undefined&&s.paint&&s.lanes>=2&&!s.cable&&
              (s.deck>other.deck||s.deck===other.deck&&s.width>other.width+.1||
              s.deck===other.deck&&Math.abs(s.width-other.width)<=.1&&
                Math.abs((s.b.x-s.a.x)/s.length)>Math.abs((other.b.x-other.a.x)/other.length)+.01))
            guides.push(hit)
        }
      }
    }
    covered.sort((a,b) => a[0] - b[0])
    const through=mergers&&openRuns(covered.filter(hit=>!mergers.has(hit)))
    return { runs:openRuns(covered), through, atGrade, guides }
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

  /** A guide post on an open bank, paired rails over a drop. Select the
   * side from sampled heights rather than relying on OSM digitisation order.
   * Use the junction cuts of the road itself, including at a tile seam. */
  private passEdge(batch:RoadBatch,s:Section,side:number,lo:number,hi:number){
    if(!this.grade||s.country!=='alpine')return
    const g=this.grade,t=(lo+hi)*.5
    const a=vertex(s,side,t,[0,0]),b=vertex(s,side,t,[8,0])
    const d=12/g.step
    const local=toInn((a.x-(g.lowX+g.highX)*.5)*d,(a.z-(g.lowZ+g.highZ)*.5)*d)
    if(local.x> -116&&local.x<93&&local.z> -22&&local.z<18)return
    const drop=g.elevation(a.x,a.z)-g.ground(b.x,b.z)
    const barrier=s.layer>0 || drop>1.576
    const gap=barrier?5.378:17.7
    const outline:Profile[]=barrier?[[.31,-.6],[.311,.671],[.362,.744],[.602,.744],[.646,.67],[.646,-.6]]:
      [[.423,-.49],[.423,.848],[.51,.868],[.579,.847],[.579,-.49]]
    const ends=barrier?parapetEnds:postEnds
    const span=this.span,J=(hi-lo)*s.length
    const start=lo*s.length+s.distance
    const width=barrier?.166:.061
    batch.setFinish(s.width,s.lanes,2)
    if(barrier){
      // Flat coping and two round-edged safety bars in galvanised steel.
      const n=Math.ceil(J/5.5)
      for(let j=0;j<n;j++){
        const A=mix(lo,hi,j/n),B=mix(lo,hi,(j+1)/n)
        sweep(batch,s,side,A,B,passCurb,0x969188,span)
        batch.setFinish(s.width,s.lanes,3)
        sweep(batch,s,side,A,B,passUpper,0x8c8e8a,span)
        sweep(batch,s,side,A,B,passLower,0x757a78,span)
        batch.setFinish(s.width,s.lanes,2)
      }
    }
    for(let k=gap*(Math.floor((start+.27)/gap)+1);k<start+J-.23;k+=gap){
      const u=lo+(k-start)/s.length
      const a=u-width/s.length,b=u+width/s.length
      batch.setFinish(s.width,s.lanes,2)
      sweep(batch,s,side,a,b,outline,barrier?0xb3ada0:0xe2e0d4,span)
      capCut(batch,s,side,a,outline,ends,0x9f998e,span,true)
      capCut(batch,s,side,b,outline,ends,0xb5ac9c,span,false)
      const y=barrier?.604:.694
      for(const sign of [-1,1]){
        const marker=(l:number,r:number,h:number,offset:number,c:number)=>{
          const v=(x:number,q:number)=>vertex(s,side,u+sign*(width+offset)/s.length,[x,y+q])
          const quad=[v(l,-h),v(l,h),v(r,h),v(r,-h)]
          if(side*sign<0)quad.reverse()
          face(batch,quad,c,span)
        }
        batch.setFinish(s.width,s.lanes,3)
        marker(barrier?.344:.415,barrier?.605:.584,.102,.006,0x252526)
        batch.setFinish(s.width,s.lanes,4)
        marker(.453,.547,.066,.013,side*sign<0?0xfffdea:0xff9b2d)
      }
    }
  }

  emit(batch: StreetBatch, furniture: FurnitureSampler) {
    const corners=joinStreets(this.edges,p=>this.around([p]))
    fillCorners(batch,corners,this.span)
    for (const s of this.edges) {
      batch.approach=s.approach
      if(s.approach?.shuto||s.approach?.bayRamp)boxGirder(batch,s,this.span)
      const left = this.runs(s,-1), right = this.runs(s,1)
      if(s.urban!==undefined||s.landing)streetDeck(batch,s,left.runs,right.runs,this.span)
      paintRoad(batch,s,left.runs,right.runs,left.atGrade.concat(right.atGrade),this.span,furniture,
        left.guides.concat(right.guides),left.through||right.through?
          clearRuns(left.through??left.runs,right.through??right.runs):undefined)
      for (const side of [-1,1]) {
        for (const [lo,hi] of (side<0 ? left : right).runs) {
          if ((hi-lo)*s.length < .08) continue
          if(s.country){
            this.passEdge(batch,s,side,lo,hi)
            batch.setFinish(s.width,s.lanes,2)
            // Drop a solid shoulder below the road edge. Outside of a
            // bridge its final face feathers into the sculpted roadbed.
            const verge:Profile[]=s.layer!==0 ? [[0,-.004],[.31,-.058],[.38,-1.04]] :
              s.country==='desert'?[[0,-.004],[.371,-.018],[.715,-.136],[1.624,-.461],[1.745,-1.17]]:
              [[0,-.004],[.47,-.051],[1.08,-.54],[1.08,-3.92]]
            const pieces=Math.ceil((hi-lo)*s.length/4.5)
            for(let j=0;j<pieces;j++)sweep(batch,s,side,mix(lo,hi,j/pieces),mix(lo,hi,(j+1)/pieces),verge,s.country==='desert'?0xb78565:s.country==='coast'?0x9b8e78:0x5f5e59,this.span)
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
            if(s.approach?.shuto){
              sweep(batch,s,side,lo,hi,lip,0xb8bab4,this.span)
              sweep(batch,s,side,lo,hi,silver,0xf5e1b1,this.span)
              expressTrim(batch,s,side,lo,hi,this.span)
              continue
            }
            const roadside=s.country==='coast'||s.country==='pass'
            const profile=roadside?highway:beam,cap=roadside?highwayEnd:beamEnd
            const parts=s.country?Math.ceil((hi-lo)*s.length/4.8):1
            for(let j=0;j<parts;j++)
              sweep(batch,s,side,mix(lo,hi,j/parts),mix(lo,hi,(j+1)/parts),profile,
                s.country==='coast'?0x898786:s.country==='pass'?0xd5d2c8:0xb0c0c6,this.span)
            capCut(batch,s,side,lo,profile,cap,0x98a6ad,this.span,true)
            capCut(batch,s,side,hi,profile,cap,0x98a6ad,this.span,false)
            const from = s.distance+lo*s.length+.07, to = s.distance+hi*s.length-.07
            const interval=roadside?4:8
            for (let d = Math.ceil((from-2)/interval)*interval+2; d < to; d += interval) {
              const at=(d-s.distance)/s.length
              support(batch,s,side,at,this.span)
              if(roadside&&d%8===2)fittings(batch,s,side,at,this.span,d%16===2)
            }
          }
        }
      }
    }
    batch.approach=undefined
    this.edges.length = 0
    this.grid.clear()
    this.paving.clear()
  }
}
