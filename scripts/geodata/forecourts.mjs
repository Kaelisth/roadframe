
/** Small OSM point inventory, in decimetres from the lake departure.
 * The POI describes the existence of a lot, not individual parking bays.
 * Use the nearest service aisle or street for its orientation at build time. */
import { createServer } from 'vite'
import Pbf from 'pbf'
import { VectorTile } from '@mapbox/vector-tile'
import { gunzipSync } from 'node:zlib'
import { writeFile, readFile } from 'node:fs/promises'
import { enclosures } from './enclosures.mjs'
import { parent } from './source.mjs'

const cache=process.argv[2]
if(!cache)throw Error('Supply a directory for cached z14 PBFs')
const app=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false},optimizeDeps:{noDiscovery:true,include:[]}})
try{
  const {DEPARTURES}=await app.ssrLoadModule('/src/core/cities.ts')
  const {LocalFrame}=await app.ssrLoadModule('/src/core/geo.ts')
  const city=DEPARTURES.find(c=>c.id==='fuji')
  const frame=new LocalFrame(city.lon,city.lat),home=frame.tileAt(0,0)
  const points=[]
  for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
    const id={x:(home.x>>1)+i,y:(home.y>>1)+j,z:14}
    const tile=new VectorTile(new Pbf(await parent(cache,id)))
    const pose=frame.tileTransform(id),layer=tile.layers.poi
    if(!layer)continue
    const size=frame.tileSize(14)/layer.extent
    for(let k=0;k<layer.length;k++){
      const f=layer.feature(k)
      if(f.type!==1||f.properties.class!=='parking'||Number(f.properties.level) < 0)continue
      const p=f.loadGeometry()[0][0]
      if(!p||p.x<0||p.x>=layer.extent||p.y<0||p.y>=layer.extent)continue
      const x=Math.round((pose.x+size*p.x)*10),z=Math.round((pose.z+size*p.y)*10)
      if(Math.max(Math.abs(x),Math.abs(z))<19800)points.push([x,z])
    }
  }
  points.sort(([a,b],[c,d])=>a-c||b-d)
  await writeFile('src/data/atlas/habitat/parking.json',JSON.stringify(points)+'\n')
  const {Forecourts}=await app.ssrLoadModule('/src/map/forecourts.ts')
  const habitat=await app.ssrLoadModule('/src/map/habitat.ts')
  const {Grade,installRelief}=await app.ssrLoadModule('/src/map/grade.ts')
  const {decodeRelief}=await app.ssrLoadModule('/src/map/terrainDecode.ts')
  const source=gunzipSync(await readFile('src/data/relief/fuji.bin'))
  installRelief(decodeRelief('fuji',source.buffer.slice(source.byteOffset,source.byteOffset+source.byteLength)))
  const field=new habitat.Habitat('fuji')
  const lots=new Forecourts(field,Grade.at(frame))
  const values=[lots.measured]
  for(const b of lots.spaces){
    values.push(b.x*16,b.z*16,b.y*128,Math.atan2(b.nx,b.nz)*10000,b.grade*32767,b.cross*32767,
      b.kind|(b.paint<<2)|(b.start?64:0)|(b.end?128:0))
  }
  const out=Buffer.alloc(values.length*2)
  values.forEach((v,i)=>out.writeInt16LE(Math.round(v),i*2))
  await writeFile('src/data/atlas/habitat/forecourts.bin',out)
  const {foothold}=await app.ssrLoadModule('/src/map/foothold.ts')
  const tenjo=await app.ssrLoadModule('/src/map/tenjo.ts')
  const courses=enclosures(field,Grade.at(frame),lots,habitat,tenjo,foothold)
  const walls=Buffer.alloc(2*courses.length)
  courses.forEach((v,i)=>walls.writeInt16LE(Math.round(v),i*2))
  await writeFile('src/data/atlas/habitat/walls.bin',walls)
  console.log('Kawaguchiko · parking POIs',points.length,'derived spaces',lots.spaces.length,'walls',courses.length/5)
}finally{await app.close()}
