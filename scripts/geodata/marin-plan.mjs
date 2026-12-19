// The terrain compiler uses the exact widths, clipping and public-road
// rules of the game to smooth the 101 approaches in the elevation survey.
import { readFile } from 'node:fs/promises'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'

const vite=await createServer({appType:'custom',logLevel:'error',
  server:{middlewareMode:true,hmr:false,ws:false},optimizeDeps:{noDiscovery:true,include:[]}})
try{
  const load=name=>vite.ssrLoadModule('/src/'+name+'.ts')
  const {LocalFrame}=await load('core/geo')
  const {buildLive}=await load('workers/decode')
  const {unpackDistrict}=await load('map/archive')
  const {sights}=await load('map/sights')
  const {lat,lon,yaw}=sights.find(s=>s.id==='gate')
  const frame=new LocalFrame(lon,lat)
  const bytes=gunzipSync(await readFile('src/data/atlas/gate.bin'))
  const source=unpackDistrict(Uint8Array.from(bytes).buffer)
  const roads=[],water=[],buildings=[]
  const round=v=>Math.round(v*1000)*.001
  for(const [key,data] of source){
    const sourceId={x:key&16383,y:key>>14,z:14}
    for(let u=0;u<2;u++)for(let v=0;v<2;v++){
      const id={x:2*sourceId.x+u,y:2*sourceId.y+v,z:15}
      const {x,z,scale}=frame.tileTransform(id)
      const {centerlines,plan}=buildLive({id,sourceId,size:frame.tileGroundSize(id),
        planOnly:true,source:'archive',bytes:data.slice().buffer})
      const convert=(a,b)=>[round(x+a*scale),round(z+b*scale)]
      for(const line of centerlines){
        if(line.layer<0||line.access==='no'||line.access==='private')continue
        const path=[]
        for(let i=0;i<line.points.length;i+=2)path.push(convert(line.points[i],line.points[i+1]))
        roads.push([line.roadClass,line.layer,round(line.width*scale),path])
      }
      for(let i=0;i<plan.length;){
        const n=plan[i++],kind=plan[i++],ring=[]
        for(let j=0;j<Math.abs(n);j++)ring.push(convert(plan[i++]/8,plan[i++]/8))
        if(kind===-1)water.push([Math.sign(n),ring])
        else if(kind>0&&n>0)buildings.push(ring)
      }
    }
  }
  process.stdout.write(JSON.stringify({roads,buildings,water,lat,lon,yaw}))
}finally{await vite.close()}
