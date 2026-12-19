import type { RoadOptions } from './geometry'
import type { Point } from './clipping'

/** In the parent tile's own metres, before clipping or overzoom. */
export type Carriageway = { path: Point[]; road: RoadOptions }
type Axis = { a: Point; tx: number; tz: number; length: number }
type Port = { edge: number; along: number; tx: number; tz: number }

function describe({ path, road }: Carriageway) {
  let left=Infinity, top=Infinity, right=-Infinity, bottom=-Infinity, length=0
  const axes:Axis[]=[]
  for (let i=0;i<path.length;i++) {
    const b=path[i]
    left=Math.min(left,b.x);right=Math.max(right,b.x)
    top=Math.min(top,b.z);bottom=Math.max(bottom,b.z)
    if(i===0)continue
    const a=path[i-1], dx=b.x-a.x, dz=b.z-a.z, d=Math.hypot(dx,dz)
    if (d<.01)continue
    axes.push({a,tx:dx/d,tz:dz/d,length:d})
    length+=d
  }
  return {road,axes,left,top,right,bottom,length}
}
type Path = ReturnType<typeof describe>

function pointAt(path:Path,s:number) {
  for(const {a,tx,tz,length} of path.axes){
    if(s<=length)return {x:a.x+s*tx,z:a.z+s*tz}
    s-=length
  }
}

/** At a native cut the two encoders can include very different lengths
 * of the same road. Measure the tangent using ONLY the strip of buffered
 * points visible in both. Reject corners, multiple exits and grazing cuts. */
function port(path:Path,span:number):Port|undefined {
  let offset=0, found:Port|undefined
  for(const s of path.axes){
    for(let edge=0;edge<4;edge++){
      const horizontal=edge>=2
      const normal=horizontal?s.tz:s.tx
      if(!normal)continue
      const d=(span*(edge%2)-(horizontal?s.a.z:s.a.x))/normal
      if(d<0||d>=s.length)continue
      const along=horizontal?s.a.x+s.tx*d:s.a.z+s.tz*d
      if(along<0||along>span)continue
      if(found||Math.min(along,span-along)<40)return
      const mid=offset+d, run=Math.min(mid,path.length-mid,17)
      if(run<12)return
      const a=pointAt(path,mid-run),b=pointAt(path,mid+run)
      if(!a||!b)return
      const len=Math.hypot(b.x-a.x,b.z-a.z)
      if(len<1.95*run)return
      const k=(path.road.oneWay??0)/len
      found={edge,along,tx:(b.x-a.x)*k,tz:(b.z-a.z)*k}
    }
    offset+=s.length
  }
  return found
}

function atSeam(a:Port,b:Port,width:number){
  if(a.edge!==b.edge||a.tx*b.tx+a.tz*b.tz>-.98)return 0
  const normal=Math.abs(a.edge>=2?a.tz-b.tz:a.tx-b.tx)*.5
  if(normal<.65)return 0
  const gap=normal*Math.abs(a.along-b.along)
  return gap>=7.15&&gap<=width+.4?gap:0
}

/** Away from cuts require sustained parallel travel in opposite directions
 * along BOTH traces. Don't infer a divider from a flare at a fork. */
function spacing(from:Path,to:Path) {
  let length=0, side=0, narrow=Infinity
  const flow=(from.road.oneWay??0)*(to.road.oneWay??0)
  for(const a of from.axes){
    const count=Math.ceil(a.length/8)
    for(let i=0;i<count;i++){
      const d=a.length*(i+.5)/count
      const x=a.a.x+a.tx*d,z=a.a.z+a.tz*d
      let best=Infinity
      for(const b of to.axes){
        if ((a.tx*b.tx+a.tz*b.tz)*flow>-.985)continue
        const dx=x-b.a.x,dz=z-b.a.z, u=dx*b.tx+dz*b.tz
        if(u<0||u>b.length)continue
        const offset=dz*b.tx-dx*b.tz
        if(Math.abs(offset)<Math.abs(best))best=offset
      }
      if(!Number.isFinite(best))continue
      const gap=Math.abs(best)
      if(gap<7.15||side*best<0)return 0
      if(gap>from.road.width+.4)continue
      side=best
      narrow=Math.min(narrow,gap)
      length+=a.length/count
    }
  }
  return length>=.8*from.length?narrow:0
}

/** One default full-width strip per direction can erase all the markings
 * and put the player in BOTH lanes at once. Keep the original axes, ids
 * and nodes. Only unmeasured one-way urban arterials are eligible. */
export function fitCarriageways(ways:Carriageway[],span:number) {
  const paths=ways.map(describe).filter(p=>p.length>=24).map(p=>{
    const cut=p.left<=0||p.top<=0||p.right>=span||p.bottom>=span
    return {...p,cut,port:cut?port(p,span):undefined}
  }).sort((a,b)=>a.left-b.left)
  for(let i=0;i<paths.length;i++){
    const a=paths[i],reach=a.road.width+.4
    for(let j=i+1;j<paths.length;j++){
      const b=paths[j]
      if(b.left>a.right+reach)break
      if(a.bottom+reach<b.top||b.bottom+reach<a.top||a.road.class!==b.road.class||
         a.road.name&&b.road.name&&a.road.name!==b.road.name)continue
      let gap=0
      if(a.cut||b.cut){
        if(a.port&&b.port)gap=atSeam(a.port,b.port,a.road.width)
      }else if(a.length>=40&&b.length>=40){
        const first=spacing(a,b)
        if(first)gap=Math.min(first,spacing(b,a))
      }
      if(!gap)continue
      // Reserve room for both kerbs. A short sample at a native seam
      // is insufficient evidence to add a third lane.
      const width=gap>=11.3&&!a.cut?10.5:gap>=8.05?7.25:6.34
      for(const p of [a,b])p.road.dividedWidth=Math.min(width,p.road.dividedWidth??p.road.width)
    }
  }
}
