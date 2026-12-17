// Rasterise only the land-use classes needed for planting. This is an
// independently replaceable ODbL extract, not aerial imagery. The road
// polylines retain decimetres so a four-metre cell cannot plant a tree
// through a guardrail on a very tight bend.
import { gunzipSync } from 'node:zlib'
import { readFile,writeFile,mkdir } from 'node:fs/promises'
import { createServer } from 'vite'
import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'

const work=process.argv[2]
if(!work)throw Error('Supply the directory containing the road plans')
const folder='src/data/atlas/habitat'
await mkdir(folder,{recursive:true})
const server=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false},optimizeDeps:{noDiscovery:true,include:[]}})
const n=1024
const coord=v=>Math.max(0,Math.min(n,Math.ceil(v)))
function raster(grid,rings,code) {
  const rows=new Map()
  for(const ring of rings) {
    let [a,b]=ring.at(-1)
    for(const [x,y] of ring) {
      const end=coord(Math.max(b,y))
      for(let j=coord(Math.min(b,y));j<end;j++){
        if(!rows.has(j))rows.set(j,[])
        rows.get(j).push(coord(a+(j-b)/(y-b)*(x-a)))
      }
      a=x;b=y
    }
  }
  for(const [j,xs] of rows){
    xs.sort((a,b)=>a-b)
    for(let i=0;i+1<xs.length;i+=2){
      for(let x=xs[i];x<xs[i+1];x++){
        const k=j*n+x
        if(code>grid[k])grid[k]=code
      }
    }
  }
}

try {
  const {LocalFrame}=await server.ssrLoadModule('/src/core/geo.ts')
  const {unpackDistrict}=await server.ssrLoadModule('/src/map/archive.ts')
  for(const id of ['bixby','iroha','monument','furka','fuji'].filter(id=>process.argv.length<4||process.argv.includes(id))){
    const {lat,lon,runs,blocks}=JSON.parse(await readFile(work+'/'+id+'-plan.json'))
    const frame=new LocalFrame(lon,lat),raw=gunzipSync(await readFile('src/data/atlas/'+id+'.bin'))
    const db=unpackDistrict(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
    const grid=new Uint8Array(n*n)
    const bends=new Map(),cryosphere=[]
    const origin=n/2-.5
    for(const [key,buffer] of db){
      const {x,z}=frame.tilePosition({x:key&16383,y:key>>14,z:14})
      const tile=new VectorTile(new Pbf(buffer))
      const signs=tile.layers.poi
      for(let j=0;j<(signs?.length||0);j++) {
        const f=signs.feature(j),label=f.properties.name
        if(f.type!==1 || f.properties.class!=='information' || !/^[ぁ-ん]$/.test(label))continue
        const p=f.loadGeometry()[0][0],m=frame.tileSize(14)/f.extent
        const a=x+p.x*m,b=z+p.y*m
        if(a> -90&&a<910&&b> -300&&b<230)bends.set(label,[label,Math.round(a*10)/10,Math.round(b*10)/10])
      }
      for(const name of ['landcover','water']) {
        const l=tile.layers[name]
        for(let j=0;j<(l?.length??0);j++){
          const f=l.feature(j),tag=f.properties.class
          if(f.type!==3)continue
          if(id==='furka' && (tag==='ice'||name==='water')){
            const scale=frame.tileSize(14)/f.extent
            cryosphere.push([tag,...f.loadGeometry().map(r=>r.map(p=>[
              +(x+p.x*scale).toFixed(3),+(z+p.y*scale).toFixed(3)]))])
          }
          const type=name==='water'?(tag==='ocean'?4:3):tag==='wood'?1:tag==='rock'?2:0
          if(!type)continue
          const m=frame.tileSize(14)/f.extent
          raster(grid,f.loadGeometry().map(r=>r.map(p=>[origin+(x+p.x*m)/4,origin+(z+p.y*m)/4])),type)
        }
      }
    }
    if(cryosphere.length)await writeFile(work+'/ice.json',JSON.stringify(cryosphere))
    if(id==='iroha') {
      const order=[...'ならむうゐのおくやまけふこえてあさきゆめみしゑひもせすん']
      const names=order.map(k=>bends.get(k))
      if(names.some(name=>!name))throw Error('Missing Iroha curve label')
      await writeFile('src/data/atlas/bends.json',JSON.stringify(names)+'\n')
    }
    for(const block of blocks)raster(grid,block.map(r=>r.map(([x,z])=>[origin+x/4,origin+z/4])),5)
    const out=[],counts=[0,0,0,0,0,0]
    for(let i=0;i<grid.length;){
      const code=grid[i]
      let j=i+1
      while(code===grid[j] && j-i<4095)j++
      counts[code]+=j-i
      out.push((j-i)*8+code)
      i=j
    }
    const offset=out.length*2
    for(const line of runs) {
      const main=line.kind==='primary'||line.kind==='trunk'
      const flags=(main?1:0)|(line.brunnel==='bridge'?2:0)|(line.brunnel==='tunnel'?4:0)
      if(line.points.length<2)continue
      out.push(line.points.length,flags,Math.round(line.width*100),line.oneWay)
      const metres=id==='monument'||id==='furka'?5:10
      for(const p of line.points)for(const s of p)out.push(Math.round(metres*s))
    }
    const data=Buffer.alloc(2*out.length)
    for(let i=0;i<out.length;i++)data.writeInt16LE(out[i],i*2)
    await writeFile(folder+'/'+id+'.bin',data)
    console.log(id,counts,'mask bytes',offset,'total bytes',data.length)
  }
} finally { await server.close() }
