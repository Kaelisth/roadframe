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
  const {unpackDistrict,atlasRadius,firstRow,lastColumn}=await load('map/archive')
  const {buildLive}=await load('workers/decode')
  const limit=process.argv.slice(3)
  const rawSpans=process.env.ROADFRAME_RAW_CROSSING==='1'
  for(const city of DEPARTURES.filter(c=>(limit.length?limit:['san-francisco','paris','eiffel']).includes(c.id))) {
    const raw=gunzipSync(await readFile('src/data/atlas/'+city.id+'.bin'))
    const db=unpackDistrict(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
    const frame=new LocalFrame(city.lon,city.lat), home=frame.tileAt(0,0)
    const pass=[]
    const water=[],streets=[], blocks=[],runs=[],connections=[],r=atlasRadius(city.id)
    for(let x=home.x-r;x<=home.x+lastColumn(city.id);x++)for(let y=home.y+Math.min(firstRow(city.id),-r);y<=home.y+r;y++) {
      const id={x,y,z:15},sourceId={x:x>>1,y:y>>1,z:14}
      const bytes=db.get((sourceId.y<<14)+sourceId.x)
      const t=frame.tileTransform(id)
      const p=(x,z)=>[Math.round((t.x+x*t.scale)*100)/100,Math.round((t.z+z*t.scale)*100)/100]
      const {plan,centerlines}=buildLive({id,size:frame.tileGroundSize(id),source:'archive',sourceId,bytes:bytes.slice().buffer,planOnly:true,unregistered:rawSpans})
      for(const line of centerlines) {
        const lakeside=city.id==='fuji' && y===home.y-1 && (x===home.x||x===home.x+1)
        const major=lakeside&&['primary','secondary','trunk'].includes(line.roadClass)
        const crossing=city.id==='san-francisco'&&line.crossing?.bay
        if((crossing||major||city.id==='furka'&&line.roadClass==='primary')&&line.access!=='private'&&line.access!=='no'){
          // Quantise against each tile's true ground span. Endpoints on
          // the bounds are exact and interior samples are within 7 mm.
          const buf=Buffer.alloc(11+line.points.length*2)
          buf.writeUInt16LE(x,0);buf.writeUInt16LE(y,2)
          buf.writeUInt16LE(line.points.length/2,4)
          buf.writeUInt16LE(Math.round(line.width*100),6)
          buf.writeInt8(line.oneWay,8);buf.writeInt8(line.layer,9)
          buf[10]=Number(line.brunnel==='bridge')+2*Number(line.brunnel==='tunnel')+
            4*Number(line.startNode)+8*Number(line.endNode)+
            64*Number(crossing==='west')+128*Number(crossing==='east')+
            16*Number(line.roadClass==='trunk')+32*Number(line.roadClass==='secondary')
          const c=65535/frame.tileGroundSize(id)
          line.points.forEach((v,i)=>buf.writeUInt16LE(Math.round(v*c),11+2*i))
          pass.push(buf)
        }
        if(city.id==='monument' && line.roadClass==='primary' && (x<home.x-1||y>home.y+1) &&
           !line.layer && line.access!=='private' && line.access!=='no') {
          // A tiny, separately packed planner extension. Retain local
          // coordinates and one-way direction, skip rendering attributes.
          connections.push([x,y,line.oneWay,Math.round(line.width*100),...Array.from(line.points,p=>Math.round(p*100))])
        }
        const points=[]
        for(let i=0;i<line.points.length;i+=2)points.push(p(line.points[i],line.points[i+1]))
        if(r>1||city.id==='brooklyn'||city.id==='san-francisco')runs.push({points,width:line.width,kind:line.roadClass,brunnel:line.brunnel,level:line.layer,oneWay:line.oneWay})
        if(line.brunnel==='tunnel' || line.layer<0) continue
        streets.push([line.width,...points])
      }
      for(let i=0;plan&&i<plan.length;){
        const n=plan[i++],height=plan[i++]
        const ring=[]
        for(let j=0;j<Math.abs(n);j++)ring.push(p(plan[i++]/8,plan[i++]/8))
        if((city.id==='fuji'||city.id==='brooklyn'||city.id==='san-francisco')&&height===-1) {
          if(n>0)water.push([ring])
          else if(water.length)water.at(-1).push(ring)
        }
        if(height<=0)continue
        if(n>0) blocks.push([ring])
        else if(blocks.length) blocks.at(-1).push(ring)
      }
    }
    await writeFile(cache+'/'+(rawSpans?'uncorrected.json':city.id+'-plan.json'),JSON.stringify({lon:city.lon,lat:city.lat,streets,blocks,runs,...(water.length?{water}:{})}))
    if(!rawSpans&&pass.length)await writeFile('src/data/atlas/habitat/'+(city.id==='fuji'?'northShore':city.id==='san-francisco'?'i80':'route19')+'.bin',Buffer.concat(pass))
    if(connections.length)await writeFile('src/data/atlas/approach.json',JSON.stringify(connections)+'\n')
    console.log(city.id,streets.length,blocks.length)
  }
} finally {await server.close()}
