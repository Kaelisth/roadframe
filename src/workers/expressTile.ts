import type { BayCircuit } from '../core/cities'
import { circuitPair,routeName,tokyoBay,type RibbonRow } from '../map/daiba'
import { roadSurfaceY } from '../map/roadSurface'
import type { TileData,TileJob } from '../map/types'

/** The two events share one set of render strips. Only the chosen
 * course goes to the collision index. This also keeps the overhead
 * road from winning a nearest-centreline query under the spiral. */
export function expressTile(job:TileJob,event:BayCircuit):TileData {
  const data:TileData={id:job.id,source:'archive',centerlines:[],meshes:{}}
  const {x,z,scale}=tokyoBay.tileTransform(job.id)
  const size=job.size*scale
  if(x>3080||x+size< -1220||z>600||z+size< -3100)return data
  const v:number[]=[],norm:number[]=[],color:number[]=[],info:number[]=[],uv:number[]=[],idx:number[]=[]
  const roads=circuitPair()
  function hem(a:RibbonRow,s:number){
    const k=Math.sqrt(1+a.slope*a.slope)
    for(const side of [-1,1]){
      const d=side*(a.width*.5+.22)
      v.push((a.x-d*a.tz-x)/scale,a.y,(a.z+d*a.tx-z)/scale)
      norm.push(Math.round(-127*a.slope*a.tx/k),Math.round(127/k),Math.round(-127*a.slope*a.tz/k))
      color.push(41,43,47)
      info.push(a.width,74,a.covered*.4)
      uv.push(a.width*.5+d,s)
    }
  }
  for(const name of ['rainbow','shibaura'] as const){
    if(job.planOnly&&event!==name)continue
    const course=roads[name],rows=course.rows,n=rows.length
    const high=name==='rainbow',layer=high?4:2
    const roadClass=high?'motorway':'tertiary',bias=roadSurfaceY(roadClass,layer)
    const shift=rows[course.grid].s
    for(let i=0;i<n;i++){
      const a=rows[i],b=rows[(i+1)%n]
      const ax=a.x-x,az=a.z-z,bx=b.x-x,bz=b.z-z
      if(Math.max(ax,bx)<0||Math.min(ax,bx)>=size||Math.max(az,bz)<0||Math.min(az,bz)>=size)continue
      // Ownership is per chord midpoint, so no width seams or T-junctions.
      if(!job.planOnly&&ax+bx>=0&&ax+bx<size*2&&az+bz>=0&&az+bz<size*2){
        const j=v.length/3
        hem(a,a.s-shift);hem(b,(b.s||course.length)-shift)
        idx.push(j,j+1,j+2,j+2,j+1,j+3)
      }
      if(event!==name)continue
      const dx=bx-ax,dz=bz-az
      let lo=0,hi=1
      if(dx){lo=Math.max(lo,((dx>0?0:size)-ax)/dx);hi=Math.min(hi,((dx>0?size:0)-ax)/dx)}
      if(dz){lo=Math.max(lo,((dz>0?0:size)-az)/dz);hi=Math.min(hi,((dz>0?size:0)-az)/dz)}
      if(hi-lo<1e-6)continue
      const d=dx*dx+dz*dz
      data.centerlines.push({id:name+'/'+i,roadClass,layer,access:'designated',oneWay:1,
        width:(a.width+b.width)*.5/scale,startNode:lo===0,endNode:hi===1,
        name:routeName(name,a.u),brunnel:a.y>1.48?'bridge':'',
        crossing:{east:scale*dx/d,south:scale*dz/d,offset:-(ax*dx+az*dz)/d,transverse:(ax*dz-az*dx)/d,
          viaduct:{phase:i,count:n,bend:(a.bend+rows[(i+n-1)%n].bend)*.5,level:a.y-bias,rise:b.y-a.y,shelter:a.covered,change:b.covered-a.covered,
            low:a.compact,approach:b.compact-a.compact}},
        points:new Float32Array([(ax+lo*dx)/scale,(az+lo*dz)/scale,(ax+hi*dx)/scale,(az+hi*dz)/scale]),
      })
    }
  }
  if(idx.length)data.meshes.roads={positions:Float32Array.from(v),indices:Uint32Array.from(idx),
    colors:Uint8Array.from(color),normals:Int8Array.from(norm),roadInfo:Float32Array.from(info),uvs:Float32Array.from(uv)}
  return data
}
