
import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'
import { Vector3,Group,PerspectiveCamera } from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {DEPARTURES}=await load('core/cities')
const {LocalFrame}=await load('core/geo')
const {Grade,installRelief}=await load('map/grade')
const {decodeRelief}=await load('map/terrainDecode')
const {foothold}=await load('map/foothold')
const {sights}=await load('map/sights')
const {Habitat}=await load('map/habitat')
const {Sections}=await load('workers/sections')
const {Forecourts}=await load('map/forecourts')
const {onLine,tenjoLength,nearPier,underLift}=await load('map/tenjo')
const {cabinAt,cableHeight,ropeway}=await load('visuals/ropeway')
const {lakeCourse,waterline}=await load('visuals/lakeCourse')
const {sailing}=await load('visuals/yakatabune')
const {gardenCourses,gardenWalls}=await load('visuals/gardenWalls')
const {sugi}=await load('visuals/sugi')
const {parked}=await load('visuals/kei')
const city=DEPARTURES.find(d=>d.id==='fuji'),frame=new LocalFrame(city.lon,city.lat)
const data=Uint8Array.from(gunzipSync(readFileSync('src/data/relief/fuji.bin'))).buffer
const survey=decodeRelief('fuji',data)
installRelief(survey)
const grade=Grade.at(frame)
const ground=(x,z)=>foothold(grade,x,z,true)
const chart=new Habitat('fuji')
const packed=readFileSync('src/data/atlas/habitat/forecourts.bin').toString('base64')
const lots=new Forecourts(chart,grade,new Sections('data:,'+packed))
const near=(a,b,d=.0001)=>assert.ok(Math.abs(a-b)<d,`${a} != ${b}`)

test('GSI triangular survey preserves the crater, lake bottom, bridge datum and four independent surface channels',()=>{
  const {vertices,indices}=survey.volcano
  assert.ok(vertices.length>140000*3&&indices.length>280000*3)
  assert.ok(indices.every(i=>i<vertices.length/3))
  let peak=0
  for(let i=0;i<vertices.length;i+=3)if(vertices[i+1]>vertices[peak+1])peak=i
  const peakOnMap=frame.toLocal(138.7275,35.3606)
  assert.ok(Math.hypot(vertices[peak]-peakOnMap.x,vertices[peak+2]-peakOnMap.z)<200)
  near(vertices[peak+1]+839.5,3776,5)
  near(grade.elevation(0,0),0)
  near(ground(0,0),waterline-3)
  assert.equal(survey.lakeshore.length,1024**2*4)
  for(let j=0;j<4;j++){
    const samples=new Set()
    for(let i=j;i<survey.lakeshore.length;i+=44)samples.add(survey.lakeshore[i])
    assert.ok(samples.size>=15,`channel ${j} has ${samples.size} levels`)
  }
  assert.throws(()=>decodeRelief('fuji',data.slice(0,-7)))
})

test('both reciprocating gondolas meet their stations exactly and remain clear over every cable span',()=>{
  near(cabinAt(0,1).x,0)
  near(cabinAt(0,-1).x,tenjoLength)
  let min=1000
  for(let i=0;i<=193;i+=.14){
    const a=cabinAt(i,1),b=cabinAt(i,-1)
    near(a.x+b.x,tenjoLength)
    assert.ok(Math.abs(a.z-b.z)>6)
    for(const p of [a,b]){
      near(p.y,cableHeight(p.x))
      for(const dx of [-2.66,0,2.66])for(const dz of [-1.26,0,1.26]){
        const w=onLine(p.x+dx,p.z+dz)
        min=Math.min(min,p.y-6.74-ground(w.x,w.z))
      }
    }
  }
  assert.ok(min>2.1,`${min}m minimum ground clearance`)
})

test('full ferry voyage clears shoreline, bridge piers and the pier head with a stopped turnaround',()=>{
  const site=sights.find(x=>x.id==='fuji'),o=frame.toLocal(site.lon,site.lat)
  const s=Math.sin(site.yaw),c=Math.cos(site.yaw)
  const l=lakeCourse(),p=new Vector3(),t=new Vector3()
  assert.ok(l.length>5200&&l.period>1000)
  let crossings=0,lastSide=0,min=1e6,high=-1000,gap=1e6,stationary=0
  for(let i=0;i<l.period;i+=.177){
    const speed=l.location(i,p,t)
    if(!speed)stationary+=.177
    near(t.length(),1)
    const side=Math.sign((p.x-o.x)*c-(p.z-o.z)*s)
    if(lastSide&&side!==lastSide)crossings++
    lastSide=side
    for(const d of [-11,0,11])for(const r of [-2.8,0,2.8]){
      const x=p.x-r*t.z+d*t.x,z=p.z+r*t.x+d*t.z
      high=Math.max(high,ground(x,z))
      const a=(x-o.x)*c-(z-o.z)*s,b=(x-o.x)*s+(z-o.z)*c
      if(Math.abs(a)<6.5)min=Math.min(min,Math.abs(b-63.6*Math.round(b/63.6)))
    }
    if(Math.abs(p.x-403.5)>42||Math.abs(p.z-962.86)>48)continue
    for(let d=-11;d<=12;d++){
      const x=p.x+d*t.x-403.5,z=p.z+d*t.z-962.86
      const u=.854*x-.52*z,v=.52*x+.854*z
      const half=Math.max(.15,3.357-.103*Math.max(0,d-6.72)**2-.046*Math.max(0,-d-6.5)**2)
      gap=Math.min(gap,Math.hypot(Math.max(0,Math.abs(u)-2.52),Math.max(0,Math.abs(v-9)-11))-half)
    }
  }
  assert.equal(crossings,2)
  assert.ok(min>2&&high<waterline-1&&gap>.45&&stationary>25,JSON.stringify({min,high,gap,stationary}))
})

test('packed parking and staggered screens stay outside roads, dock, cable corridor and one another',()=>{
  assert.ok(lots.measured>700 && lots.spaces.length>2800)
  for(const {x,z,y,nx,nz,cross,grade} of lots.spaces){
    assert.ok(!underLift(x,z,2)&&!nearPier(x,z)&&lots.occupied(x,z))
    assert.ok(Math.hypot(grade,cross)<.117)
    for(const a of [-1.21,0,1.21])for(const b of [-2.272,0,2.272]){
      const u=x+nz*a+nx*b,v=z-nx*a+nz*b
      assert.ok(chart.margin(u,v)>2.52)
      near(ground(u,v),y-.059+a*cross+b*grade,.055)
    }
  }
  const spans=[...gardenCourses().values()].flat()
  assert.ok(spans.length>7000)
  for(const {x,y,z,nx,nz} of spans)for(const u of [-1.24,0,1.24]){
    const a=x+nz*u,b=z-nx*u
    assert.ok(chart.margin(a,b)>3.29&&!lots.occupied(a,b,.74))
    near(ground(a,b),y,.2)
  }
})

test('Japanese cedar tiers have stable girth attributes, finite unit normals and progressively lighter geometry',()=>{
  let last=Infinity
  for(const lod of [0,1,2]){
    const geom=sugi(lod)
    assert.ok(geom.index.count<last)
    last=geom.index.count
    const n=geom.getAttribute('normal')
    for(const a of Object.values(geom.attributes)){
      assert.equal(a.count,n.count)
      assert.ok(a.array.every(Number.isFinite))
    }
    for(let i=0;i<n.count;i++)near(Math.hypot(n.getX(i),n.getY(i),n.getZ(i)),1)
    assert.ok(geom.index.array.every(i=>i<n.count))
    geom.dispose()
  }
  assert.ok(last<=90)
})

test('lake rides, roadside batches, caster materials and every owned geometry leave together',()=>{
  const root=new Group(),cam=new PerspectiveCamera(40,1.6,.1,900)
  const owned=new Map()
  const group=[ropeway(root,grade),sailing(root),parked(root,lots),gardenWalls(root)]
  for(const high of [true,false,true]){
    for(const [x,z] of [[415,971],[580,1010],[-455,671],[70,30]]){
      cam.position.set(x,4,z)
      cam.updateMatrixWorld()
      for(const entry of group){
        entry.update?.(.21,.5,true,high)
        entry.quality?.(high)
        entry.prepareView?.(cam)
      }
      root.updateMatrixWorld()
    }
  }
  root.traverse(node=>{
    for(const a of [node.geometry,node.material,node.customDepthMaterial,node.isInstancedMesh&&node]){
      if(!a||owned.has(a))continue
      owned.set(a,0)
      a.addEventListener('dispose',()=>owned.set(a,owned.get(a)+1))
    }
  })
  assert.ok(owned.size>20)
  for(const entry of group)entry.dispose()
  assert.equal(root.children.length,0)
  for(const [resource,released] of owned)assert.equal(released,1,resource.name||resource.type)
})

test('visible lodging is trimmed back without moving mapped footprints or cutting through a T junction',async()=>{
  const {reserveFrontage}=await load('workers/easement')
  const s={a:{x:0,z:0},b:{x:34,z:0},width:14,length:34,layer:0,sidewalk:true}
  const house=[{x:5,z:6},{x:22,z:6},{x:22,z:20},{x:5,z:20}]
  const result=reserveFrontage(house,[s])
  near(Math.min(...result.map(p=>p.z)),9.76)
  near(Math.max(...result.map(p=>p.z)),20)
  near(house[0].z,6)
  const behind=house.map(p=>({x:p.x+37,z:p.z}))
  assert.equal(reserveFrontage(behind,[s]),behind)
  for(const layer of [2,-1])assert.equal(reserveFrontage(house,[{...s,layer}]),house)
})
