// OSM roof height and oriented envelope, for silhouettes beyond the dense
// near mesh. The far side of the East River needs additional parent tiles.
import { createServer } from 'vite'
import Pbf from 'pbf'
import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parent } from './source.mjs'

const cache=process.argv[2]
if (!cache) throw Error('Supply a cache directory')
await mkdir(cache,{recursive:true})
const output='src/data/atlas/horizon'
await mkdir(output,{recursive:true})
const app=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false},
  optimizeDeps:{noDiscovery:true,include:[]}})
const {DEPARTURES}=await app.ssrLoadModule('/src/core/cities.ts')
const {LocalFrame}=await app.ssrLoadModule('/src/core/geo.ts')

function oriented(ring) {
  // A small set of orientations from the longest edges is more robust to
  // facade crenellations than fitting axes through the vertex centroid.
  const edges=[]
  for (let i=1;i<ring.length;i++) {
    const dx=ring[i].x-ring[i-1].x,dz=ring[i].y-ring[i-1].y
    const len=Math.hypot(dx,dz)
    if (len>0) edges.push({len,c:dx/len,s:dz/len})
  }
  let fit
  for (const {c,s} of edges.sort((a,b)=>b.len-a.len).slice(0,8)) {
    let a=Infinity,b=Infinity,u=-Infinity,v=-Infinity
    for (const {x,y} of ring) {
      const i=x*c+y*s,j=-x*s+y*c
      a=Math.min(a,i);u=Math.max(u,i);b=Math.min(b,j);v=Math.max(v,j)
    }
    const area=(u-a)*(v-b)
    if (fit && area>=fit.area) continue
    fit={area,x:((a+u)*c-(b+v)*s)/2,y:((a+u)*s+(b+v)*c)/2,w:u-a,d:v-b,angle:-Math.atan2(s,c)}
  }
  return fit
}

function silhouettes(frame,p,src,city,records) {
  const layer=new VectorTile(new Pbf(src)).layers.building
  if (!layer) return
  const origin=frame.tilePosition(p),m=frame.tileSize(p.z)/layer.extent
  for (let i=0;i<layer.length;i++) {
    const f=layer.feature(i),a=f.properties
    let top=Number(a.render_height??a.height??0)
    const bottom=Number(a.render_min_height??a.min_height??0)
    if (f.type!==3 || a.hide_3d || top<(city.id==='fuji'?3:7) || top<bottom+2 || top>700) continue
    for (const [points] of classifyRings(f.loadGeometry())) {
      const r=oriented(points)
      if (!r || r.x<0 || r.y<0 || r.x>=layer.extent || r.y>=layer.extent) continue
      const x=r.x*m+origin.x,z=r.y*m+origin.z
      const distance=Math.hypot(x,z)
      if (distance>4300) continue
      const w=r.w*m,d=r.d*m
      if (Math.min(w,d)<2.5 || Math.max(w,d)>300) continue
      const context=['fuji','eiffel','paris'].includes(city.id)
      if (city.id==='fuji' && Math.max(w,d)>77) continue
      if (city.id==='brooklyn'&&top===102&&Math.min(Math.hypot(x-137.5,z+620.5),Math.hypot(x-310.5,z+209))<3) continue
      const riverbank=city.id==='brooklyn'&&Math.hypot(x/1.07,z+372)<1708
      if (city.id!=='fuji' && !riverbank && top<(context?7:18)+Math.max(0,distance-1000)*.009 && w*d<1380) continue
      if (city.id==='brooklyn' && Math.hypot(x+259,z+267)<320 && top===83) continue
      if (city.id==='eiffel' && distance<410 && top>75) continue
      if (city.id==='tokyo-tower' && distance<400 && top>100) continue
      const rank=(top*.75+Math.sqrt(w*d)*.25)/(1+Math.abs(distance-1260)*.00041)
      const frontage=riverbank&&bottom<1&&w*d>89?48:0
      records.push({x,z,w,d,top,bottom,rank:rank+frontage,angle:r.angle})
    }
  }
}

const extras={
  brooklyn:[[4825,6161],[4823,6159],[4824,6159],[4825,6159],[4825,6160]],
  'new-york':[[4824,6158],[4825,6158]], eiffel:[[8296,5637],[8297,5636]],
}
try {
  for(const city of DEPARTURES) {
    if(city.id==='gate'||process.argv.length>3&&!process.argv.slice(3).includes(city.id))continue
    const frame=new LocalFrame(city.lon,city.lat),home=frame.tileAt(0,0)
    const tiles=new Map(), records=[]
    const add=(x,y)=>tiles.set(x+','+y,{x,y,z:14})
    for (const dz of [-1,0,1]) for (const dx of [-1,0,1]) add((home.x+dx)>>1,(home.y+dz)>>1)
    for (const [x,y] of extras[city.id]||[]) add(x,y)
    for(const p of tiles.values()) silhouettes(frame,p,await parent(cache,p),city,records)
    const selected=records.sort((a,b)=>b.rank-a.rank).slice(0,city.id==='brooklyn'?4560:1060)
    if (city.id==='brooklyn'||city.id==='new-york') {
      // An OSM building:part may refer to a lower tier omitted from
      // this ranked extraction. Retain roof height but carry unbacked
      // envelopes to ground level rather than drawing a floating penthouse.
      for(const r of selected) {
        if(r.bottom<=0)continue
        const supported=selected.some(b=>{
          if(b.bottom>=r.bottom||b.top<r.bottom-.75)return false
          const x=r.x-b.x,z=r.z-b.z
          if(Math.abs(x)+Math.abs(z)>b.w+b.d+4)return false
          const c=Math.cos(b.angle),s=Math.sin(b.angle)
          return Math.abs(x*c-z*s)<b.w*.5+.75 && Math.abs(x*s+z*c)<b.d*.5+.75
        })
        if(!supported)r.bottom=0
      }
    }
    const data=Buffer.alloc(selected.length*14)
    selected.forEach((record,i)=>{
      const {x,z,w,d,angle,bottom,top}=record
      ;[x*2,z*2,w*4,d*4,angle*8000,bottom*2,top*2].forEach((v,k)=>data.writeInt16LE(Math.round(v),14*i+2*k))
    })
    await writeFile(join(output,city.id+'.bin'),data)
    console.log(city.id,records.length,'→',selected.length,'rooftops',Math.max(...selected.map(r=>r.top)),'m')
  }
} finally {
  await app.close()
}
