import type { StreetSpace } from './streetSpace'
import { bayMonument } from './bayMonument'
import type { BayBuilding } from './bayBlocks'
import { stationPlot } from '../map/tenjo'
import { hotelFootprint, stationAccess, stationLot, SWISS_WIDTH } from '../map/belvedere'
import { carriageway,gateAxis,marinHeight } from '../map/marin'
import { Grade } from '../map/grade'
import { inCableDistrict } from '../map/california'
import { tramway } from './tramway'
import { bayAxis,bayHeight,bayWidth } from '../map/bayBridge'
import { drape } from './drape'
import { settlement } from './chalets'
import { lodge } from './lodge'
import { mansard } from './mansard'
import { spanInTile } from '../map/sights'
import { expresswayAt,shutoHeight } from '../map/shuto'
import { crossingIn, manhattanIn, elevated, sampleApproaches, type Crossing } from '../map/eastRiver'
import { Basin, dropAt } from './basin'
import { stationShell } from './transit'
import type { Portal } from '../map/types'
import type { RoadBatch } from './markings'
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
  inferredRamp?: boolean
  dividedWidth?: number
  oneWay?: -1 | 0 | 1
  access?: string
  id?: string
  name?: string
  nameEn?: string
  startNode?: boolean
  endNode?: boolean
  bridge?: boolean
  tunnel?: boolean
  plaza?: boolean
  cobbles?: boolean
  cable?:boolean
  gridLink?:boolean
  outlet?:boolean
  fork?:import('../map/fork').ForkFrame
  approach?:Crossing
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
  suspended?:Set<number>
  ramp?:Map<number,(x:number,z:number)=>number>
  approach?:Crossing
  readonly positions: number[] = []
  readonly colors: number[] = []
  readonly normals: number[] = []
  readonly indices: number[] = []

  private readonly uvs?: number[]
  private readonly roadInfo?: number[]
  private readonly near: number[] = []
  private readonly footings:number[]=[]
  datum=0
  lower=0
  private readonly wallSpans: number[] = []
  private roadWidth = 0
  private laneCount = 0
  private finishKind = 0
  measuredBase=0

  constructor(textured = false, road = false) {
    if (textured) this.uvs = []
    if (road) this.roadInfo = []
  }

  finish(i:number){return this.roadInfo?.[3*i+2]}
  setFinish(width: number, lanes: number, kind: number) {
    this.roadWidth = width
    this.laneCount = lanes
    this.finishKind = kind
  }

  vertex(p: Point, y: number, tint: number, ao = 1, nx = 0, ny = 1, nz = 0, u = 0, v = 0): number {
    const index = this.positions.length / 3
    if(this.approach){
      const t=this.approach
      const lift=(x:number,z:number)=>t.gate?marinHeight(t,x,z,true):t.bay?bayHeight(t,x,z,true):t.shuto?shutoHeight(t,x,z,true):elevated(t,x,z)
      // At the landings the elevation is the product of a cubic blend
      // and a piecewise planar terrain. Cut the asphalt and paint at
      // the terrain creases before evaluating the final vertex height.
      if((t.gate||t.shuto&&t.valley||t.bayRamp)&&this.finishKind<=1){
        (this.ramp??=new Map()).set(index,lift)
      }else{
        if(t.gate||t.bay||t.shuto)(this.suspended??=new Set()).add(index)
        y+=lift(p.x,p.z)
      }
      if(ny){
        nx-=ny*(lift(p.x+.5,p.z)-lift(p.x-.5,p.z))
        nz-=ny*(lift(p.x,p.z+.5)-lift(p.x,p.z-.5))
        const length=Math.hypot(nx,ny,nz)||1
        nx/=length;ny/=length;nz/=length
      }
    }
    this.positions.push(p.x, y+this.datum, p.z)
    this.colors.push(ao * srgb[(tint >> 16) & 255], ao * srgb[(tint >> 8) & 255], ao * srgb[tint & 255])
    this.normals.push(nx, ny, nz)
    let lanes=this.laneCount
    if(this.roadInfo&&this.approach?.bay&&!this.approach.bayRamp){
      const a=this.approach
      // Use the unused top lane values in the packed six-bit field.
      // Longitudinal UVs are the survey station, shared with all lights
      // along both decks. Neither is affected by a tile cut or a rebase.
      lanes+=a.bay==='west'?18:36
      v=a.offset+p.x*a.east+p.z*a.south
    }
    this.uvs?.push(u, v)
    this.roadInfo?.push(this.roadWidth, lanes, this.finishKind)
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

  cut(a:number,b:number,t:number) {
    const index=this.positions.length/3
    const mix=(data:number[],stride:number)=>{
      for(let k=0;k<stride;k++){
        const first=data[a*stride+k]
        data.push(first+t*(data[b*stride+k]-first))
      }
    }
    mix(this.positions,3);mix(this.normals,3);mix(this.colors,3)
    if (this.uvs)mix(this.uvs,2)
    if (this.roadInfo)mix(this.roadInfo,3)
    const ramp=this.ramp?.get(a)
    if(ramp)this.ramp!.set(index,ramp)
    return index
  }

  wall(start: number, a: number, b: number, length: number, height: number, phase: number, slate:boolean,plinth=false,era=0,profile=0) {
    // The facade shader reads its abscissa from wallProfile.x. Use the
    // spare UV component to carry the storey count without a new buffer.
    if(profile && this.uvs)for(let i=0;i<4;i++)this.uvs[(start+i)*2]=-8192-profile
    if (!plinth && b-a >= 2.9 && this.positions[3*start+1]-this.datum < 17) {
      this.near.push(start)
      this.footings.push(this.datum)
    }
    // Preserve the low twelve bits for the façade seed. The next bit flags
    // eligible roof fronts without a second copy of the roof polygons.
    this.wallSpans.push(start,a,b,length,height,Math.round(phase/2.8)%4096+(slate?4096:0)+(plinth?8192:0)+era*16384)
  }

  private facadeData() {
    const data = new Uint16Array(this.positions.length/3 * 4)
    const metres = (n: number) => Math.round(Math.max(0,Math.min(65535,n*32)))
    for (let i=0; i<this.wallSpans.length; i+=6) {
      const start = this.wallSpans[i]
      for (let j=0; j<4; j++) {
        const offset = (start+j)*4
        data[offset] = metres(this.wallSpans[i+(j<2 ? 1 : 2)])
        data[offset+1] = metres(this.wallSpans[i+3])
        data[offset+2] = metres(this.wallSpans[i+4])
        data[offset+3] = this.wallSpans[i+5]
      }
    }
    return data
  }

  pack(compact: boolean): MeshData {
    // Keep coordinates, accumulated road distance and lane metadata in full
    // precision. Signed unit normals and linear AO occupy six bytes per vertex
    // instead of 24. Populate them directly, without allocating float copies.
    const normals = compact ? new Int8Array(this.normals.length) : Float32Array.from(this.normals)
    const colors = compact ? new Uint8Array(this.colors.length) : Float32Array.from(this.colors)
    if (compact) {
      for (let i=0; i<normals.length; i++) {
        normals[i] = Math.round(Math.max(-1,Math.min(1,this.normals[i]))*127)
        colors[i] = Math.round(Math.max(0,Math.min(1,this.colors[i]))*255)
      }
    }
    return {
      ...(this.near.length && { wallStarts: Uint32Array.from(this.near) }),
      ...(this.footings.some(v=>v!==0) && {footings:Float32Array.from(this.footings)}),
      ...(this.wallSpans.length && { facade: this.facadeData() }),
      positions: Float32Array.from(this.positions), normals, colors, indices: Uint32Array.from(this.indices),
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

function onFacade(a:Point,b:Point,original:Point[][]){
  const x=(a.x+b.x)*.5,z=(a.z+b.z)*.5
  for(const ring of original)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const p=ring[j],q=ring[i],dx=q.x-p.x,dz=q.z-p.z
    const t=Math.max(0,Math.min(1,((x-p.x)*dx+(z-p.z)*dz)/(dx*dx+dz*dz||1)))
    if((x-p.x-t*dx)**2+(z-p.z-t*dz)**2<.002**2)return true
  }
  return false
}

export class TileBuilder {
  private readonly batches = { buildings: new Batch(true), roads: new Batch(true, true), surfaces: new Batch() }
  private readonly lines: RoadLine[] = []
  private readonly plan: number[] = []
  private readonly furniture: FurnitureSampler
  private readonly edges: RoadEdges
  private basin?:Basin
  private cable?:ReturnType<typeof inCableDistrict>
  private surveyed?:ReturnType<typeof settlement>
  private onLine=false
  readonly grade?:Grade
  private rural?:import('../map/terrainDecode').WildId
  private gateRoad?:ReturnType<typeof gateAxis>
  private crossing?:ReturnType<typeof spanInTile>
  private bay?:ReturnType<typeof bayAxis>
  private express?:ReturnType<typeof expresswayAt>
  private eastRiver?:ReturnType<typeof manhattanIn>
  private overpass?:ReturnType<typeof crossingIn>
  private readonly station?:ReturnType<typeof stationLot>
  private readonly verandas:number[]=[]
  private waySequence = 0

  isTollCanopy(outline:Point[],height:number){
    return this.express?.gate(outline,height)??false
  }

  private readonly landmarks: ReturnType<typeof landmarkFootprints>

  constructor(readonly span: number, id?: TileId, private readonly planOnly = false, private readonly compact = false, valley=false, marine=false) {
    if(id){this.cable=inCableDistrict(id,span);this.rural=Grade.district(id,span)}
    if(id&&this.rural==='furka')this.station=stationLot(id,span)
    if (id && !planOnly)this.grade=Grade.tile(id,span,valley,marine)
    if(id)this.express=expresswayAt(id,span,valley)
    this.landmarks = id ? landmarkFootprints(id,span) : []
    this.furniture = new FurnitureSampler(span)
    this.edges = new RoadEdges(span,this.grade)
    for (const site of this.landmarks) {
      this.trace([site.ring], 70)
      if (this.planOnly) continue
      this.furniture.footprint([site.ring])
      this.edges.footprint([site.ring])
    }
  }

  streetSpace(rings:Point[][],datum=0,roof=Infinity) {
    if(this.planOnly)return
    // Eaves, thresholds and the outer edge of a rural balcony all
    // overhang the footprint, unlike the inset urban shop windows.
    return this.edges.streetSpace(rings,datum,roof,this.rural?1.16:undefined)
  }

  setBasin(id:TileId,unregistered=false) {
    if(!unregistered)this.bay=bayAxis(id,this.span)
    if(this.rural==='furka'&&this.grade)this.surveyed=settlement(this.batches.buildings,this.grade,this.span)
    this.crossing=spanInTile(id,this.span)
    if(this.planOnly||this.grade?.marin)this.gateRoad=gateAxis(id,this.span)
    this.overpass=crossingIn(id,this.span)
    this.eastRiver=manhattanIn(id,this.span)
    const drop=dropAt(id,this.span)
    if (drop && !this.grade?.marin && !this.planOnly && this.grade?.relief?.id!=='fuji') this.basin=new Basin(this.span,drop)
  }

  private trace(rings: Point[][], kind: number) {
    for (let i=0; i<rings.length; i++) {
      const ring = clipFace(rings[i], this.span)
      if (ring.length < 3 || ring.length > 32767) continue
      this.plan.push(i ? -ring.length : ring.length, kind)
      for (const p of ring) this.plan.push(Math.round(p.x * 8), Math.round(p.z * 8))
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

  reserved(rings:Point[][],height:number) {
    this.trace(rings,height)
    if (!this.planOnly && height<6) {
      this.furniture.footprint(rings)
      this.edges.footprint(rings)
    }
  }

  /** Register measured base rings once. Extra storeys, recessed wings
   * and roof sheds must not reserve ground or duplicate shop fronts. */
  measuredLot(plots:Point[][][],height:number,tint:number,phase:number){
    if(plots.some(r=>this.landmarks.some(site=>overlapsLandmark(site,r))))return
    const shade=Math.max(.75,Math.min(3.4,height*.10))
    const batch=this.batches.buildings
    batch.measuredBase=0
    const cuts=plots.map(p=>this.streetSpace(p,0,height))
    for(const cut of cuts)if(cut)batch.measuredBase=Math.max(batch.measuredBase,Math.min(height,cut.ceiling))
    for(const [i,rings] of plots.entries()){
      this.trace(rings,Math.min(32767,Math.round(height)))
      if(batch.measuredBase){
        const space=cuts[i]??{parts:[rings],through:false,ceiling:batch.measuredBase}
        for(const part of space.parts){
          this.furniture.footprint(part)
          this.edges.footprint(part)
        }
        this.groundFloor(space,rings,0,batch.measuredBase,height,tint,phase,shade)
        continue
      }
      this.furniture.footprint(rings)
      this.edges.footprint(rings)
      this.furniture.frontage(rings[0],0,height,phase)
      this.walls(rings,0,0,height,0,tint,phase,shade,false,true)
    }
    return this.batches.buildings
  }

  bayBlock(house:BayBuilding) {
    const {datum,id,height,phase,style,levels,tint,cap}=house
    const batch=this.batches.buildings
    const plot=levels[0].rings
    if(this.landmarks.some(site=>overlapsLandmark(site,plot)))return
    const g=this.grade
    batch.datum=datum
    let low=datum
    for(const p of plot[0])low=Math.min(low,g?.elevation(p.x,p.z)??datum)
    batch.lower=low-datum-.74
    const special=(style&32)!==0
    const residential=(style&4)!==0
    const profile=64+house.storeys+(residential?128:0)+((style&8)?256:0)
    const phase01=Math.round(phase/2.8)%257/256
    this.trace(plot,Math.round(height))
    if(special){
      this.furniture.footprint(plot)
      this.edges.footprint(plot)
      const light=bayMonument(id,plot[0],batch,this.span,batch.lower)
      if(light)this.beacon(light,light.y+datum-(g?.elevation(light.x,light.z)??0))
    }else{
      for(const {bottom,top,rings} of levels){
        if(!overlapsTile(rings[0],this.span,.6))continue
        const loop=cleanRing(rings[0])
        if(loop.length<3||Math.abs(signedArea(loop))<1.25)continue
        const shape=[loop,...rings.slice(1)]
        const cut=bottom<5.35?this.streetSpace(shape,datum,top):undefined
        if(bottom===0)for(const part of cut?.parts??[shape]){
          this.furniture.footprint(part)
          this.edges.footprint(part)
        }
        if(cut&&cut.ceiling>bottom){
          const lip=Math.min(top,cut.ceiling)
          this.groundFloor(cut,shape,bottom,lip,height,tint,phase,0,style&3,profile,!residential)
          if(lip>=top-.005){
            for(const part of cut.parts)this.surface(batch,part,top,cap)
            continue
          }
          this.walls(shape,lip,top,height,0,tint,phase,0,false,false,style&3,profile)
        }else{
          if(bottom===0&&!residential)this.furniture.frontage(loop,0,height,phase)
          this.walls(shape,bottom,top,height,0,tint,phase,0,false,false,style&3,profile)
        }
        this.surface(batch,shape,top,cap)
        if(top===height){
          const mast=roofDetails(batch,shape,top,phase01,this.span)
          if(mast)this.beacon(mast.p,mast.top+datum-(g?.elevation(mast.p.x,mast.p.z)??0))
        }
      }
    }
    batch.datum=batch.lower=0
  }

  beacon(p:Point,y:number){this.furniture.beacon(p,y)}

  building(input: Point[][], height: number, base = 0, tint = 0xe1e2df, facadePhase = ((tint ^ Math.round(height * 10)) & 1023) * 2.8,
    surveyedHeight?: number, slate?:Point[][][], bespoke=false, lintel?:number, foundation?:number) {
    const shadowLength = base === 0 && !this.grade ? Math.max(0.75, Math.min(3.4, height * 0.10)) : 0
    if (!(height > base) || !input.length || !overlapsTile(input[0], this.span, shadowLength)) return
    const rings = input.map(cleanRing).filter(r => r.length >= 3 && Math.abs(signedArea(r)) > 1e-6)
    if (!rings.length || this.landmarks.some(site => overlapsLandmark(site, rings))) return
    if (!surveyedHeight || base === 0) this.trace(rings, Math.min(32767, Math.max(1, Math.round(surveyedHeight ?? height))))
    if (this.planOnly) return
    if(this.rural==='fuji'&&base<2.4&&rings.length===1){
      const cut=this.edges.clearFrontage(rings[0])
      if(cut!==rings[0]){
        const rim=cleanRing(cut)
        if(rim.length<3||Math.abs(signedArea(rim))<3.8)return
        rings[0]=rim
      }
    }
    if(this.rural==='fuji'&&this.grade&&stationPlot(this.grade,rings[0]))return
    if(this.rural==='furka'&&this.grade&&(hotelFootprint(this.grade,rings[0])||this.surveyed?.(rings[0])))return
    const batch = this.batches.buildings
    const dwelling=this.rural && base===0 && height<=18 && Math.abs(signedArea(rings[0]))>2
    if (this.grade) {
      // Buildings sit on level footings. A solid plinth reaches under the
      // downhill pavement. Source rings, not clipped pieces, set the datum.
      let lo=Infinity,hi=-Infinity
      const loop=rings[0]
      for(let i=0;i<loop.length;i++){
        const a=loop[i],b=loop[(i+1)%loop.length]
        const count=Math.max(1,Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)/13))
        for(let j=0;j<count;j++) {
          const v=this.grade.elevation(a.x+(b.x-a.x)*j/count,a.z+(b.z-a.z)*j/count)
          lo=Math.min(lo,v);hi=Math.max(hi,v)
        }
      }
      batch.datum=foundation??(this.rural==='furka'?lo+Math.min(.9,(hi-lo)*.32):Math.max((lo+hi)*.5,hi-Math.min(height*.35,2.26)))
      // On steep lakefront streets the downhill entrance may be several
      // floors below the uphill one. Extend occupied bays down to that sill
      // while preserving the surveyed roof elevation and ridge.
      if(this.rural==='fuji'&&dwelling){
        const extra=Math.max(0,Math.floor((batch.datum-lo-.36)/2.67))*2.67
        height+=extra
        batch.datum-=extra
      }
      batch.lower=lo-batch.datum-.73
    }
    const cut=base<5.35&&!bespoke?this.streetSpace(rings,batch.datum,height):undefined
    if(cut?.through&&base>=2.4&&height-base<2.6&&!surveyedHeight&&!slate&&lintel===undefined){
      // An enclosed footbridge can cross a sloping road. Keep the
      // original span and thickness. Lift both slab and soffit together
      // instead of cutting two floating stubs out of a thin structure.
      const lift=Math.max(0,cut.ceiling-base)
      base+=lift
      height+=lift
      this.groundFloor({...cut,parts:[]},rings,base,base,height,tint,facadePhase,0)
    }
    if(base<6)for(const plan of cut?.parts??[rings]){
      this.furniture.footprint(plan)
      this.edges.footprint(plan)
    }
    if(dwelling) {
      for(const part of cut?.parts??[rings])lodge(batch,part,this.span,height,batch.lower,this.rural==='iroha'||this.rural==='fuji',
        Math.abs(Math.round(facadePhase/2.8)),this.rural==='fuji'?this.verandas:undefined,batch.datum)
      return
    }
    const level=lintel??height
    if(cut&&cut.ceiling>base){
      if(!cut.through&&!lintel&&!slate&&!surveyedHeight&&cut.parts.length===1){
        // An ordinary street edge can move back as a single volume.
        rings.splice(0,rings.length,...cut.parts[0])
      }else{
        const lip=Math.min(cut.ceiling,level)
        this.groundFloor(cut,rings,base,lip,surveyedHeight??height,tint,facadePhase,shadowLength)
        if(lip>=level-.005){
          if(lintel!==undefined)this.surface(batch,rings,lip,tint)
          else for(const part of cut.parts)this.surface(batch,part,lip,tint)
          return
        }
        base=lip
      }
    }
    if(!bespoke&&!cut?.through)this.furniture.frontage(rings[0], base, height, facadePhase)
    const phase = ((Math.round(facadePhase / 2.8) * 131) >>> 0) % 257 / 256
    const upper = !surveyedHeight && height >= 32 ? setback(rings,phase) : undefined
    const shoulder = upper ? height - (height-base) * (.20 + .08*phase) : height
    this.walls(rings,base,lintel ?? shoulder,surveyedHeight ?? height,surveyedHeight ? 0 : base,tint,facadePhase,shadowLength,!!slate?.length)
    if(lintel!==undefined){
      // A continuous soffit beneath the surveyed upper envelope.
      this.surface(batch,rings,lintel,tint)
      return
    }
    if (upper) {
      // The lower slab continues beneath the upper volume; its only exposed
      // part is the horizontal terrace. Both tiers respect courtyard holes.
      this.surface(batch,rings,shoulder,tint)
      this.walls(upper,shoulder,height,height,base,tint,facadePhase,0)
    }
    const roof = upper ?? rings
    this.surface(batch,roof,height,tint)
    if (slate) {
      if(slate.length)mansard(batch,rings,slate,height,this.span,Math.round(facadePhase/2.8))
      return
    }
    if (surveyedHeight && height < surveyedHeight) return
    const mast = roofDetails(batch,roof,height,phase,this.span)
    if (mast) this.furniture.beacon(mast.p,mast.top)
  }

  /** Clip a real passage below the original facade. The cut sides face
   * into the road and the down-facing ceiling is part of the tile batch. */
  private groundFloor(cut:StreetSpace,rings:Point[][],bottom:number,top:number,height:number,
    tint:number,phase:number,shade:number,era=0,profile=0,commercial=true) {
    const batch=this.batches.buildings
    for(const part of cut.parts){
      if(!cut.through&&commercial)this.furniture.frontage(part[0],bottom,height,phase)
      this.walls(part,bottom,top,height,0,tint,phase,shade,false,false,era,profile,cut.through?rings:undefined)
    }
    if(top>=height-.01)return
    // The ground is open to traffic, but the floor above still occupies
    // this footprint. No poles, tree crowns or planter boxes under a shop.
    if(cut.through)this.furniture.footprint(rings)
    const {points,indices}=triangulate(rings)
    for(let i=0;i<indices.length;i+=3){
      const face=clipFace([points[indices[i]],points[indices[i+1]],points[indices[i+2]]],this.span)
      if(face.length<3)continue
      const v=batch.positions.length/3
      for(const p of face)batch.vertex(p,top,0x7b807e,1,0,-1,0,p.x,-49)
      for(let k=1;k+1<face.length;k++)batch.indices.push(v,v+k,v+k+1)
    }
  }

  private walls(rings: Point[][], bottom: number, top: number, height: number, base: number,
    tint: number, facadePhase: number, shadowLength: number, slate=false,shadowOnly=false,era=0,profile=0,original?:Point[][]) {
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
        if(shadowOnly)continue
        const edge = clipLine(first, last, this.span)
        if (!edge) continue
        const [a, b] = edge
        // Measure from the original wall, not from the first visible vertex.
        const uA = edgeStart + Math.hypot(a.x - first.x, a.z - first.z)
        const uB = edgeStart + Math.hypot(b.x - first.x, b.z - first.z)
        if(original&&!onFacade(a,b,original)){
          // Hard-wearing cladding in the reveal. Avoid placing a second
          // shop window or advertising board on a service tunnel wall.
          const start=batch.positions.length/3
          const low=bottom===0?batch.lower:bottom
          for(const [p,h,u] of [[a,low,uA],[a,top,uA],[b,top,uB],[b,low,uB]] as const)
            batch.vertex(p,h,0x858378,1,nx,0,nz,u,-50)
          batch.indices.push(start,start+1,start+2,start,start+2,start+3)
          continue
        }
        const start = batch.vertex(a, bottom, tint, ao(bottom), nx, 0, nz, uA, bottom)
        batch.vertex(a, top, tint, ao(top), nx, 0, nz, uA, top)
        batch.vertex(b, top, tint, ao(top), nx, 0, nz, uB, top)
        batch.vertex(b, bottom, tint, ao(bottom), nx, 0, nz, uB, bottom)
        if (bottom===0 && batch.lower<-.735) {
          const f=batch.vertex(a,batch.lower,tint,.62,nx,0,nz,uA,batch.lower)
          batch.vertex(a,0,tint,.63,nx,0,nz,uA,0)
          batch.vertex(b,0,tint,.63,nx,0,nz,uB,0)
          batch.vertex(b,batch.lower,tint,.62,nx,0,nz,uB,batch.lower)
          batch.wall(f,uA-edgeStart,uB-edgeStart,len,height,facadePhase,false,true,era,profile)
          batch.indices.push(f,f+1,f+2,f,f+2,f+3)
        }
        batch.wall(start,uA-edgeStart,uB-edgeStart,len,height,facadePhase,slate&&ringIndex===0,false,era,profile)
        batch.indices.push(start, start + 1, start + 2, start, start + 2, start + 3)
      }
    })
  }

  area(kind: 'park' | 'water', input: Point[][], tint?: number, openWater=true) {
    if (!input.length || !overlapsTile(input[0], this.span)) return
    const rings = input.map(cleanRing).filter(r => r.length >= 3)
    if (!rings.length) return
    this.trace(rings, kind === 'water' ? -1 : -2)
    if (this.planOnly) return
    if (this.grade?.marin) {
      if (kind==='water') this.furniture.footprint(rings)
      return
    }
    if (this.grade?.relief && (kind==='park'||this.rural!=='iroha')) return
    if (kind === 'water') {
      if (openWater) this.basin?.add(rings,this.batches.surfaces)
      this.furniture.footprint(rings)
    }
    else {
      this.furniture.park(rings, signedArea(rings[0]) > 0)
      if (this.basin) return this.basin.green(rings)
    }
    const batch=this.batches.surfaces
    const water=kind==='water'&&openWater&&this.grade&&!this.grade.relief&&!this.grade.valley
    const start=batch.positions.length/3
    this.surface(batch, rings,
      kind === 'park' ? 0.025 : openWater && this.basin ? -this.basin.drop : 0.04, tint ?? (kind === 'park' ? 0x9fb59b : 0x93b7bd))
    // Open water in the San Francisco street grid is level. Never drape
    // it up an embankment or delete its water shader's elevation tag.
    if(water) {
      const keep=batch.suspended??=new Set<number>()
      for(let j=start;j<batch.positions.length/3;j++)keep.add(j)
    }
  }

  portal(portal: Portal, rings: Point[][]) {
    this.trace(rings,4)
    if (this.planOnly) return
    this.edges.footprint(rings)
    this.furniture.footprint(rings)
    this.batches.buildings.datum=this.grade?.elevation(portal.x,portal.z)??0
    stationShell(this.batches.buildings,portal,this.span)
  }

  plaza(area: {add:(batch:RoadBatch,furniture:FurnitureSampler)=>void}) {
    if (!this.planOnly) area.add(this.batches.roads, this.furniture)
  }

  /** A neighbouring carriageway may overhang this tile. Keep poles,
   * planting and signs clear without adding any collidable lines. */
  reserveRoad(a:Point,b:Point,radius:number) {
    if(!this.planOnly)this.furniture.roadway(a,b,radius)
  }

  road(input: Point[], options: RoadOptions) {
    if(options.dividedWidth&&!options.plaza)options={...options,width:options.dividedWidth}
    // OMT omits surveyed widths on these spans. In particular the default
    // 13 m motorway overlaps the opposite carriageway on the Golden Gate.
    // Correct *both* the corridor and the mesh before clipping into tiles.
    let crossing:ReturnType<NonNullable<typeof this.crossing>>|'manhattan'|'bay'
    if (this.crossing && options.bridge) {
      for (let i=1;i<input.length;i++) {
        const a=input[i-1],b=input[i]
        crossing=this.crossing((a.x+b.x)/2,(a.z+b.z)/2)
        if (crossing) break
      }
      if (crossing==='gate') options={...options,width:8.88,lanes:3}
      if (crossing==='fuji') options={...options,lanes:2}
      if (crossing==='brooklyn') options={...options,width:12.94,lanes:3}
    }
    if(this.express&&options.class==='motorway'&&options.bridge){
      const axis=this.express.match(input,options.layer??0)
      if(axis){
        const main=axis.shuto==='main'
        options={...options,approach:axis,width:main?7.52:3.82,lanes:main?2:1}
        input=sampleApproaches(input,axis)
      }
    }
    if(this.express&&options.class==='motorway'&&!options.bridge&&options.oneWay&&
       !options.lanes&&options.width===13&&/^渋谷(?:出口|入口)/u.test(options.name??'')){
      options={...options,width:3.82,lanes:1}
    }
    if(this.express&&options.class==='trunk'&&options.oneWay&&!options.lanes&&options.width===14&&
        this.express.below(input)){
      // Route 246 runs below Route 3. Each of the parallel local and
      // through streets was assigned the full undivided trunk width.
      options={...options,width:7.2,lanes:2}
    }
    if(this.gateRoad&&options.class==='motorway'&&options.layer===1){
      const approach=this.gateRoad(input)
      if(approach){
        crossing='gate'
        input=sampleApproaches(input,approach).map(p=>carriageway(approach,p))
        options={...options,approach:this.planOnly?undefined:approach,width:8.88,lanes:3,name:options.name||'US 101'}
      }
    }
    if(this.bay&&options.class==='motorway'){
      const match=this.bay.match(input,options.oneWay??0,options.layer??0)
      if(match){
        input=match.points
        options={...options,width:bayWidth,lanes:5,approach:match.axis,name:options.name||'Bay Bridge'}
        crossing='bay'
      }else{
        const link=this.bay.island(input,options.oneWay??0,options.layer??0)
        const ramp=link?.axis??this.bay.ramp(input,options.oneWay??0,options.layer??0)
        if(ramp){
          input=sampleApproaches(link?.points??input,ramp)
          options={...options,approach:ramp}
          if(link&&!options.lanes&&options.width===13)options={...options,lanes:1,width:4.36}
        }
      }
    }
    // Keep surveyed mainlines, lane counts and local ramp profiles above.
    // A default one-way link gets one lane plus two narrow shoulders.
    if(options.inferredRamp&&!options.lanes&&options.width===13)options={...options,lanes:1,width:4.36}
    if(this.overpass&&options.bridge&&(options.class==='trunk'||options.name==='Brooklyn Bridge')&&
        (options.layer??0)>0&&this.overpass.follows(input)){
      const approach=this.overpass.axis
      options={...options,approach,width:12.94,lanes:3}
      input=sampleApproaches(input,approach)
    }
    if(this.eastRiver&&options.bridge&&options.class==='primary'&&(!options.name||options.name==='Manhattan Bridge')){
      const approach=this.eastRiver(input,options.layer??0)
      if(approach){
        const lower=approach.deck==='lower'
        options={...options,approach,width:lower?10.56:8.02,lanes:lower?3:2}
        input=sampleApproaches(input,approach)
        crossing='manhattan'
      }
    }
    if(this.cable && options.class==='tertiary' && !options.layer && !options.tunnel && !options.bridge &&
        input.length>1 && this.cable.serves(input[0],input[input.length-1])){
      options={...options,width:13.8,lanes:4,cable:true}
      this.onLine=true
    }
    // Mountain roads have a paved edge and embankment, with no urban
    // footpath. The downhill section of Route 120 has only one-way traffic.
    const town=!this.rural||this.rural==='fuji'
    const alpine=this.rural==='furka'&&options.class==='primary'
    if(alpine)options={...options,width:SWISS_WIDTH,lanes:2,name:options.name||'Furkastrasse'}
    const desert=this.rural==='monument'&&options.class==='primary'
    if(desert)options={...options,width:9.9,lanes:2,name:options.name||'US 163'}
    const coast=this.rural==='bixby' && options.class==='primary'
    const pass=this.rural==='iroha' && options.class==='trunk'
    if(coast)options={...options,width:options.bridge?9.28:9.15,lanes:2,name:options.name||'Cabrillo Highway'}
    if(pass)options={...options,width:options.oneWay?5.96:8.76,lanes:options.oneWay?1:2,
      name:options.name||'国道120号',nameEn:options.nameEn||'Route 120'}
    // The two access aisles share an asphalt apron with the visitor
    // car park. The usual dirt shoulder would cut two raised kerbs across it.
    const lot=this.rural==='furka'&&options.class==='service'&&this.grade&&input.some(p=>{
      const g=this.grade!,k=12/g.step
      const x=(p.x-(g.lowX+g.highX)*.5)*k,z=(p.z-(g.lowZ+g.highZ)*.5)*k
      return x> -96&&x< -19&&z> -122&&z< -59
    })
    if(this.station&&options.class==='service'&&!lot)input=stationAccess(this.station,input)
    if(lot)options={...options,plaza:true,name:options.name||'Rhonegletscher'}
    const half = options.width * 0.5
    const rank = roadRank[options.class]
    if (!(half > 0) || !overlapsTile(input, this.span, Math.max((half + 2.6) * 2.5, half + (rank >= 2 ? 20 : 4)))) return
    const points = input.filter((p, i) => i === 0 || !samePoint(p, input[i - 1]))
    if (points.length < 2) return
    if (this.planOnly) return this.recordLine(points, options)
    const y = roadSurfaceY(options.class, options.layer ?? 0)
    const tint = options.plaza ? 0x626d74 : rank === 0 ? 0x8b9194 : rank === 1 ? 0x797f85 : 0x626d74
    const urban=town&&!crossing&&!options.cobbles&&!options.plaza&&!options.approach&&
      !options.tunnel&&!options.bridge&&options.class!=='motorway'
    // A generated motorway continues as a regular street at its landing.
    // Let the same kerb cuts mask the asphalt shoulders there. Keep its
    // exact ramp endpoint, road class, guide rails and collision profile.
    const landing=town&&options.gridLink&&options.class==='motorway'&&
      !options.layer&&!options.bridge&&!options.tunnel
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
      batch.approach=options.approach
      // Use triangles before clipping. Very sharp bends can produce a concave quad.
      const seg = segments[i]
      this.edges.add({
        approach:options.approach, a: points[i], b: points[i+1], miterA: miters[i], miterB: miters[i+1],
        width: options.width, lanes, cable:options.cable, deck: y, layer: options.layer ?? 0, owner, ordinal: i, last: i === segments.length-1,
        motorway:options.class==='motorway'?options.oneWay:undefined,
        urban:urban?(rank<=1?0x687278:tint):undefined,landing,
        head:i===0&&options.startNode!==false,tail:i===segments.length-1&&options.endNode!==false,
        country:lot||town?undefined:alpine?'alpine':desert?'desert':coast?'coast':pass?'pass':this.rural?'road':undefined,
        winding: !!pass && !!options.oneWay && Math.max(Math.hypot(miters[i].x,miters[i].z), Math.hypot(miters[i+1].x,miters[i+1].z))>1.013,
        distance: length, length: seg.len, span:crossing, curb: town && !crossing && !options.approach?.shuto && !options.approach?.bayRamp && !options.plaza && rank >= 1, paint: !options.plaza && rank >= 2,
        sidewalk: town && !options.plaza && rank >= 1 && options.class !== 'motorway' && !options.bridge && !options.tunnel, rail: !alpine && !crossing && !options.tunnel && !(coast&&options.bridge) && (pass || coast || !!options.bridge || options.class === 'motorway'),
      })
      if(!urban&&!landing){
        batch.setFinish(options.width, lanes, options.cobbles ? -2 : options.plaza ? -1 : 0)
        const lane=(al:Point,ar:Point,bl:Point,br:Point,l:number,r:number)=>{
          batch.roadTriangle(al,ar,bl,l,r,length,length+seg.len,y,tint,this.span)
          batch.roadTriangle(br,bl,ar,r,l,length+seg.len,length,y,tint,this.span)
        }
        if(options.approach?.bayRamp&&'island' in options.approach.bayRamp){
          // Share actual vertices with the wheel contact axis. On a
          // banked bend a diagonal across the entire width cuts the crown.
          lane(a[0],points[i],b[0],points[i+1],options.width,half)
          lane(points[i],a[1],points[i+1],b[1],half,0)
        }else lane(a[0],a[1],b[0],b[1],options.width,0)
      }
      // A layer tag alone moves the rendered deck by centimetres. Such
      // tunnels still need a clear lane: they emit no lamps of their own,
      // but can receive lamp poles and trees from neighbouring features.
      // Only a physically buried bore can carry street furniture above.
      if(!options.tunnel||!options.approach||
          Math.max(elevated(options.approach,points[i].x,points[i].z),
                   elevated(options.approach,points[i+1].x,points[i+1].z))> -3.4)
        this.furniture.roadway(points[i],points[i+1],half)
      if (!options.tunnel && !crossing && !options.approach && town && rank >= 2)
        this.furniture.street(points[i], seg.nx, seg.nz, seg.len, length, half,
          y, seed, !options.bridge && !(options.layer ?? 0),
          !options.bridge && !(options.layer ?? 0) && options.class !== 'motorway' && options.class !== 'trunk', !!options.plaza)
      length += seg.len
    }
    this.batches.roads.approach=undefined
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
        ...(opts.cable && {cable:true}),
        ...(opts.gridLink && {gridLink:true}),
        ...(opts.outlet && {outlet:true}),
        ...(opts.fork && {fork:opts.fork}),
        ...(opts.approach && {crossing:opts.approach}),
        ...(opts.name && { name: opts.name, nameEn: opts.nameEn }),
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
    if (this.planOnly) return { id, source, meshes: {}, plan: Int16Array.from(this.plan), centerlines: this.lines }
    const basin=this.basin?.active ? this.basin.drop : undefined
    this.basin?.land(this.batches.surfaces)
    this.edges.emit(this.batches.roads,this.furniture)
    if(this.cable && this.onLine && source!=='mock')tramway(this.batches.roads,this.cable,this.span)
    if(this.grade) {
      drape(this.batches.roads,this.grade)
      drape(this.batches.surfaces,this.grade)
    }
    const meshes: Partial<Record<GroupName, MeshData>> = {}
    for (const key of batchNames) if (this.batches[key].indices.length) meshes[key] = this.batches[key].pack(this.compact)
    const furniture=this.furniture.finish()
    if(this.verandas.length)furniture.verandas=Float32Array.from(this.verandas)
    return { id, source, meshes, basin, plan: Int16Array.from(this.plan), centerlines: this.lines, furniture }
  }
}
