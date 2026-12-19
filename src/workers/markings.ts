import { facet, type FacetBatch, type FacetVertex } from './facets'
import type { FurnitureSampler } from './furniture'
import type { Point } from './clipping'

export type Section = {
  a: Point; b: Point; miterA: Point; miterB: Point
  width: number; lanes: number; deck: number; layer: number; owner: number; ordinal: number; last: boolean
  distance: number; length: number; curb: boolean; rail: boolean; sidewalk: boolean
  approach?:import('../map/eastRiver').Crossing
  country?:'alpine'|'coast'|'pass'|'desert'|'road'; winding?:boolean
  /** Ordinary city asphalt is emitted after all adjacent decks are known. */
  urban?:number; landing?:boolean; head?:boolean; tail?:boolean
  motorway?: -1 | 0 | 1
  paint: boolean; cable?:boolean; span?: 'gate'|'brooklyn'|'bay'|'manhattan'|'fuji'|'eiffel'|'tokyo-tower'
}
export interface RoadBatch extends FacetBatch {
  approach?:import('../map/eastRiver').Crossing
  setFinish(width: number, lanes: number, kind: number): void
}
export type Interval = [number, number]

/** Both setbacks of a crossing must have clear shoulders. A parallel merge,
 * ramp or elevated deck alone never creates a pedestrian crossing. */
export function clearRuns(left: Interval[], right: Interval[]) {
  const spans: Interval[] = []
  for (const a of left) for (const b of right) {
    const lo = Math.max(a[0],b[0]), hi = Math.min(a[1],b[1])
    if (lo < hi) spans.push([lo, hi])
  }
  return spans
}

function at(s: Section, side: number, d: number, height: number): FacetVertex {
  const t = d/s.length, a = 1-t
  return {
    x: a*s.a.x+t*s.b.x + side*(a*s.miterA.x+t*s.miterB.x),
    z: a*s.a.z+t*s.b.z + side*(a*s.miterA.z+t*s.miterB.z),
    y: s.deck+height, u:s.width/2+side, v:s.distance+d,
  }
}

export function paintRoad(batch: RoadBatch, s: Section, left: Interval[], right: Interval[],
  atGrade: readonly Interval[], span: number, furniture: FurnitureSampler, guides: Interval[] = [],
  dividers?: Interval[]) {
  if (!s.paint) return
  const half = s.width * .5
  batch.setFinish(s.width,s.lanes,1)
  // Lay the marking onto the same pair of mitered edge vectors as the deck.
  // Keep every patch in local metres until the last tile cut.
  function patch(lo: number, hi: number, x0: number, x1: number, tint: number, y=.008) {
    if (hi-lo < .025) return
    const a = at(s,x0,lo,y), b = at(s,x1,lo,y), c = at(s,x1,hi,y), d = at(s,x0,hi,y)
    if ((b.z-a.z)*(d.x-a.x) < (b.x-a.x)*(d.z-a.z)) return
    facet(batch,[a,b,c,d],tint,span)
  }
  // A bridge's lane count and shoulders are known. A centre divider
  // touching the adjacent carriageway must not suppress its lane markings.
  if (s.span) {
    left=right=[[0,1]]
    if (s.span==='fuji') {
      patch(0,s.length,-.084,.084,0xe3a64a)
      for (const dir of [-1,1]) patch(0,s.length,dir*3.65-.07,dir*3.65+.07,0xdad9c8)
      return
    }
  }
  for (const side of [-1,1]) for (const [start,end] of side<0 ? left : right) {
    const x = (half-.29)*side
    patch(start*s.length,end*s.length,x-.059,x+.059,(s.span==='gate'||s.span==='bay'||s.approach?.shuto) && side<0?0xf0b447:0xc7c8bf,.006)
  }
  if(s.approach?.shuto){
    // Interrupted edge paint across actual ramp openings, the dashed
    // line between through lanes continues. A dark rubber expansion
    // joint and two thin bearing strips cross the carriageway.
    const start=s.distance,end=start+s.length
    for(let d=Math.ceil((start-9)/39)*39+9;d<end;d+=39){
      const strip=(a:number,b:number,color:number)=>patch(Math.max(0,d-start+a),Math.min(s.length,d-start+b),
        -half+.025,half-.025,color,.011)
      strip(-.094,-.052,0x636969)
      strip(-.052,.052,0x171e21)
      strip(.052,.094,0x636969)
    }
    left=right=[[0,1]]
  }
  const bars = Math.max(4,Math.round((s.width-1)/.825))
  const pitch = (s.width-1)/bars
  const distance = Math.min(4.15, s.width*.46)
  function crossing(lo: number, hi: number, start: boolean) {
    for (let i=0; i<bars; i++) {
      const x = -half+.5+(i+.5)*pitch
      patch(lo,hi,x-pitch*.264,x+pitch*.264,0xdbdad0)
    }
    const side = start ? 1 : -1
    const base = at(s,side*(half+.86),start ? hi : lo,0)
    const yaw = Math.atan2((s.b.z-s.a.z)*side,(s.a.x-s.b.x)*side)
    furniture.crossing(base.x,base.z,yaw,s.deck)
    const stop = start ? hi+1.27 : lo-1.27
    patch(stop-.16,stop+.16,-half+.43,half-.43,0xcacac1)
  }
  // Short, recessed lane guides inside a turn opening. Never paint a
  // centre stripe *across* the stem of a T, the far kerb or a crossing.
  // Merge the shoulder intervals before drawing to avoid double paint.
  function guide(lo:number,hi:number) {
    if((s.head&&lo<.00001)||(s.tail&&hi>.99999)||(hi-lo)*s.length<3.8)return
    const a=lo*s.length+.32,b=hi*s.length-.32
    const pitch=2.35
    for(let d=Math.floor((s.distance+a)/pitch)*pitch-s.distance;d<b;d+=pitch){
      const start=Math.max(a,d),end=Math.min(b,d+.69)
      if(end-start<.27)continue
      for(let lane=1;lane<s.lanes;lane++){
        const x=s.width*lane/s.lanes-half
        patch(start,end,x-.063,x+.063,0xd2d1c3,.01)
      }
    }
  }
  if(guides.length){
    guides.sort((a,b)=>a[0]-b[0])
    let [lo,hi]=guides[0]
    for(let i=1;i<guides.length;i++){
      const [a,b]=guides[i]
      if(a>hi){guide(lo,hi);lo=a}
      hi=Math.max(hi,b)
    }
    guide(lo,hi)
  }
  const clear = dividers ?? clearRuns(left,right)
  for (const [a,b] of clear) {
    let from = a*s.length, to = b*s.length
    if (atGrade.length && s.sidewalk && s.width>=6.6) {
      // Crossing approach lengths vary with the actual width and angle of the
      // other arm. No bands in occupied intersections or across tile seams.
      if (a>1e-6 && to-from>=distance+4.8 && atGrade.some(cut=>cut[1]===a)) {
        crossing(from+1.2,from+1.2+distance,true)
        from += 3.6+distance
      }
      if (b<.999999 && to-from>=distance+4.8 && atGrade.some(cut=>cut[0]===b)) {
        crossing(to-1.2-distance,to-1.2,false)
        to -= 3.6+distance
      }
    }
    if (s.sidewalk && s.layer===0) for (const side of [-1,1]) {
      const x = (half+1.21)*side
      if (to-from>=8) furniture.promenade(at(s,x,from,0),at(s,x,to,0),s.deck)
    }
    if(s.country==='coast'||s.country==='desert' || s.country==='pass' && s.lanes===2) {
      if(s.country==='coast'||s.country==='desert')for(const side of [-1,1]) patch(from,to,side*.133-.069,side*.133+.069,0xffbd24)
      else patch(from,to,-.09,.09,0xf2ad35)
      continue
    }
    if(s.winding) {
      const period=3.45
      for(let d=Math.floor((s.distance+from)/period)*period-s.distance;d<to;d+=period) {
        const l=Math.max(from,d),r=Math.min(to,d+.67)
        for(const side of [-1,1])patch(l,r,side*(half-.77)-.154,side*(half-.77)+.154,0xf5efdf)
      }
    }
    if (s.lanes < 2) continue
    const laneWidth = s.width/s.lanes
    const period = s.country==='alpine'?5.88:s.rail || s.span ? 13 : 11
    for (let lane=1;lane<s.lanes;lane++) {
      const x = laneWidth*lane-half
      if (s.cable && lane===2){
        for(const side of [-1,1])patch(from,to,side*.104-.056,side*.104+.056,0xf3b631)
        continue
      }
      for (let d=Math.floor((s.distance+from)/period)*period-s.distance;d<to;d+=period) {
        patch(Math.max(from,d),Math.min(to,d+period*.36),x-(s.country==='alpine'?.062:.085),x+(s.country==='alpine'?.062:.085),0xf2efe3)
      }
    }
  }
}
