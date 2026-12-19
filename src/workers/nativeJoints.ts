import type { RoadOptions } from './geometry'

interface XY { x: number; y: number }
type End = 'startNode' | 'endNode'
interface Witness {
  way: RoadOptions
  end: End
  dx: number
  dy: number
  intoTile: number
  flow: number
}

/** The end of a raw MVT feature on the extent line is ambiguous. A
 * buffered tile sometimes contains BOTH ways meeting at the node, one
 * entirely beyond the visible edge. That is enough evidence to recover a
 * real portal. A cut, even one touching an unrelated overpass, is not. */
export class NativeJoints {
  private readonly ends = new Map<string, Witness[]>()

  observe(way: RoadOptions, points: readonly XY[], extent: number) {
    this.record(way,'startNode',points[0],points[1],extent)
    this.record(way,'endNode',points[points.length-1],points[points.length-2],extent)
  }

  private record(way: RoadOptions, end: End, p: XY, q: XY, n: number) {
    const {x,y}=p
    way[end]=x>0&&y>0&&x<n&&y<n
    if(way[end])return
    const edgeX=(x===0||x===n)&&y>0&&y<n
    const edgeY=(y===0||y===n)&&x>0&&x<n
    if(!edgeX&&!edgeY)return
    const length=Math.hypot(q.x-x,q.y-y)
    if(length<1)return
    const dx=(q.x-x)/length,dy=(q.y-y)/length
    const intoTile=edgeX?(x===0?dx:-dx):(y===0?dy:-dy)
    if(Math.abs(intoTile)<.05)return
    const key=x+'/'+y,entries=this.ends.get(key)??[]
    entries.push({way,end,dx,dy,intoTile,flow:(way.oneWay??0)*(end==='startNode'?1:-1)})
    this.ends.set(key,entries)
  }

  resolve() {
    for(const entries of this.ends.values()){
      // Conservative in the presence of a third arm or duplicate features.
      if(entries.length!==2)continue
      const [a,b]=entries,u=a.way,v=b.way
      if(u.class!==v.class||u.layer===v.layer||a.intoTile*b.intoTile>=0)continue
      if(!!(u.tunnel||u.bridge)===!!(v.tunnel||v.bridge))continue
      if(a.flow!==-b.flow||a.dx*b.dx+a.dy*b.dy>-.94)continue
      u[a.end]=true
      v[b.end]=true
    }
  }
}
