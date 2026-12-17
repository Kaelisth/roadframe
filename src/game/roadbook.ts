import type { Grade } from '../map/grade'
import type { WildId } from '../map/terrainDecode'
import { pointAt } from './itinerary'
import type { Route } from './roadGraph'

/** Values subtracted before the fixed-point grade is packed. */
export const datum:Record<WildId,number>={bixby:1.5,iroha:1100,monument:1500,furka:2230,fuji:839.5}

export interface PaceNote {
  side:'left'|'right'
  entry:number
  apex:number
  end:number
  degrees:number
  /** Game rating. 0 is a hairpin, 1 is tight, 6 is open. */
  rating:number
}
export interface Roadbook {
  length:number
  spacing:number
  levels:Float32Array
  low:number
  high:number
  climb:number
  descent:number
  notes:PaceNote[]
}

/** The bearing difference over a chord, rather than the angle at a mesh
 * vertex, survives short tile cuts and survey points on the same bend. */
export function paceNotes(route:Route) {
  const count=Math.ceil(route.length/2.5),notes:PaceNote[]=[]
  if(count<6)return notes
  const ds=route.length/count
  const yaw=new Float64Array(count+1)
  for(let i=0;i<=count;i++){
    const a=pointAt(route,i*ds-6.5),b=pointAt(route,i*ds+6.5)
    yaw[i]=Math.atan2(b.x-a.x,a.z-b.z)
  }
  let first=0,last=0,apex=0,peak=0,turn=0,direction=0
  const close=()=>{
    const degrees=Math.abs(turn)*180/Math.PI
    if(degrees>=26 && peak>.0065){
      // Use a blend of the apex and mean curvature. A single quantised
      // angle in an otherwise flowing corner should not call a hairpin.
      const radius=1/(peak*.54+.46*Math.abs(turn)/((last-first+1)*ds))
      const rating=degrees>=119?0:radius<12?1:radius<23?2:radius<40?3:radius<65?4:radius<104?5:6
      notes.push({side:direction>0?'right':'left',entry:(first-1)*ds,apex:(apex-.5)*ds,end:last*ds,degrees,rating})
    }
    turn=peak=direction=0
  }
  for(let i=1;i<=count;i++){
    const q=yaw[i]-yaw[i-1],a=Math.atan2(Math.sin(q),Math.cos(q))
    const strength=Math.abs(a)/ds
    if(strength<.004)continue
    if(direction && (Math.sign(a)!==direction || (i-last)*ds>11))close()
    if(!direction){
      first=i
      direction=Math.sign(a)
    }
    if(strength>peak){peak=strength;apex=i}
    last=i
    turn+=a
  }
  if(direction)close()
  return notes
}

/** Sample in route metres once. No positions are retained, so a world
 * rebase never invalidates the profile or the pace notes. */
export function surveyRoute(route:Route,grade?:Grade):Roadbook|undefined {
  const bridge=!!route.path[0]?.absolute&&route.path.every(p=>p.absolute)
  if((!bridge&&!grade?.relief)||route.length<65)return
  const n=Math.ceil(route.length/4),spacing=route.length/n
  const levels=new Float32Array(n+1),base=grade?.relief?datum[grade.relief.id]:0
  let high=-Infinity,low=Infinity
  for(let i=0;i<=n;i++){
    const p=pointAt(route,i*spacing)
    let h=p.y
    if(!bridge&&grade){
      const apron=grade.apron*grade.step
      if(p.x<grade.lowX-apron || p.z<grade.lowZ-apron || p.x>grade.highX+apron || p.z>grade.highZ+apron)return
      h=grade.elevation(p.x,p.z)+base
    }
    levels[i]=h;low=Math.min(h,low);high=Math.max(h,high)
  }
  // Reject quantisation chatter in the accumulated gain, keeping the
  // end-to-end delta intact even on relatively flat coastal routes.
  let climb=0,descent=0,anchor=levels[0]
  for(let i=1;i<=n;i++){
    const delta=levels[i]-anchor
    if(i!==n&&Math.abs(delta)<.75)continue
    if(delta>0)climb+=delta
    else descent-=delta
    anchor=levels[i]
  }
  return {length:route.length,spacing,levels,low,high,climb,descent,notes:paceNotes(route)}
}

export function altitude(profile:Roadbook,s:number) {
  const i=Math.min(profile.levels.length-1,Math.max(0,s/profile.spacing))
  const j=Math.min(Math.floor(i),profile.levels.length-2)
  return profile.levels[j]+(profile.levels[j+1]-profile.levels[j])*(i-j)
}

export function roadReading(profile:Roadbook,s:number) {
  const at=Math.min(profile.length,Math.max(0,s)),a=Math.max(0,at-10),b=Math.min(profile.length,at+14)
  const slope=Math.round(100*(altitude(profile,b)-altitude(profile,a))/(b-a))
  const height=Math.round(altitude(profile,at))
  const next=profile.notes.find(n=>n.apex+2>at)
  return {height,slope,next}
}

/** The HUD and the onboard trip computer must read the same notes. A
 * route keeps its chainage across rebases. A discarded route owns no
 * permanent elevation data, including after source changes. */
const books=new WeakMap<Route,{id:WildId|'bay';profile?:Roadbook}>()
export function routeBook(route:Route,grade?:Grade) {
  const id=grade?.relief?.id??(route.path[0]?.absolute?'bay':undefined)
  if(!id)return
  const old=books.get(route)
  if(old?.id===id)return old.profile
  const profile=surveyRoute(route,grade)
  books.set(route,{id,profile})
  return profile
}
