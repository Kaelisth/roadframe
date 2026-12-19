import type { RoadHit } from '../map/roadIndex'
import type { RoadClass, RoadLine } from '../map/types'
import { marinHeight } from '../map/marin'
import { bayHeight } from '../map/bayBridge'
import { elevated, separated } from '../map/eastRiver'
import { roadSurfaceY } from '../map/roadSurface'

export interface Point { x:number; z:number }
export interface Anchor extends Point { layer?:number }
export interface RoutePoint extends Point {
  /** Cumulative metres. Road properties describe the outgoing link (last point uses the arrival link). */
  s:number
  y:number
  /** Surveyed bridges store absolute level, independent of the island underneath. */
  absolute?:boolean
  expressLane?:boolean
  width:number
  layer:number
  kind: RoadClass
  name?:string
  nameEn?:string
  key:string
}
export interface Route { lap?:{length:number;count:number;gates:number;sectors?:number[]}; path:RoutePoint[]; length:number; controls?:{s:number;label:string}[] }
export const gap = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.z-b.z)
const limit = (t:number, end:number) => Math.max(0,Math.min(end,t))
const join = .6 // Same tolerance as the corridor physics.
const cell = 44
function bucket(x:number,z:number) { return Math.floor(x/cell)+Math.floor(z/cell)*65536 }
type Vertex = Point & {parent?:Vertex; links:Link[]; cost:number; previous?:Link}
interface Link { from:Vertex; to:Vertex; hit:RoadHit; distance:number; weight:number }
interface Cut { d:number; v:Vertex }
interface Way { hit:RoadHit; cuts:Cut[] }
interface Target { from:Vertex; point:Point; hit:RoadHit; score:number }
function root(v:Vertex):Vertex {
  if (!v.parent) return v
  return v.parent=root(v.parent)
}
function project(a:RoadHit,p:Point) {
  return limit((p.x-a.ax)*a.tx+(p.z-a.az)*a.tz,a.length)
}
function at(a:RoadHit,d:number) { return {x:a.ax+a.tx*d,z:a.az+a.tz*d} }

function cut(w:Way, d:number) {
  for (const c of w.cuts) if (Math.abs(d-c.d)<.018) return root(c.v)
  const v:Vertex = {...at(w.hit,d),links:[],cost:Infinity}
  w.cuts.push({v,d})
  return v
}
function connect(a:Way, da:number, b:Way, db:number) {
  if(a.hit.crossing||b.hit.crossing){
    const p=at(a.hit,da)
    if(separated(a.hit.crossing,b.hit.crossing,p.x,p.z))return
  }
  const u=cut(a,da), v=cut(b,db)
  if (u!==v) v.parent=u
}
function contact(a:Way,b:Way,d:number) {
  const p=at(a.hit,d), other=b.hit, along=project(other,p)
  if (gap(p,at(other,along))<join) connect(a,d,b,along)
}

/** Use the same topology as RoadConstraint. Split long features at true
 * centreline intersections and T's. Never turn from a bridge onto a road
 * beneath it or turn an arbitrary tile boundary into a ramp. */
function split(a:Way,b:Way) {
  const h=a.hit, k=b.hit
  if (h.line.layer!==k.line.layer) {
    for (const first of [true,false]) {
      if (!(first?h.startVertex:h.endVertex)) continue
      const da=first?0:h.length
      for (const start of [true,false]) {
        if (!(start?k.startVertex:k.endVertex)) continue
        if (!(first?h.startNode:h.endNode) && !(start?k.startNode:k.endNode)) continue
        const db=start?0:k.length
        if (gap(at(h,da),at(k,db))<=join) connect(a,da,b,db)
      }
    }
    return
  }
  contact(a,b,0); contact(a,b,h.length)
  contact(b,a,0); contact(b,a,k.length)
  const det=h.tx*k.tz-h.tz*k.tx
  if (Math.abs(det)<1e-8) return
  const dx=k.ax-h.ax, dz=k.az-h.az
  const da=(dx*k.tz-dz*k.tx)/det
  if (da<0 || da>h.length) return
  const db=(dx*h.tz-dz*h.tx)/det
  if (db>=0 && db<=k.length) connect(a,da,b,db)
}

function weight(line:RoadLine) {
  if (line.roadClass==='service') return 1.42
  if (line.roadClass==='minor') return 1.12
  return line.brunnel ? 1.04 : 1
}
function add(from:Vertex,to:Vertex,hit:RoadHit) {
  const distance=gap(from,to)
  if (distance>.001) from.links.push({from,to,hit,distance,weight:distance*weight(hit.line)})
}
function compile(w:Way) {
  const cuts=w.cuts.sort((a,b)=>a.d-b.d)
  for (let i=0;i<cuts.length;i++) {
    const c=cuts[i]
    c.v=root(c.v)
    if (!i) continue
    const prev=cuts[i-1]
    if (prev.v===c.v) continue
    if (w.hit.line.oneWay!==-1) add(prev.v,c.v,w.hit)
    if (w.hit.line.oneWay!==1) add(c.v,prev.v,w.hit)
  }
}

interface Item { cost:number; vertex:Vertex }
class Frontier {
  heap:Item[]=[]
  push(vertex:Vertex) {
    const item={vertex,cost:vertex.cost}
    let i=this.heap.length
    while (i>0) {
      const p=(i-1)>>1
      if (this.heap[p].cost<=item.cost) break
      this.heap[i]=this.heap[p]; i=p
    }
    this.heap[i]=item
  }
  pop() {
    const value=this.heap[0], tail=this.heap.pop()!
    if (this.heap.length) {
      let i=0
      while (2*i+1<this.heap.length) {
        let c=2*i+1
        if (c+1<this.heap.length && this.heap[c+1].cost<this.heap[c].cost) c++
        if (this.heap[c].cost>=tail.cost) break
        this.heap[i]=this.heap[c]; i=c
      }
      this.heap[i]=tail
    }
    return value
  }
}

function explore(start:Vertex,heading:number) {
  start.cost=0
  const open=new Frontier()
  open.push(start)
  while (open.heap.length) {
    const {cost,vertex}=open.pop()
    if (cost!==vertex.cost) continue
    for (const link of vertex.links) {
      const {to,distance}=link
      const facing=((to.x-vertex.x)*Math.sin(heading)-(to.z-vertex.z)*Math.cos(heading))/distance
      const next=cost+link.weight+(vertex===start && facing<-.62?64:0)
      if (to.cost<=next) continue
      to.cost=next
      to.previous=link
      open.push(to)
    }
  }
}

function node(p:Point,s:number,h:RoadHit):RoutePoint {
  const { layer, roadClass:kind, name, nameEn }=h.line
  const axis=h.crossing
  const y=roadSurfaceY(kind,layer)+(axis?.gate?marinHeight(axis,p.x,p.z,true):axis?.bay?bayHeight(axis,p.x,p.z,true):elevated(axis,p.x,p.z))
  return {x:p.x,z:p.z,s,key:h.key,layer,kind,name,nameEn,width:h.width,y,...((axis?.bay||axis?.gate)&&{absolute:true}),...(axis?.shuto==='main'&&{expressLane:true})}
}

function trace(target:Target):Route|undefined {
  const path:RoutePoint[]=[]
  let v=target.from
  const final=gap(v,target.point)
  if (final>.02) path.push(node(target.point,0,target.hit))
  else if (!v.previous) return
  path.push(node(v,0,final>.02?target.hit:v.previous!.hit))
  while (v.previous) {
    const via=v.previous
    v=via.from
    path.push(node(v,0,via.hit))
  }
  path.reverse()
  for (let i=1;i<path.length;i++) path[i].s=path[i-1].s+gap(path[i-1],path[i])
  return {path,length:path[path.length-1].s}
}

/** A bounded, single-source, directed shortest-path search. It exists only
 * while choosing destinations or rerouting. Returned paths hold no tiles. */
export class RoadGraph {
  private readonly cells=new Map<number, Way[]>()
  private readonly ways:Way[]=[]
  constructor(hits:readonly RoadHit[], source:Anchor, heading:number, startKey?:string) {
    let closest: Way|undefined, best=Infinity
    for (const hit of hits) {
      if (hit.line.access==='no'||hit.line.access==='private'||hit.length<=.001) continue
      const w={hit,cuts:[]} as Way
      cut(w,0);cut(w,hit.length)
      this.ways.push(w)
      const visited=new Set<Way>()
      const loX=Math.min(hit.ax,hit.bx)-join, hiX=Math.max(hit.ax,hit.bx)+join
      const loZ=Math.min(hit.az,hit.bz)-join, hiZ=Math.max(hit.az,hit.bz)+join
      for (let z=Math.floor(loZ/cell);z<=Math.floor(hiZ/cell);z++) {
        for (let x=Math.floor(loX/cell);x<=Math.floor(hiX/cell);x++) {
          const code=x+z*65536
          const bin=this.cells.get(code)
          if (!bin) { this.cells.set(code,[w]);continue }
          for (const k of bin) {
            if (visited.has(k)) continue
            visited.add(k)
            if (Math.min(k.hit.ax,k.hit.bx)>hiX || Math.max(k.hit.ax,k.hit.bx)<loX ||
                Math.min(k.hit.az,k.hit.bz)>hiZ || Math.max(k.hit.az,k.hit.bz)<loZ) continue
            split(k,w)
          }
          bin.push(w)
        }
      }
      if (source.layer!==undefined && hit.line.layer!==source.layer) continue
      const d=gap(at(hit,project(hit,source)),source)
      const score=hit.key===startKey && d<15 ? -1 : d
      if (score<best) { closest=w;best=score }
    }
    if (!closest || best>28) return
    const origin=cut(closest,project(closest.hit,source))
    for (const way of this.ways) compile(way)
    explore(root(origin),heading)
  }

  /** Project onto the receiving *link*, not the nearest node. A shop
   * mid-block must not send a driver to the far end of that block. */
  to(goal:Anchor,radius=36) {
    let best: Target|undefined
    const seen=new Set<Way>()
    const steps=Math.ceil(radius/cell)
    for (let dz=-steps;dz<=steps;dz++) for (let dx=-steps;dx<=steps;dx++) {
      const bin=this.cells.get(bucket(goal.x+dx*cell,goal.z+dz*cell))
      if (!bin) continue
      for (const way of bin) {
        if (seen.has(way)) continue
        seen.add(way)
        const {hit,cuts}=way
        if (goal.layer!==undefined && hit.line.layer!==goal.layer) continue
        const d=project(hit,goal), point=at(hit,d), away=gap(point,goal)
        if (away>radius) continue
        const bias=goal.layer===undefined ? Math.min(18,Math.abs(hit.line.layer)*6)+(hit.line.brunnel?8:0) : 0
        const consider=(from:Vertex) => {
          if (!Number.isFinite(from.cost)) return
          const score=away+bias+.006*(from.cost+gap(from,point)*weight(hit.line))
          if (!best || score<best.score) best={from,point,hit,score}
        }
        for (let i=1;i<cuts.length;i++) {
          const prev=cuts[i-1], next=cuts[i]
          if (d<prev.d-.001 || d>next.d+.001) continue
          if (hit.line.oneWay!==-1 || d-prev.d<.001) consider(prev.v)
          if (hit.line.oneWay!==1 || next.d-d<.001) consider(next.v)
        }
      }
    }
    if (best) return trace(best)
  }

  /** Mock cities and sparse real tile windows can have no POIs. Use
   * reachable street locations in that case, never a fabricated business. */
  samples() {
    const samples: Route[]=[]
    const occupied=new Set<number>()
    for (const w of this.ways) {
      if (w.hit.line.roadClass==='service' && w.hit.width<3.6) continue
      for (const {v} of w.cuts) {
        if (!v.previous || v.cost<40 || v.cost>1600) continue
        const key=bucket(v.x,v.z)
        if (occupied.has(key)) continue
        occupied.add(key)
        const route=trace({point:v,from:v,hit:v.previous.hit,score:0})
        if (route) samples.push(route)
      }
    }
    return samples
  }
}
