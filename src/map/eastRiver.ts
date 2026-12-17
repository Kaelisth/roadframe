import { mercatorOf, tileCorner, WORLD_SIZE } from '../core/geo'
import { sights } from './sights'
import type { TileId } from './types'

type Point={x:number;z:number}
/** Metres along the bridge axis, either in one tile or the current frame.
 * Only the matched carriageway carries this attribute. A cross street in
 * the exact same X/Z position is still at ground level. */
export interface Crossing { offset:number; east:number; south:number }
const site=sights.find(s=>s.id==='brooklyn')!
const center=mercatorOf(site.lon,site.lat),cos=Math.cos(site.yaw),sin=Math.sin(site.yaw)
const latitude=Math.cos(site.lat*Math.PI/180)
export const promenade=29

/** A level navigable channel, two smooth vertical curves and unequal
 * approaches meeting the mapped exits. Indicative profile, not a survey. */
export function riseAt(u:number){
  const width=78,start=262,end=u<0?842:756
  const d=Math.abs(u)-start,len=end-start
  if(d<=0)return promenade
  if(d>=len)return 0
  const pitch=promenade/(len-width)
  if(d<width)return promenade-pitch*d*d/(2*width)
  if(d>len-width)return pitch*(len-d)**2/(2*width)
  return promenade-pitch*(d-width*.5)
}

export function elevated(axis:Crossing|undefined,x:number,z:number){
  return axis ? riseAt(axis.offset+axis.east*x+axis.south*z) : 0
}

/** OSM's local layer numbers can coincide even when two independent
 * bridge decks still have several metres of vertical clearance. */
export function separated(a:Crossing|undefined,b:Crossing|undefined,x:number,z:number){
  return !!a!==!!b && elevated(a??b,x,z)>.28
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

/** Split only the sloped approaches, so a long straight MVT edge can't
 * make the render deck a single chord while the car follows a curve. */
export function sampleApproaches(points:Point[],axis:Crossing){
  const result=[points[0]]
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i]
    const u=axis.offset+axis.east*a.x+axis.south*a.z,v=axis.offset+axis.east*b.x+axis.south*b.z
    const lo=Math.min(u,v),hi=Math.max(u,v)
    if(Math.abs(v-u)>5&&(lo< -256||hi>256)){
      const count=Math.ceil((hi-lo)/5)
      for(let j=1;j<count;j++){
        const t=j/count
        const w=u+(v-u)*t
        if(Math.abs(w)<249||w< -849||w>764)continue
        result.push({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t})
      }
    }
    result.push(b)
  }
  return result
}
