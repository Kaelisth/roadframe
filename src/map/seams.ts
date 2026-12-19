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
export interface Front { side:Edge; entries:Outlet[] }

const directions=[[-1,0],[0,-1],[1,0],[0,1]]
const ports=new WeakMap<TileData,Front[]>()

/** Only public ways clipped by the display tile can leave a snapshot.
 * Never extend a real end node, private access or a measured bridge
 * profile. Ordinary OSM layer tags are retained up to the exit node. */
export function outlets(data:TileData,span:number){
  const cached=ports.get(data)
  if(cached)return cached
  const fronts:Front[]=directions.map((_,i)=>({side:i as Edge,entries:[]}))
  for(const line of data.centerlines){
    if(line.crossing||line.access==='no'||line.access==='private')continue
    const p=line.points
    if(p.length<4)continue
    for(const start of [true,false]){
      if((start?line.startNode:line.endNode)!==false)continue
      const i=start?0:p.length-2,j=start?2:p.length-4
      const x=p[i],z=p[i+1],a=x-p[j],b=z-p[j+1]
      const length=Math.hypot(a,b)
      if(length<.001)continue
      const dx=a/length,dz=b/length
      const side=x>=span-.002&&dx>.015?0:z>=span-.002&&dz>.015?1:x<=.002&&dx<-.015?2:z<=.002&&dz<-.015?3:-1
      if(side<0)continue
      const fraction=(side%2?x:z)/span
      const entries=fronts[side].entries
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
  for(let side=0;side<4;side++){
    const [dx,dz]=directions[side]
    const neighbor=read({z:id.z,x:(id.x+dx+n)%n,y:id.y+dz})
    const edge=!neighbor?prior.find(s=>s.side===side):neighbor.source==='mock'?undefined:
      outlets(neighbor,size(neighbor.id))[side]
    if(edge)result.push(edge)
  }
  // A live refresh with identical geometry needs no new grid or GPU upload.
  if(prior.length===result.length&&prior.every((item,i)=>item===result[i]||
    JSON.stringify(item)===JSON.stringify(result[i])))return prior
  return result
}
