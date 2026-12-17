// Select the two public tram ways and only the California Street stops.
// Coordinates are decimetres in the existing Financial District chart.
import { mkdir,writeFile } from 'node:fs/promises'
import Pbf from 'pbf'
import { VectorTile } from '@mapbox/vector-tile'
import { createServer } from 'vite'
import { parent } from './source.mjs'

const cache=process.argv[2]
if(!cache)throw Error('Supply a cache directory')
await mkdir(cache,{recursive:true})
const server=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false},
  optimizeDeps:{noDiscovery:true,include:[]}})
try{
  const {LocalFrame}=await server.ssrLoadModule('/src/core/geo.ts')
  const f=new LocalFrame(-122.4014,37.7913)
  const site=f.tileAt(0,0),east=[],west=[],stops=[]
  for(const offset of [-1,0]){
    const id={x:(site.x>>1)+offset,y:site.y>>1,z:14}
    const tile=new VectorTile(new Pbf(await parent(cache,id)))
    const pos=f.tilePosition(id)
    for(const key of ['transportation','poi']){
      const layer=tile.layers[key],size=f.tileSize(14)/layer.extent
      for(let i=0;i<layer.length;i++) {
        const obj=layer.feature(i),p=obj.properties
        const tram=p.subclass==='tram'&&p.brunnel!=='tunnel'
        const stop=p.subclass==='tram_stop'&&p.name?.startsWith('California Street & ')
        if(!tram&&!stop)continue
        for(const line of obj.loadGeometry()) {
          const path=line.map(q=>[Math.round((pos.x+size*q.x)*10),Math.round((pos.z+size*q.y)*10)])
          const [x,z]=path[0]
          if(stop){
            if(!stops.some(v=>Math.hypot(v[0]-x,v[1]-z)<15))
              stops.push([x,z,p.name.substring(20)])
            continue
          }
          const w=path.at(-1)[0]-x
          if(Math.abs(w)<8100||path.some(([u,v])=>Math.abs(v+.16045*u+1934)>47))continue
          for(const q of path)if(offset===0?q[0]>=-7270:q[0]<-7270)
            (w>0?east:west).push(q)
        }
      }
    }
  }
  east.sort((a,b)=>a[0]-b[0])
  west.sort((a,b)=>a[0]-b[0])
  stops.sort((a,b)=>a[0]-b[0])
  if(east.length<5||west.length<5||stops.length<20)throw Error('Review the California line before exporting')
  await writeFile('src/data/atlas/california.json',JSON.stringify({east,west,stops})+'\n')
  console.log('Eastbound / westbound / stops',east.length,west.length,stops.length)
}finally{await server.close()}
