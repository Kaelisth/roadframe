import type { RoadClass, RoadLine, TileData, TileId } from './types'

/** Sides of the receiving grid tile, clockwise from the west. Distances
 * are fractions of a tile so a north/south change in Mercator scale does
 * not change the width or offset of a road at the seam. */
export type Edge = 0|1|2|3
export interface Outlet {
  fraction:number
  dx:number;dz:number
  width:number
  roadClass:RoadClass
  layer:number
  brunnel:RoadLine['brunnel']
  oneWay:-1|0|1
}
/** Neighbouring road footprints in the receiving tile's unit square.
 * They can occupy the first metres of a block even if the centreline
 * never leaves the adjacent tile. These are scenery exclusions only. */
type Shoulder = [ax:number,az:number,bx:number,bz:number,radius:number]
export interface Front {
  side:Edge
  /** Relative source slot when the cut lands on a corner shared by four tiles. */
  corner?:4|5|6|7
  entries:Outlet[]
  shoulders?:Shoulder[]
  bufferOnly?:boolean
}

// Neighbour relative to the receiving tile. Diagonals run NW, NE, SE, SW.
const directions=[[-1,0],[0,-1],[1,0],[0,1],[-1,-1],[1,-1],[1,1],[-1,1]]
const ports=new WeakMap<TileData,Front[]>()

/** Only public ways clipped by the display tile can leave a snapshot.
 * Never extend a real end node, private access or a measured bridge
 * profile. Ordinary OSM layer tags are retained up to the exit node. */
export function outlets(data:TileData,span:number){
  const cached=ports.get(data)
  if(cached)return cached
  const grid=data.source==='mock'
  const fronts:Front[]=directions.map(([,dz],i)=>i<4
    ? {side:i as Edge,entries:[],bufferOnly:grid||undefined}
    : {side:dz<0?1:3,corner:i as 4|5|6|7,entries:[],bufferOnly:grid||undefined})
  for(const line of data.centerlines){
    if(line.access==='no'||line.access==='private')continue
    // Plain grid streets are regenerated identically across tiles. Only
    // the connectors to a survey can project a new shoulder next door.
    if(grid&&!line.gridLink)continue
    const p=line.points
    if(p.length<4)continue
    const pad=line.width*.5+.85
    for(let j=2;j<p.length;j+=2){
      const ax=p[j-2],az=p[j-1],bx=p[j],bz=p[j+1]
      const add=(side:number)=>{
        const [dx,dz]=directions[side]
        const rows=fronts[side].shoulders??=[]
        rows.push([dx+ax/span,dz+az/span,dx+bx/span,dz+bz/span,pad/span])
      }
      const east=Math.max(ax,bx)>span-pad,west=Math.min(ax,bx)<pad
      const south=Math.max(az,bz)>span-pad,north=Math.min(az,bz)<pad
      if(east)add(0)
      if(south)add(1)
      if(west)add(2)
      if(north)add(3)
      if(east&&south)add(4)
      if(west&&south)add(5)
      if(west&&north)add(6)
      if(east&&north)add(7)
    }
    if(grid||line.crossing)continue
    for(const start of [true,false]){
      if((start?line.startNode:line.endNode)!==false)continue
      const i=start?0:p.length-2,j=start?2:p.length-4
      const x=p[i],z=p[i+1],a=x-p[j],b=z-p[j+1]
      const length=Math.hypot(a,b)
      if(length<.001)continue
      const dx=a/length,dz=b/length
      // A line through a tile corner leaves both axes at once. Giving
      // it to the south/east neighbour can turn the first metre back on
      // itself, breaking the tangent match and introducing a false end.
      const east=x>=span-.002&&dx>0,west=x<=.002&&dx<0
      const south=z>=span-.002&&dz>0,north=z<=.002&&dz<0
      const corner=south?(east?4:west?5:-1):north?(east?7:west?6:-1):-1
      // The endpoint is already known to be clipped. A shallow angle
      // still crosses the boundary (e.g. 1 vector unit in 128). Only a
      // tangent with zero outward component stays on the same side.
      const side=east?0:south?1:west?2:north?3:-1
      const slot=corner>=0?corner:side
      if(slot<0)continue
      const fraction=corner>=0?(east?0:1):(side%2?x:z)/span
      const entries=fronts[slot].entries
      if(entries.some(q=>q.layer===line.layer&&Math.abs(q.fraction-fraction)*span<.15&&q.dx*dx+q.dz*dz>.998))continue
      entries.push({fraction,dx,dz,width:line.width/span,roadClass:line.roadClass,layer:line.layer,brunnel:line.brunnel,
        oneWay:(start?-line.oneWay:line.oneWay) as Outlet['oneWay']})
    }
  }
  ports.set(data,fronts)
  return fronts
}

/** A small immutable snapshot, never a reference to an adjacent tile's
 * meshes. Retain the last known boundary when its neighbour leaves the
 * cache, so turning round on a grid street cannot make the link vanish. */
export function boundaries(id:TileId,read:(tile:TileId)=>TileData|undefined,
  size:(tile:TileId)=>number,prior:Front[]=[]){
  const result:Front[]=[],n=2**id.z
  for(let side=0;side<directions.length;side++){
    const [dx,dz]=directions[side]
    const neighbor=read({z:id.z,x:(id.x+dx+n)%n,y:id.y+dz})
    const edge=!neighbor?prior.find(s=>(s.corner??s.side)===side):outlets(neighbor,size(neighbor.id))[side]
    if(edge&&(!edge.corner&&!edge.bufferOnly||edge.entries.length||edge.shoulders?.length))result.push(edge)
  }
  // A live refresh with identical geometry needs no new grid or GPU upload.
  if(prior.length===result.length&&prior.every((item,i)=>item===result[i]||
    JSON.stringify(item)===JSON.stringify(result[i])))return prior
  return result
}
