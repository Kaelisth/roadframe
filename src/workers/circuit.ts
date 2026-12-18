import { expressTile } from './expressTile'
import { LocalFrame } from '../core/geo'
import { circuit,marina,streetAt,tunnelEntry,tunnelExit,type Section } from '../map/harbour'
import type { TileData,TileJob } from '../map/types'

const reference=new LocalFrame(marina.lon,marina.lat)

/** Assign render strips to the cell containing their midpoint. Keep each
 * full-width quad intact, with the same hem on the next strip. The road
 * index still receives exact tile-clipped centreline segments. */
export function circuitTile(job:TileJob):TileData {
  if(job.circuit&&job.circuit!=='monaco')return expressTile(job,job.circuit)
  const tile:TileData={id:job.id,source:'archive',centerlines:[],meshes:{}}
  const {x,z,scale}=reference.tileTransform(job.id)
  const span=job.size*scale
  if(x>755||z>314||x+span< -19||z+span< -694)return tile
  const lap=circuit(),rows=lap.rows
  const v:number[]=[],n:number[]=[],uv:number[]=[],info:number[]=[],index:number[]=[],c:number[]=[]
  function rubber(s:number) {
    let angle=0
    for(let k=-4;k<=4;k++)angle+=lap.at(s+k*5).bend*(5-Math.abs(k))
    const before=lap.at(s-38),after=lap.at(s+38)
    return .432*Math.tanh(2.13*angle-8.1*(before.bend+after.bend))
  }
  function hem(a:Section,station:number) {
    const path=rubber(a.s)
    const width=a.width,len=Math.sqrt(1+a.slope*a.slope)
    const dx=-a.slope*a.tx/len,dz=-a.slope*a.tz/len
    // The racing surface is wider than the legal centre corridor. The
    // painted concrete shoulder drains beneath the barrier at either side.
    for(const side of [-1,1]){
      const across=side*(width*.5+.9)
      v.push((a.x-x-across*a.tz)/scale,a.y,(a.z-z+across*a.tx)/scale)
      n.push(Math.round(127*dx),Math.round(127/len),Math.round(127*dz))
      uv.push(width*.5+across,station)
      info.push(width,55,path)
      c.push(37,40,45)
    }
  }
  for(let i=0;i<rows.length;i++){
    const a=rows[i],b=rows[(i+1)%rows.length]
    const ax=a.x-x,az=a.z-z,bx=b.x-x,bz=b.z-z
    if(Math.max(ax,bx)<0||Math.min(ax,bx)>=span||Math.max(az,bz)<0||Math.min(az,bz)>=span)continue
    const dx=bx-ax,dz=bz-az
    let t0=0,t1=1
    if(dx){t0=Math.max(t0,((dx>0?0:span)-ax)/dx);t1=Math.min(t1,((dx>0?span:0)-ax)/dx)}
    if(dz){t0=Math.max(t0,((dz>0?0:span)-az)/dz);t1=Math.min(t1,((dz>0?span:0)-az)/dz)}
    if(t1-t0<1e-6)continue
    const next=b.s||lap.length
    const s=(a.s+next)*.5
    const height=s>tunnelEntry&&s<tunnelExit
    tile.centerlines.push({
      id:'MC/'+i,roadClass:'primary',access:'designated',layer:0,oneWay:1,brunnel:height?'tunnel':'',
      startNode:t0===0,endNode:t1===1,name:streetAt(s),width:(a.width+b.width)*.5/scale,
      points:new Float32Array([(ax+t0*dx)/scale,(az+t0*dz)/scale,(ax+t1*dx)/scale,(az+t1*dz)/scale]),
    })
    if(job.planOnly||ax+bx<0||ax+bx>=span*2||az+bz<0||az+bz>=span*2)continue
    const j=v.length/3
    hem(a,a.s);hem(b,next)
    index.push(j,j+1,j+2,j+2,j+1,j+3)
  }
  if(index.length)tile.meshes.roads={
    positions:Float32Array.from(v),indices:Uint32Array.from(index),colors:Uint8Array.from(c),
    normals:Int8Array.from(n),roadInfo:Float32Array.from(info),uvs:Float32Array.from(uv),
  }
  return tile
}
