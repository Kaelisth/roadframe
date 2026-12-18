import { spans,paintType,roadChart,roadSections,type Section } from '../map/fv64'
import type { TileJob,TileData } from '../map/types'

// Two expansion joints per NVDB bridge. Send the offset in metres
// from each station rather than searching 14 chainages for every pixel.
const joints=spans.flatMap(b=>[b.start,b.end])

/** Keep road markings in engineering metres as the z15 scale changes.
 * The shader reads the five NVDB paint types from an unused lane tag. */
export function coastTile(job:TileJob):TileData {
  const {x,z,scale}=roadChart(job.id)
  const v:number[]=[],n:number[]=[],uv:number[]=[],tags:number[]=[],idx:number[]=[],c:number[]=[]
  function hem(a:Section,kind:number,joint?:number) {
    const {tx,tz,slope,bank,width}=a
    const dx=-slope*tx+bank*tz,dz=-slope*tz-bank*tx,unit=1/Math.hypot(dx,1,dz)
    for(const side of [-1,1]){
      const across=side*(width*.5+.34)
      v.push((a.x-x-across*tz)/scale,a.y+across*bank,(a.z-z+across*tx)/scale)
      n.push(unit*dx,unit,unit*dz)
      uv.push(across+width*.5,a.s)
      tags.push(width,10+kind,joint===undefined?6:a.s-joint)
      c.push(44,45,46)
    }
  }
  function strip(a:Section,b:Section){
    const j=v.length/3,kind=paintType((a.s+b.s)*.5)
    const joint=joints.find(s=>s>a.s-1&&s<b.s+1)
    hem(a,kind,joint);hem(b,kind,joint)
    idx.push(j,j+1,j+2,j+2,j+1,j+3)
  }
  const centerlines=roadSections(job.id,job.planOnly?undefined:strip)
  const out:TileData={id:job.id,source:'archive',centerlines,meshes:{}}
  if(idx.length)out.meshes.roads={positions:Float32Array.from(v),indices:Uint32Array.from(idx),
    normals:Float32Array.from(n),colors:Uint8Array.from(c),uvs:Float32Array.from(uv),roadInfo:Float32Array.from(tags)}
  return out
}
