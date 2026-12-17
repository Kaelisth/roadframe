// Export the actual drivable surface and the low-rise footprints of each
// shipped map, including deck filtering and the adjusted ceremonial avenues.
import { readFile,writeFile,mkdir } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'

const cache=process.argv[2]
if (!cache) throw Error('Supply a directory for intermediate data')
await mkdir(cache,{recursive:true})
const server=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false},optimizeDeps:{noDiscovery:true,include:[]}})
try {
  const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
  const {LocalFrame}=await load('core/geo')
  const {DEPARTURES}=await load('core/cities')
  const {unpackDistrict}=await load('map/archive')
  const {buildLive}=await load('workers/decode')
  const limit=process.argv.slice(3)
  for(const city of DEPARTURES.filter(c=>(limit.length?limit:['san-francisco','paris','eiffel']).includes(c.id))) {
    const raw=gunzipSync(await readFile('src/data/atlas/'+city.id+'.bin'))
    const db=unpackDistrict(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
    const frame=new LocalFrame(city.lon,city.lat), home=frame.tileAt(0,0)
    const streets=[], blocks=[]
    for(let x=home.x-1;x<=home.x+1;x++)for(let y=home.y-1;y<=home.y+1;y++) {
      const id={x,y,z:15},sourceId={x:x>>1,y:y>>1,z:14}
      const bytes=db.get((sourceId.y<<14)+sourceId.x)
      const t=frame.tileTransform(id)
      const p=(x,z)=>[Math.round((t.x+x*t.scale)*100)/100,Math.round((t.z+z*t.scale)*100)/100]
      const {plan,centerlines}=buildLive({id,size:frame.tileGroundSize(id),source:'archive',sourceId,bytes:bytes.slice().buffer,planOnly:true})
      for(const line of centerlines) {
        if(line.brunnel==='tunnel' || line.layer<0) continue
        const points=[]
        for(let i=0;i<line.points.length;i+=2)points.push(p(line.points[i],line.points[i+1]))
        streets.push([line.width,...points])
      }
      for(let i=0;plan&&i<plan.length;){
        const n=plan[i++],height=plan[i++]
        const ring=[]
        for(let j=0;j<Math.abs(n);j++)ring.push(p(plan[i++]/8,plan[i++]/8))
        if(height<=0)continue
        if(n>0) blocks.push([ring])
        else if(blocks.length) blocks.at(-1).push(ring)
      }
    }
    await writeFile(cache+'/'+city.id+'-plan.json',JSON.stringify({lon:city.lon,lat:city.lat,streets,blocks}))
    console.log(city.id,streets.length,blocks.length)
  }
} finally {await server.close()}
