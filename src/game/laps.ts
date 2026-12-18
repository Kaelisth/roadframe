import { circuit,harbourBends,sectors,datum } from '../map/harbour'
import type { RoadHit } from '../map/roadIndex'
import type { Route,RoutePoint } from './roadGraph'
import type { Trip } from './itinerary'
import type { Session } from './session'

export const choices=[1,3,5] as const
export type Laps=typeof choices[number]
const controls=harbourBends.filter(([s])=>s>0)

/** Assemble only loaded event roads. Each clipped piece retains the
 * original cross-section ordinal. The shared cut is represented once.
 * Require a real, connected loop before offering the starting grid. */
export function qualifying(roads:readonly RoadHit[]):Trip|undefined {
  const survey=circuit()
  const ordered:RoadHit[][]=Array.from({length:survey.rows.length},()=>[])
  for(const road of roads){
    if(!road.line.id.startsWith('MC/')||road.line.oneWay!==1||road.source!=='archive')continue
    ordered[Number(road.line.id.slice(3))]?.push(road)
  }
  const path:RoutePoint[]=[]
  let x:number|undefined,z=0,length=0
  for(let i=0;i<ordered.length;i++){
    const links=ordered[i]
    if(!links.length)return
    if(links.length>1){
      const {tx,tz}=survey.rows[i]
      links.sort((a,b)=>(a.ax-b.ax)*tx+(a.az-b.az)*tz)
    }
    for(const r of links){
      if(x!==undefined && Math.hypot(x-r.ax,z-r.az)>.024)return
      path.push({x:r.ax,z:r.az,s:length,y:datum,width:r.width,
        layer:0,kind:r.line.roadClass,key:r.key,name:r.line.name})
      length+=r.length
      x=r.bx;z=r.bz
    }
  }
  const first=path[0]
  if(x===undefined||Math.hypot(first.x-x,first.z-z)>.024||Math.abs(length-survey.length)>1.5)return
  path.push({...first,s:length})
  const marks=controls.map(([at,label])=>({s:at*length/survey.length,label}))
  const route:Route={length,path,controls:marks,lap:{length,count:1,gates:marks.length+1}}
  return {mode:'sprint',length,note:'Start on Albert Ier. Complete each lap in order through the harbour and hotel tunnel.',
    legs:[{route,name:'Harbour circuit'}]}
}

/** Replicate immutable coordinates only on the selected course. The
 * ordinary rally, cup, ghost and navigation code still see monotonically
 * increasing metres, including across the painted start/finish line. */
export function stint(trip:Trip,count:Laps):Trip {
  const first=trip.legs[0],one=first.route
  if(!one.lap||count===1||one.lap.count!==1)return trip
  const path:RoutePoint[]=[],flags:NonNullable<Route['controls']>=[]
  const length=one.length*count
  for(let i=0;i<count;i++){
    const at=i*one.length
    if(i)flags.push({s:at,label:'Lap line'})
    for(const c of one.controls!)flags.push({...c,s:at+c.s})
    for(let j=0;j+1<one.path.length;j++){
      const p=one.path[j]
      path.push({...p,s:at+p.s})
    }
  }
  path.push({...path[0],s:length})
  const route:Route={path,controls:flags,length,lap:{...one.lap,count}}
  return {...trip,length,legs:[{...first,route}]}
}

export function lapReadout(session:Session) {
  const l=session.leg.route.lap
  if(!l)return
  const times:number[]=[]
  let elapsed=0
  for(let i=l.gates-1;i<session.splits.length;i+=l.gates){
    times.push(session.splits[i]-elapsed)
    elapsed=session.splits[i]
  }
  const num=Math.min(l.count,times.length+1)
  const s=session.guide.cursor-(num-1)*l.length
  const sector=s>=(l.sectors?.[1]??sectors[2])?3:s>=(l.sectors?.[0]??sectors[1])?2:1
  return {num,count:l.count,sector,times,best:times.length?Math.min(...times):undefined,
    seconds:session.result?times.at(-1)??session.elapsed:session.elapsed-elapsed}
}
