import records from '../data/norway/fv64.bin?url&inline'
import { step,spans,starts } from '../data/norway/alignment.json'
import { widths,limits,markings } from '../data/norway/pavement.json'
import { LocalFrame } from '../core/geo'
import { roadSurfaceY } from './roadSurface'
import type { TileId,RoadLine } from './types'

const {lon,lat}=starts.atlantic
const reference=new LocalFrame(lon,lat)
const datum=roadSurfaceY('primary',0)
const sat=(t:number)=>Math.max(0,Math.min(1,t))
const key=(i:number,j:number)=>i*2048+j
const cell=18
export {spans,starts}
export function strait(station:number){return spans.find(b=>b.start<=station&&b.end>=station)}
export function coastChart(frame:LocalFrame){
  return {...frame.toLocal(lon,lat),scale:frame.tileSize(0)/reference.tileSize(0)}
}
function interval(table:number[][],s:number){
  let i=0
  while(i<table.length-1&&table[i+1][0]<=s)i++
  return i
}
export function speedLimit(s:number){return limits[interval(limits,s)][1]}
export function paintType(s:number){return markings[interval(markings,s)][1]}
function widthAt(s:number){
  const i=interval(widths,s),a=widths[i],b=widths[i+1]
  const w=b?a[1]+(b[1]-a[1])*sat((s-a[0])/(b[0]-a[0])):a[1]
  // Interpolate from the measured wearing course into the narrower
  // opening between the concrete kerbs at each abutment.
  for(const span of spans){
    const blend=sat(Math.min(s-span.start+16,span.end+16-s)/16)
    if(blend>0)return w+(Math.min(w,span.width-.69)-w)*blend
  }
  return w
}

export interface Section {
  x:number;y:number;z:number;s:number;tx:number;tz:number
  width:number;slope:number;bank:number
}

/** Chainage in the Norwegian road reference system increases to the east.
 * It differs slightly from horizontal Web Mercator distance. Never use it
 * as the odometer. A signed transverse metre is positive to the right. */
class CoastRoad {
  readonly rows:Section[]=[]
  readonly end:number
  readonly length:number
  private readonly cells=new Map<number,number[]>()
  constructor(){
    const bytes=Uint8Array.from(atob(records.slice(records.indexOf(',')+1)),c=>c.charCodeAt(0))
    const v=new DataView(bytes.buffer)
    if(v.byteLength!==26320)throw Error('Incomplete FV64 profile')
    let x=v.getInt32(0,true),z=v.getInt32(4,true),length=0
    const rows=this.rows
    for(let offset=8;offset<v.byteLength;offset+=8){
      const dx=v.getInt16(offset,true),dz=v.getInt16(offset+2,true),s=step*rows.length
      x+=dx;z+=dz;length+=Math.hypot(dx,dz)
      rows.push({s,x:x*.001,z:z*.001,y:v.getInt16(offset+4,true)*.001,bank:v.getInt16(offset+6,true)*.0001,
        slope:0,tx:0,tz:0,width:widthAt(s)})
    }
    this.end=rows[rows.length-1].s
    this.length=length*.001
    for(let i=0;i<rows.length;i++){
      const a=rows[i-1]??rows[i],b=rows[i+1]??rows[i],p=rows[i]
      const d=Math.hypot(b.x-a.x,b.z-a.z)
      p.tx=(b.x-a.x)/d
      p.tz=(b.z-a.z)/d
      p.slope=(b.y-a.y)/d
      if(i+1===rows.length)break
      const u=Math.floor(p.x/cell),v=Math.floor(p.z/cell)
      for(let di=-1;di<=1;di++)for(let dj=-1;dj<=1;dj++){
        const k=key(u+di,v+dj)
        let list=this.cells.get(k)
        if(!list)this.cells.set(k,list=[])
        list.push(i)
      }
    }
  }
  at(metres:number,side=0,rise=0):Section {
    const s=Math.min(this.end,Math.max(0,metres)),i=Math.floor(s/step)
    const a=this.rows[i],b=this.rows[i+1]??a
    const t=(s-a.s)/step,u=1-t
    const tx=a.tx*u+b.tx*t,tz=a.tz*u+b.tz*t,bank=a.bank*u+b.bank*t
    return {s,tx,tz,bank,slope:a.slope*u+b.slope*t,width:a.width*u+b.width*t,
      x:a.x*u+b.x*t-tz*side,z:a.z*u+b.z*t+tx*side,y:a.y*u+b.y*t+side*bank+rise}
  }
  near(x:number,z:number){
    const list=this.cells.get(key(Math.floor(x/cell),Math.floor(z/cell)))
    if(!list)return
    let i=-1,best=Infinity,f=0
    for(let j=0;j<list.length;j++){
      const k=list[j],a=this.rows[k],b=this.rows[k+1]
      const dx=b.x-a.x,dz=b.z-a.z,px=x-a.x,pz=z-a.z
      const t=sat((dx*px+dz*pz)/(dx*dx+dz*dz))
      const rx=px-dx*t,rz=pz-dz*t,r=rx*rx+rz*rz
      if(r<best){i=k;best=r;f=t}
    }
    if(i<0||best>cell*cell)return
    const a=this.rows[i],b=this.rows[i+1]
    const d0=(x-a.x)*a.tx+(z-a.z)*a.tz,d1=(b.x-x)*b.tx+(b.z-z)*b.tz
    const t=d0+d1>.001?sat(d0/(d0+d1)):f,u=1-t
    const tx=a.tx*u+b.tx*t,tz=a.tz*u+b.tz*t
    const side=((z-a.z*u-b.z*t)*tx-(x-a.x*u-b.x*t)*tz)/(tx*tx+tz*tz)
    return {s:a.s+t*step,side,distance:Math.sqrt(best),y:a.y*u+b.y*t+side*(a.bank*u+b.bank*t)}
  }
}
let route:CoastRoad|undefined
export function fv64(){return route??=new CoastRoad()}

export class CoastFrame {
  readonly pose:ReturnType<typeof coastChart>
  constructor(frame:LocalFrame){this.pose=coastChart(frame)}
  near(x:number,z:number){
    const p=this.pose
    return fv64().near((x-p.x)/p.scale,(z-p.z)/p.scale)
  }
  elevation(x:number,z:number){return (this.near(x,z)?.y??0)-datum}
  position(s:number,side=0,rise=0){
    const p=fv64().at(s,side,rise),pose=this.pose
    return {...p,x:pose.x+p.x*pose.scale,z:pose.z+p.z*pose.scale}
  }
}

export function roadChart(tile:TileId){
  return {...reference.tileTransform(tile),size:reference.tileSize(tile.z)}
}

/** Clip the logical road exactly at tile seams. Render each 2.5 m strip
 * whole, from the tile owning its midpoint. The same function supplies
 * the driving index, worker, guidance graph and offscreen route planner. */
export function roadSections(tile:TileId,emit?:(a:Section,b:Section)=>void){
  const {x,z,size,scale}=roadChart(tile),rows=fv64().rows
  const lines:RoadLine[]=[]
  if(x>3550||x+size< -3420||z>1580||z+size< -500)return lines
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i]
    const ax=a.x-x,az=a.z-z,bx=b.x-x,bz=b.z-z
    if(Math.max(ax,bx)<0||Math.min(ax,bx)>=size||Math.max(az,bz)<0||Math.min(az,bz)>=size)continue
    const dx=bx-ax,dz=bz-az
    let t0=0,t1=1
    if(dx){t0=Math.max(t0,((dx>0?0:size)-ax)/dx);t1=Math.min(t1,((dx>0?size:0)-ax)/dx)}
    if(dz){t0=Math.max(t0,((dz>0?0:size)-az)/dz);t1=Math.min(t1,((dz>0?size:0)-az)/dz)}
    if(t1-t0<1e-6)continue
    const bridge=strait(.5*(a.s+b.s))
    lines.push({id:'FV64/'+i,name:bridge?.name??'Atlanterhavsvegen',roadClass:'primary',oneWay:0,
      brunnel:bridge?'bridge':'',access:'designated',layer:0,width:(a.width+b.width)*.5/scale,
      startNode:t0===0,endNode:t1===1,
      points:new Float32Array([(ax+t0*dx)/scale,(az+t0*dz)/scale,(ax+t1*dx)/scale,(az+t1*dz)/scale])})
    if(emit&&ax+bx>=0&&az+bz>=0&&ax+bx<2*size&&az+bz<2*size)emit(a,b)
  }
  return lines
}

export function coastItinerary(){
  const tiles=new Map<number,TileId>()
  for(const row of fv64().rows){
    const tile=reference.tileAt(row.x,row.z)
    tiles.set(tile.x*32768+tile.y,tile)
  }
  // Include both neighbours at a tile corner. A very short clipped
  // segment can lie in a cell that contains neither original endpoint.
  const parts=[]
  for(const id of [...tiles.values()]){
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const x=id.x+i,y=id.y+j
      tiles.set(x*32768+y,{x,y,z:15})
    }
  }
  for(const tile of tiles.values()){
    const lines=roadSections(tile)
    if(lines.length)parts.push({tile,lines})
  }
  return parts
}
