// Fit the portal feet and safety fixtures to the same OSM road graph
// as the car. Output is a small ODbL companion to the Tokyo district.
import {createServer} from 'vite'
import {readFile,writeFile} from 'node:fs/promises'
import {gunzipSync} from 'node:zlib'

const app=await createServer({appType:'custom',server:{middlewareMode:true,ws:false,hmr:false},
  optimizeDeps:{noDiscovery:true,include:[]}})
try {
  const load=name=>app.ssrLoadModule('/src/'+name+'.ts')
  const {LocalFrame}=await load('core/geo'),frame=new LocalFrame()
  const {buildLive}=await load('workers/decode')
  const {unpackDistrict}=await load('map/archive')
  const bytes=gunzipSync(await readFile('src/data/atlas/tokyo.bin'))
  const source=unpackDistrict(Uint8Array.from(bytes).buffer)
  const origin=frame.tileAt(0,0),incoming=[],outgoing=[],ground=[]
  for(let dx=-1;dx<=1;dx++)for(let dz=0;dz<=1;dz++){
    const id={x:origin.x+dx,y:origin.y+dz,z:15}
    const sourceId={x:id.x>>1,y:id.y>>1,z:14}
    const mvt=source.get((sourceId.y<<14)+sourceId.x).slice().buffer
    const {centerlines}=buildLive({id,sourceId,source:'archive',size:frame.tileGroundSize(id),
      planOnly:true,bytes:mvt,valley:true})
    const {x,z,scale}=frame.tileTransform(id)
    for(const line of centerlines){
      const a=line.points
      for(let i=2;i<a.length;i+=2){
        const u=x+a[i-2]*scale,v=z+a[i-1]*scale,w=x+a[i]*scale,p=z+a[i+1]*scale
        if(Math.min(u,w)>690||Math.max(u,w)<-806||Math.max(v,p)<80)continue
        const segment={x:u,z:v,dx:w-u,dz:p-v,width:line.width}
        if(line.crossing?.shuto==='main')(w>u?incoming:outgoing).push(segment)
        else if(!line.layer&&!line.brunnel&&line.access!=='private'&&line.access!=='no')ground.push(segment)
      }
    }
  }
  function at(path,x){
    let nearest,d=Infinity
    for(const s of path){
      const t=(x-s.x)/s.dx
      if(t>=0&&t<=1)return s.z+t*s.dz
      const dist=Math.min(Math.abs(t),Math.abs(t-1))*Math.abs(s.dx)
      if(dist<d){d=dist;nearest=s.z+t*s.dz}
    }
    if(d>.18)throw Error('Expressway gap at '+x)
    return nearest
  }
  function widthAt(x){
    const centre=x=>(at(incoming,x)+at(outgoing,x))/2
    const z=centre(x)
    const angle=Math.atan2(centre(x-5)-centre(x+5),10)
    const span=(at(outgoing,x)-at(incoming,x))*Math.cos(angle)
    return {x,z,angle,span}
  }
  function clearance(x,z){
    let room=Infinity
    for(const s of ground){
      const {dx,dz}=s
      const t=Math.min(1,Math.max(0,((x-s.x)*dx+(z-s.z)*dz)/(dx*dx+dz*dz)))
      room=Math.min(room,Math.hypot(x-s.x-dx*t,z-s.z-dz*t)-s.width*.5)
    }
    return room
  }
  const round=a=>+a.toFixed(3)
  const supports=[],frames=[]
  // Eastings transcribed from the measured pairs of pier centres, plus
  // intermediate piers for LoD2 sections supplied as a single solid box.
  const positions=[-680,-651,-624,-602,-581,-564,-545,-526,-505,-474,-448,-417,-386,-359,-333,-310,
    -289,-257,-213,-181,-147,-110,-75,-42,-15,55,117,153,230,267,317,375,421,465]
  const offsets=[-6,0,6,-12,12,-18,18]
  for(const position of positions){
    let best=-Infinity,chosen
    for(const j of offsets){
      const {x,z,angle,span}=widthAt(position+j)
      const site=d=>[x+Math.sin(angle)*d,z+Math.cos(angle)*d]
      for(const side of [-1,1]){
        for(let i=0;i<35;i++){
          const d=side*(i*.5+3.5),[u,v]=site(d)
          const free=clearance(u,v)
          if(free<1.32)continue
          const score=Math.min(2.6,free)-Math.abs(j)*.239-Math.abs(Math.abs(d)-span*.5-3)*.188
          if(score>best){
            best=score
            chosen={x,z,angle,span,d}
          }
        }
      }
    }
    if(!chosen)continue
    const {x,z,angle,span,d}=chosen
    if(supports.length && x-supports.at(-1)[0]<13)continue
    const safe=[d]
    for(let k=0;k<29;k++){
      const e=(Math.abs(d)-Math.ceil(k/2)*.5*(k%2?1:-1))*-Math.sign(d)
      if(Math.abs(e)<3.5||Math.abs(e)>20||d*e>0)continue
      const u=x+Math.sin(angle)*e,v=z+Math.cos(angle)*e
      if(clearance(u,v)>1.32){safe.push(e);break}
    }
    supports.push([x,z,angle,span,...safe].map(round))
  }
  let gap=52
  for(let x=-705;x<560;x+=.5){
    const {z,angle,span}=widthAt(x)
    gap+=.5/Math.cos(angle)
    if(gap<37.2)continue
    frames.push([x,z,angle,span].map(round))
    gap=0
  }
  console.log('Piers',supports.length,'columns',supports.reduce((s,p)=>s+p.length-4,0),
    'lights',frames.length,'spacing',Math.max(...supports.slice(1).map(([x],i)=>x-supports[i][0])))
  await writeFile('src/data/atlas/shuto.json',JSON.stringify({supports,frames})+'\n')
}finally{
  await app.close()
}
