import { marinHeight } from './marin'
import { mercatorOf, tileCorner, WORLD_SIZE } from '../core/geo'
import { shutoHeight,type ShutoWay } from './shuto'
import { islandRamps } from './islandRamps'
import { bayHeight, type BayWay } from './bayBridge'
import survey from '../data/city/river.json'
import { roadSurfaceY } from './roadSurface'
import { manhattanSpan, sights } from './sights'
import type { TileId } from './types'

type Point={x:number;z:number}
/** Metres along the bridge axis, either in one tile or the current frame.
 * Only the matched carriageway carries this attribute. A cross street in
 * the exact same X/Z position is still at ground level. */
export type ManhattanDeck='lower'|'east'|'west'
export interface Crossing {
  offset:number; east:number; south:number; deck?:ManhattanDeck
  gate?:boolean; bay?:BayWay; transverse?:number; bias?:number
  /** A slip road reaches a surveyed deck only at the merge. Its
   * interpolation lives in the bridge frame, independent of rebases. */
  bayRamp?:{u:number;v:number;du:number;dv:number}|{island:number}
  shuto?:ShutoWay; valley?:boolean
  /** Tokyo Bay. offset/east/south project onto the *unclipped* chord.
   * phase and count prevent a join at a figure-eight or hairpin. */
  viaduct?:{phase:number;count:number;level:number;rise:number
    shelter:number;change:number;low:number;approach:number;bend?:number}
}

/** Convert both axes together. Transverse coordinates determine the
 * correction for the surveyed ground beneath a given lane. */
export function moveAxis(axis:Crossing,x:number,z:number,scale=1):Crossing {
  const east=axis.east/scale,south=axis.south/scale
  return {...axis,east,south,offset:axis.offset-x*east-z*south,
    ...(axis.transverse!==undefined&&{transverse:axis.transverse+x*south-z*east})}
}
const site=sights.find(s=>s.id==='brooklyn')!
const center=mercatorOf(site.lon,site.lat),cos=Math.cos(site.yaw),sin=Math.sin(site.yaw)
const latitude=Math.cos(site.lat*Math.PI/180)
// USGS 3DEP, metres in the local vertical datum. The vector tiles use a
// flat street and the water surface is exactly five metres below it. Remove
// the lane's own millimetric Z-fighting bias to align the final tarmac.
export const waterline=-5
const datum=survey.water-waterline
export const promenade=survey.brooklyn[0]-datum-roadSurfaceY('trunk',3)
const subway=survey.lower[0]-datum-roadSurfaceY('primary',2)
const carriage=survey.upper[0]-datum-roadSurfaceY('primary',3)

/** A measured quadratic crown up to ±220 m, then two vertical curves
 * matching its tangent to the descent and the flat exit. The approaches
 * must meet OSM street level, not the lidar height of a distant overpass. */
function bank(end:number,top:number,sag:number){
  const knee=220,blend=96,tail=84
  const k=sag*.0001,lip=top-k*knee*knee,start=2*k*knee
  const rate=(lip-.5*start*blend)/(end-knee-(blend+tail)*.5)
  return (d:number)=>{
    if(d<=knee)return top-k*d*d
    if(d>=end)return 0
    if(d>end-tail)return rate*(end-d)**2/(2*tail)
    if(d>=knee+blend)return rate*(end-tail*.5-d)
    const x=d-knee
    return lip-x*(start+(rate-start)*x/(2*blend))
  }
}
function banks(north:number,south:number,level:number,sag:number) {
  const a=bank(north,level,sag),b=bank(south,level,sag)
  return (u:number)=>u<0?a(-u):b(u)
}

export const riseAt=banks(842,756,promenade,survey.brooklyn[1])

// Keep enough space for the subway until the portals. The two upper decks
// stop at different chainages as they feed the approaches on either bank.
const lower=banks(844,871,subway,survey.lower[1])
const east=banks(839,872,subway,survey.upper[1]),west=banks(849,914,subway,survey.upper[1])
const clearance=carriage-subway
export function manhattanRiseAt(u:number,deck:ManhattanDeck){
  if(deck==='lower')return lower(u)
  const delta=deck==='east'?(u<0?839:872):(u<0?849:914)
  const d=Math.abs(u),run=delta-440
  const t=88,slope=clearance/(run-t),start=d-440
  const gap=start<=0?clearance:start<t?clearance-slope*start*start/(2*t):
    d<delta-t?slope*(delta-d-.5*t):d<delta?slope*(delta-d)**2/(2*t):0
  return (deck==='east'?east(u):west(u))+gap
}

export function elevated(axis:Crossing|undefined,x:number,z:number){
  if(!axis)return 0
  if(axis.gate)return marinHeight(axis,x,z)
  if(axis.bay)return bayHeight(axis,x,z,false)
  if(axis.shuto)return shutoHeight(axis,x,z,false)
  const u=axis.offset+axis.east*x+axis.south*z
  if(axis.viaduct)return axis.viaduct.level+axis.viaduct.rise*u
  return axis.deck?manhattanRiseAt(u,axis.deck):riseAt(u)
}

/** OSM's local layer numbers can coincide even when two independent
 * bridge decks still have several metres of vertical clearance. */
export function separated(a:Crossing|undefined,b:Crossing|undefined,x:number,z:number){
  if(a?.viaduct||b?.viaduct){
    const v=a?.viaduct,w=b?.viaduct
    if(!v||!w||v.count!==w.count)return true
    const d=Math.abs(v.phase-w.phase)
    return Math.min(d,v.count-d)>1
  }
  if(!a&&!b||a&&b&&!a.bayRamp&&!b.bayRamp&&a.deck===b.deck&&a.bay===b.bay&&a.gate===b.gate&&a.shuto===b.shuto)return false
  return Math.abs(elevated(a,x,z)-elevated(b,x,z))>.28
}

export function crossingIn(id:TileId,size:number){
  const corner=tileCorner(id)
  const x=(corner.x-center.x)*latitude,z=(corner.z-center.z)*latitude
  const factor=WORLD_SIZE/2**id.z*latitude/size
  const half=size*.5*factor
  if(Math.hypot(x+half,z+half)>865+half*1.42)return
  const axis={offset:x*sin+z*cos,east:sin*factor,south:cos*factor}
  const side=(p:Point)=>(x+p.x*factor)*cos-(z+p.z*factor)*sin
  const along=(p:Point)=>axis.offset+p.x*axis.east+p.z*axis.south
  return {
    axis,
    follows(points:Point[]){
      if(points.some(p=>Math.abs(side(p))>28&&Math.abs(along(p))<820))return false
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i],m=side(a),n=side(b)
        if(Math.max(Math.abs(m),Math.abs(n))>16.45)continue
        const low=along(a),high=along(b)
        if(Math.max(low,high)<-845||Math.min(low,high)>759)continue
        if(Math.abs(high-low)>2.43*Math.abs(n-m))return true
      }
      return false
    },
  }
}

/** Match the parallel deck axes rather than lifting every road within
 * the bounding rectangle. Do not lift the side exits on layer one. */
export function manhattanIn(id:TileId,size:number){
  const corner=tileCorner(id),factor=WORLD_SIZE/2**id.z*latitude/size
  const x=(corner.x-center.x)*latitude,z=(corner.z-center.z)*latitude
  const half=size*.5*factor
  if(Math.hypot(x+half,z+half)>1330+half*1.42)return
  const dx=x*cos-z*sin-manhattanSpan.x,dz=x*sin+z*cos-manhattanSpan.z
  const c=Math.cos(manhattanSpan.yaw),s=Math.sin(manhattanSpan.yaw)
  const side=dx*c-dz*s,offset=dx*s+dz*c
  const east=(sin*c+cos*s)*factor,south=(cos*c-sin*s)*factor
  if(Math.abs(side+(south-east)*size*.5)>18+half*1.42)return
  return (input:Point[],layer:number):Crossing|undefined=>{
    if(layer!==2&&layer!==3)return
    let deck:ManhattanDeck|undefined,min=Infinity,max=-Infinity
    for(const p of input){
      const lateral=side+p.x*south-p.z*east,u=offset+p.x*east+p.z*south
      const d=layer===2?'lower':lateral<0?'west':'east'
      if(deck&&d!==deck||Math.abs(lateral-(d==='lower'?0:d==='west'?-11:12))>3.7)return
      deck=d;min=Math.min(min,u);max=Math.max(max,u)
    }
    if(deck&&max> -851&&min<916&&max-min>.005)return {east,south,offset,deck}
  }
}

/** Split the full crown and approaches so a long straight MVT edge cannot
 * make the render deck a single chord while the car follows a curve. */
export function sampleApproaches(points:Point[],axis:Crossing){
  const result=[points[0]]
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i]
    const u=axis.offset+axis.east*a.x+axis.south*a.z,v=axis.offset+axis.east*b.x+axis.south*b.z
    const length=axis.shuto||axis.gate||axis.bayRamp?Math.hypot(a.x-b.x,a.z-b.z):Math.abs(v-u)
    let spacing=5
    if(axis.bayRamp&&'island' in axis.bayRamp){
      // Just the final banked landing blends into the triangulated
      // street chart. Subdivide its approach before clipping the tile.
      const r=islandRamps[axis.bayRamp.island]
      const near=(p:Point,s:number)=>Math.hypot(s-r.u,axis.transverse!-p.x*axis.south+p.z*axis.east-r.t)<18
      if(near(a,u)||near(b,v))spacing=1.1
    }
    if(length>spacing){
      const count=Math.ceil(length/spacing)
      for(let j=1;j<count;j++){
        const t=j/count
        const w=u+(v-u)*t
        if(!axis.gate&&!axis.bayRamp&&(w< -851||w>(axis.deck?916:764)))continue
        result.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t})
      }
    }
    result.push(b)
  }
  return result
}
