// Derive platform approaches and the public square marker separately from
// the drivable street extract. No railway enters the player's RoadIndex.
import { createServer } from 'vite'
import Pbf from 'pbf'
import { VectorTile } from '@mapbox/vector-tile'
import { mkdir, writeFile } from 'node:fs/promises'
import { parent } from './source.mjs'

const cache=process.argv[2]
if(!cache) throw Error('Supply a cache directory')
await mkdir(cache,{recursive:true})
const server=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false},
  optimizeDeps:{noDiscovery:true,include:[]}})
try {
  const {LocalFrame}=await server.ssrLoadModule('/src/core/geo.ts')
  const frame=new LocalFrame()
  const child=frame.tileAt(0,0)
  const id={z:14,x:child.x>>1,y:child.y>>1}
  const pos=frame.tilePosition(id)
  const tile=new VectorTile(new Pbf(await parent(cache,id)))
  const local=(p,extent)=>[pos.x+p.x*frame.tileSize(14)/extent,pos.z+p.y*frame.tileSize(14)/extent].map(x=>Math.round(x*10))
  const rails=[],spans=[]
  const tracks=tile.layers.transportation
  for(let i=0;i<tracks.length;i++) {
    const f=tracks.feature(i),p=f.properties
    if(p.class!=='rail' || p.subclass!=='rail' || p.brunnel==='tunnel') continue
    for(const raw of f.loadGeometry()) {
      const path=raw.map(point=>local(point,tracks.extent))
      if(path[0][1]>path.at(-1)[1]) path.reverse()
      if(path.some(([x,z])=>x>600 && x<1050 && Math.abs(z)<240) &&
        path[0][1]<0 && path.at(-1)[1]>0 && p.brunnel==='bridge') spans.push(path)
      else rails.push(path)
    }
  }
  if(spans.length!==4) throw Error('Check the number of tracks on the bridge')
  spans.sort((a,b)=>a[0][0]-b[0][0])
  const equal=(a,b)=>a[0]===b[0] && a[1]===b[1]
  for(const span of spans) {
    for(let i=0;i<6 && span[0][1]>-3800;i++) {
      const next=rails.find(r=>equal(span[0],r.at(-1)))
      if(!next) break
      span.unshift(...next.slice(0,-1))
    }
    for(let i=0;i<6 && span.at(-1)[1]<800;i++) {
      const next=rails.find(r=>equal(span.at(-1),r[0]))
      if(!next) break
      span.push(...next.slice(1))
    }
    if(span[0][1]>-3700 || span.at(-1)[1]<800) throw Error('Missing approach')
    while(span.at(-2)[1]>800) span.pop()
    if(span.some((p,i)=>i>0 && p[1]<=span[i-1][1])) throw Error('Nonmonotone track')
  }
  const pois=tile.layers.poi
  let hachiko
  for(let i=0;i<pois.length;i++) {
    const f=pois.feature(i)
    if(f.properties.name==='忠犬ハチ公像') hachiko=local(f.loadGeometry()[0][0],pois.extent)
  }
  if(!hachiko) throw Error('Missing square POI')
  await writeFile('src/data/atlas/rail.json',JSON.stringify({tracks:spans,hachiko})+'\n')
  console.log('Shibuya',spans.map(s=>s.length),'points',hachiko)
} finally {await server.close()}
