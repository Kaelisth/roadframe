import { rallyRoute,type Rally } from './roadTrips'
import { gap, RoadGraph, type Point, type Route, type Anchor, type RoutePoint } from './roadGraph'
import type { Place, Source } from '../map/types'
import type { RoadHit } from '../map/roadIndex'

export type Activity = 'sprint' | 'delivery' | 'explore'
export interface Start extends Anchor { key:string; heading:number; source:Source }
export interface Leg { route:Route; name:string; nameEn?:string; kind?: Place['kind'] }
export interface Trip { mode:Activity; regularity?:boolean; cup?:import('./cup').Division; legs:Leg[]; length:number; note?:string }
export interface Board { sprint?:Trip; delivery?:Trip; sights:Trip[]; pin?:Trip }
export interface Plan {
  origin:Start
  roads:RoadHit[]
  places:Place[]
  pin?:Point
  redirect?:Anchor
  stage?:Rally
  offset?:number
}
export type Reply={board:Board} | {route?:Route}

export function arrival(route:Route) { return route.path[route.path.length-1] }
export function interpolate(a:RoutePoint,b:RoutePoint,s:number) {
  const t=Math.max(0,Math.min(1,(s-a.s)/Math.max(.001,b.s-a.s)))
  return {...a,x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,y:a.y+(b.y-a.y)*t,s}
}
export function pointAt(route:Route,s:number) {
  if (s<=0) return {...route.path[0]}
  if (s>=route.length) return {...arrival(route)}
  let low=0,high=route.path.length-1
  while(high-low>1){
    const m=(low+high)>>1
    if(route.path[m].s<s)low=m
    else high=m
  }
  return interpolate(route.path[low],route.path[high],s)
}
function roadStop(route:Route) {
  const end=arrival(route)
  return {route,name:end.name || 'Street stop',nameEn:end.nameEn} as Leg
}
function trip(mode:Activity,...legs:Leg[]):Trip {
  return {mode,legs,length:legs.reduce((n,l)=>n+l.route.length,0)}
}
function directionCost(route:Route, heading:number) {
  const a=route.path[0], b=pointAt(route,Math.min(24,route.length))
  const f=((b.x-a.x)*Math.sin(heading)-(b.z-a.z)*Math.cos(heading))/Math.max(.01,gap(a,b))
  return (1-f)*88 + Math.max(0,-f)*382
}
function routeCost(route:Route, heading:number,ideal:number) {
  let q=directionCost(route,heading)+Math.abs(route.length-ideal)*.46
  const path=route.path
  q+=Math.max(0,route.length-gap(path[0],arrival(route))*1.5)*.55
  for (let i=1;i<path.length;i++) {
    const a=path[i-1], b=path[i]
    if (a.width<6) q+=(b.s-a.s)*.52
    if (a.kind==='service') q+=(b.s-a.s)*.45
    if (i+1<path.length) {
      const c=path[i+1]
      const f=((b.x-a.x)*(c.x-b.x)+(b.z-a.z)*(c.z-b.z))/Math.max(.001,(b.s-a.s)*(c.s-b.s))
      if (f<.72) q+=(1-f)*(b.s<25 ? 86 : 19)
    }
  }
  return q
}

function locations(graph:RoadGraph,places:Place[],from:Point, min:number, max:number,limit:number,
  filter:(p:Place)=>boolean) {
  const names=new Set<string>(), legs:Leg[]=[]
  const sorted=places.filter(p=>p.name && filter(p)&&gap(p,from)>=min*.8&&gap(p,from)<=max)
    .sort((a,b)=>gap(from,a)-gap(from,b)||a.name.localeCompare(b.name))
  for (const p of sorted) {
    if (names.has(p.name)) continue
    const route=graph.to(p,35)
    if (!route || route.length<min || route.length>max || arrival(route).kind==='motorway') continue
    if (legs.some(l=>gap(arrival(l.route),arrival(route))<32)) continue
    legs.push({route,name:p.name,nameEn:p.nameEn,kind:p.kind})
    names.add(p.name)
    if (legs.length>=limit) break
  }
  return legs
}

function choose(legs:Leg[],heading:number,ideal:number,offset:number) {
  const choices=legs.map(l=>({l,q:routeCost(l.route,heading,ideal)})).sort((a,b)=>a.q-b.q)
  const diverse:Leg[]=[]
  for (const {l} of choices) {
    if (diverse.every(d=>gap(arrival(l.route),arrival(d.route))>ideal*.29)) diverse.push(l)
    if (diverse.length===6) break
  }
  return diverse[offset%diverse.length]
}

/** One bounded search from the driver and one from the pickup. Deterministic
 * selection makes re-running the same time trial possible. */
export function plan({roads,origin,places,pin,offset=0,redirect,stage}:Plan):Reply {
  const graph=new RoadGraph(roads,origin,origin.heading,origin.key)
  if (redirect) return {route:graph.to(redirect,5)}
  const samples=graph.samples().filter(r=>r.length>102&&r.length<1100).map(roadStop)
  const board:Board={sights:[]}
  const trial=choose(samples.filter(l=>l.route.length>335),origin.heading,765,offset)
  const featured=stage&&rallyRoute(graph,stage,roads)
  if(stage&&featured) board.sprint={...trip('sprint',{name:stage.name,route:featured}),note:stage.note}
  else if (trial) board.sprint=trip('sprint',trial)
  if (pin) {
    const route=graph.to(pin,85)
    if (route && route.length>8) board.pin=trip('explore',{route,name:'Waypoint'})
  }
  const nearby=locations(graph,places,origin,82,810,72,p=>!['bus','parking','bike'].includes(p.kind))
  const selection=new Set<Leg>()
  for (const kind of ['culture','park','metro','cafe','stay','shop','food']) {
    const candidate=nearby.find(l=>l.kind===kind)
    if (candidate) selection.add(candidate)
  }
  const stops=Array.from(selection)
  for (const l of nearby.length?[...nearby,...samples]:samples) {
    if (stops.length>=8) break
    if (!stops.includes(l) && (!l.kind || stops.filter(s=>s.kind===l.kind).length<2) &&
      stops.every(d=>gap(arrival(l.route),arrival(d.route))>57)) stops.push(l)
  }
  board.sights=stops.sort((a,b)=>a.route.length-b.route.length).map(l=>trip('explore',l))
  const collection=nearby.filter(l=>l.kind && ['food','shop','cafe'].includes(l.kind)&&l.route.length<=435)
  const first=choose(collection.length?collection:samples.filter(l=>l.route.length<360),origin.heading,185,offset)
  if (first) {
    const end=arrival(first.route), prev=pointAt(first.route,first.route.length-6)
    const heading=Math.atan2(end.x-prev.x,prev.z-end.z)
    const fromStore=new RoadGraph(roads,end,heading,end.key)
    const targets=locations(fromStore,places,end,213,720,48,p=>p.name!==first.name &&
      gap(p,origin)>148&&['stay','culture','metro','park'].includes(p.kind))
    const more=targets.length ? targets : fromStore.samples().filter(r=>
      r.length>185 && r.length<685 && gap(origin,arrival(r))>138).map(roadStop)
    const final=choose(more,heading,460,offset%3)
    if (final) board.delivery=trip('delivery',first,final)
  }
  return {board}
}

/** Split a trial into ordered, mandatory gates. Move the timing line away
 * from turns and layer transitions to avoid false negatives at a junction. */
export function gates(route:Route) {
  if(route.controls?.length)return [...route.controls.map(c=>pointAt(route,c.s)),{...arrival(route)}]
  const count=Math.max(2,Math.min(6,Math.round(route.length/159)))
  const list:RoutePoint[]=[]
  for (let i=1;i<count;i++) {
    const target=route.length*i/count
    let best=target, penalty=Infinity
    for (let j=-24;j<=24;j+=3) {
      const s=target+j, a=pointAt(route,s-10), b=pointAt(route,s+10)
      const q=(a.layer===b.layer ? 0 : 35)+(20-gap(a,b))*7+Math.abs(j)*.052
      if (q<penalty) { best=s; penalty=q }
    }
    list.push(pointAt(route,best))
  }
  list.push({...arrival(route)})
  return list
}
