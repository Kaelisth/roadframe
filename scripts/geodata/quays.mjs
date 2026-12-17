// Shoreline paths are foot and cycle links, never drivable centrelines.
// Use the original z14 parents, not the reduced vehicle archive.
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { createServer } from 'vite'
import { parent } from './source.mjs'

const cache=process.argv[2],output=process.argv[3]
if(!cache||!output)throw Error('Supply parent cache and survey work directory')
const server=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false},optimizeDeps:{noDiscovery:true,include:[]}})
try{
  const {sights}=await server.ssrLoadModule('/src/map/sights.ts')
  const {LocalFrame}=await server.ssrLoadModule('/src/core/geo.ts')
  const site=sights.find(s=>s.id==='brooklyn')
  const frame=new LocalFrame(site.lon,site.lat),c=Math.cos(site.yaw),s=Math.sin(site.yaw)
  const out=[]
  for(const x of [4823,4824,4825])for(const y of [6159,6160,6161]){
    const tile={z:14,x,y}
    const mvt=new VectorTile(new Pbf(await parent(cache,tile)))
    const p=frame.tilePosition(tile)
    for(const name of ['water','transportation','landuse','landcover']){
      const layer=mvt.layers[name]
      if(!layer)continue
      const k=frame.tileSize(tile.z)/layer.extent
      function toMetres(point){
        const a=p.x+point.x*k,b=p.z+point.y*k
        return [Math.round((a*c-b*s)*100)/100,Math.round((a*s+b*c)*100)/100]
      }
      for(let i=0;i<layer.length;i++){
        const f=layer.feature(i),{class:group,subclass:kind,layer:level,brunnel}=f.properties
        if(f.type===1||level||brunnel)continue
        if(name==='transportation'&&!['pier','path'].includes(group))continue
        if(name==='landuse'&&!['pitch','playground','track'].includes(group))continue
        if(name==='water'&&['swimming_pool','fountain','pond'].includes(group))continue
        const lines=f.loadGeometry()
        for(const part of f.type===3?classifyRings(lines):lines.map(r=>[r])){
          const coords=part.map(ring=>ring.map(toMetres))
          if(!coords[0].some(([x,z])=>Math.abs(x)<(name==='water'?4050:1150)&&Math.abs(z)<(name==='water'?4050:1150)))continue
          out.push({name,group,kind,area:f.type===3,coords})
        }
      }
    }
  }
  await writeFile(join(output,'quays.json'),JSON.stringify(out))
  console.log(out.length,'shoreline features')
}finally{await server.close()}
