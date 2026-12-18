import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import fs from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createServer} from 'vite'
import {ShaderLib} from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {TileMaterials}=await load('visuals/materials')
const {blocksOf,districtOf}=await load('map/manhattan')
const {unpackDistrict}=await load('map/archive')
const {assemble}=await load('workers/assemble')
const {ShibuyaShells}=await load('workers/shibuyaShells')
const frame=new LocalFrame()
const read=name=>Uint8Array.from(gunzipSync(fs.readFileSync('src/data/'+name+'.bin'))).buffer
const archive=unpackDistrict(read('atlas/tokyo')),surveys=blocksOf(read('city/shibuya-shells'))
function surveyJob(key,packet){
 const id={x:key%32768,y:key>>15,z:15}
 const sourceId={x:id.x>>1,y:id.y>>1,z:14}
 const bytes=archive.get((sourceId.y<<14)+sourceId.x).slice().buffer
 return {id,sourceId,source:'archive',size:frame.tileGroundSize(id),bytes,buildings:packet.slice().buffer}
}

test('Shibuya packets preserve common measured ridges, ground-floor height and true chart orientation',()=>{
  const owners=new Set(),first=new Map(),beacons=[]
  assert.equal(surveys.size,4)
  let clipped=0,lit=0
  for(const [key,p] of surveys){
    const job=surveyJob(key,p),t=frame.tileTransform(job.id)
    assert.equal(districtOf(job.id),'shibuya')
    const shells=new ShibuyaShells(job.buildings)
    const mesh={positions:new Float32Array(),normals:new Float32Array(),colors:new Float32Array(),indices:new Uint32Array()}
    const builder={beacon({x,z},h){beacons.push([x,z,h])}}
    for(let i=0;i<643;i++){
      const cut=shells.take(i,-t.x/t.scale,-t.z/t.scale,1/t.scale,i,builder)
      if(!cut)continue
      assert.ok(cut>=1 && cut<5.1)
      if(owners.has(i))clipped++
      owners.add(i)
      assert.equal(shells.take(i,0,0,1,i,builder),undefined)
    }
    shells.append(mesh)
    for(let i=0;i<mesh.positions.length/3;i++){
      const l=i*3,id=mesh.facade[i*4+3]
      const x=mesh.positions[l],y=mesh.positions[l+1],z=mesh.positions[l+2]
      assert.ok(x>=-.009 && z>=-.009 && x<=job.size+.009 && z<=job.size+.009)
      assert.ok(Math.abs(Math.hypot(mesh.normals[l],mesh.normals[l+1],mesh.normals[l+2])-1)<1e-5)
      const height=mesh.facade[i*4+2]/32
      if(first.has(id))assert.equal(height,first.get(id))
      first.set(id,height)
      assert.ok(y<=height+.02)
      if(mesh.normals[l+1]>.94)lit++
    }
  }
  assert.equal(owners.size,643)
  assert.equal(clipped,24)
  assert.ok(lit>40000)
  assert.ok(Math.max(...beacons.map(t=>t[2]))>230.9)
  const webp=fs.readFileSync('src/data/city/shibuya-cladding.webp')
  assert.equal(webp.toString('ascii',8,16),'WEBPVP8 ')
  assert.equal(webp.readUint16LE(26),2560)
  assert.equal(webp.readUint16LE(28),2560)
  assert.ok(webp.byteLength<2200000)
})

test('street view uses a single compact building batch and keeps the same road graph when the LoD2 packet is missing',()=>{
  const id=frame.tileAt(0,0),k=id.y*32768+id.x
  const job=surveyJob(k,surveys.get(k))
  const out=assemble(job)
  // Several parcels are reserved for 109 and the hand modelled shops.
  assert.ok(out.envelopes>=490 && out.envelopes<502)
  const m=out.meshes.buildings
  assert.ok(m.wallStarts.length>8500)
  assert.equal(m.normals.constructor,Int8Array)
  assert.equal(m.colors.constructor,Uint8Array)
  assert.equal(m.uvs.length*3,m.positions.length*2)
  assert.equal(m.facade.length*3,m.positions.length*4)
  assert.ok(m.positions.every(Number.isFinite))
  assert.ok(m.indices.every(j=>j*3<m.positions.length))
  let survey=0,mapped=0
  for(let j=0;j<m.uvs.length;j+=2){
    const u=-13-m.uvs[j],v=-13-m.uvs[j+1]
    if(u<0||u>1||v<0||v>1)continue
    survey++
    if(!u)assert.equal(v,0)
    else if(v>0)mapped++
  }
  assert.ok(survey>155000 && mapped>71000 && mapped<survey)
  for(const j of m.wallStarts)assert.ok(j*3+11<m.positions.length && m.uvs[2*j+1]>-10)
  const fallback=assemble({...job,buildings:job.buildings.slice(0,-2)})
  assert.equal(fallback.envelopes,undefined)
  assert.equal(fallback.surveyCount,out.surveyCount)
  assert.deepEqual(fallback.centerlines,out.centerlines)
  assert.deepEqual(fallback.plan,out.plan)
  assert.ok(fallback.meshes.buildings.indices.length>90000)
})

test('tiles share a single survey material and no image or late decode survives district or quality changes',t=>{
  const before=globalThis.Image,images=[]
  t.after(()=>{if(before)globalThis.Image=before;else delete globalThis.Image})
  globalThis.Image=class {
    constructor(){images.push(this)}
    removeAttribute(name){delete this[name]}
  }
  const m=new TileMaterials(4),shader={...ShaderLib.standard,uniforms:{}}
  t.after(()=>m.dispose())
  const scans=()=>images.filter(f=>f.src?.includes('shibuya-cladding'))
  m.buildings.onBeforeCompile(shader)
  const {uTokyoAlbedo:map,uTokyoReady:ready}=shader.uniforms
  assert.equal(scans().length,0)
  m.envelope(true);m.envelope(true)
  assert.equal(scans().length,1)
  scans()[0].onload()
  let released=0
  map.value.addEventListener('dispose',()=>released++)
  m.envelope(false)
  assert.ok(ready.value)
  m.setQuality('fast')
  assert.equal(released,1)
  assert.equal(map.value,null)
  m.setQuality('high')
  const late=scans().at(-1).onload
  m.envelope(false)
  late()
  assert.equal(ready.value,false)
  m.envelope(true)
  scans().at(-1).onload()
  map.value.addEventListener('dispose',()=>released++)
  m.dispose()
  assert.equal(released,2)
  assert.equal(map.value,null)
  assert.equal(ready.value,false)
})

test('Shibuya valley, neighbouring worker tiles, sloping ground LOD and rebases keep one height datum',async()=>{
  const {Grade}=await load('map/grade')
  const {hillside}=await load('core/hillside')
  const {Mesh,Raycaster,Vector3}=await import('three')
  const local=new LocalFrame(),grade=Grade.at(local,true)
  const same=(a,b)=>assert.ok(Math.abs(a-b)<.0002,`${a} != ${b}`)
  assert.ok(grade.valley)
  assert.equal(grade.n,256)
  for(const [x,z] of [[0,0],[-69,-21],[151,153],[53,-331],[225,74]])same(grade.elevation(x,z),0)
  assert.ok(grade.elevation(-300,0)>8.5)
  const ground=hillside(grade),mesh=new Mesh(ground)
  const down=new Vector3(0,-1,0)
  for(const [x,z] of [[0,0],[2090.5,303.21],[-1631.25,-962.207]]){
    ground.userData.restrict(x,z,false)
    assert.ok(ground.drawRange.count<70000)
    // Normalising an unused vertex after collapsing flat strips turned
    // parts of the station plaza pitch black on software WebGL.
    const normal=ground.attributes.normal
    for(const k of ground.index.array.subarray(0,ground.drawRange.count)){
      if(!(normal.getY(k)>.87))assert.fail('Invalid ground normal at '+k)
    }
    for(let j=0;j<18;j++){
      const a=x-236.038+29.6*j,b=z+127.14-16.6*j
      const [hit]=new Raycaster(new Vector3(a,300,b),down).intersectObject(mesh)
      same(hit.point.y,grade.elevation(a,b))
    }
  }
  ground.dispose();mesh.material.dispose()
  for(const [key,packet] of surveys){
    const {id,size}=surveyJob(key,packet)
    const t=local.tileTransform(id),chart=Grade.tile(id,size,true)
    for(let j=0;j<40;j++){
      const x=j<20?size:size*(j-20)/20,z=j>=20?size:j*size/20
      same(chart.elevation(x,z),grade.elevation(x*t.scale+t.x,z*t.scale+t.z))
    }
  }
  const before=grade.elevation(1954.8,781.81)
  assert.ok(local.rebaseIfNeeded(1954.8,781.81))
  same(Grade.at(local,true).elevation(0,0),before)
})

test('Tokyo skyline keeps surveyed ridges behind the real city, culls the far low rise band and frees its buffers',async()=>{
  const {wardSkyline}=await load('visuals/stationHorizon')
  const {PerspectiveCamera}=await import('three')
  const data=read('city/shibuya-skyline'),abort=new AbortController()
  const b=await wardSkyline(data,{},abort.signal)
  const m=b.mesh,g=m.geometry
  let freed=0
  g.addEventListener('dispose',()=>freed++)
  m.material.addEventListener('dispose',()=>freed++)
  const {position,parcel}=g.attributes
  assert.ok(position.count>180000)
  let crowns=0,yoyogi=0,station=0
  for(let i=0;i<position.count;i++){
    if(parcel.getY(i)!==5)continue
    const x=position.getX(i)/8,z=position.getZ(i)/8
    crowns++
    if(x>-682 && x<163 && z>-2011 && z< -1203)yoyogi++
    if(Math.abs(x)<90 && Math.abs(z)<100)station++
    assert.ok(parcel.getX(i)>=5*8&&parcel.getX(i)<24*8)
  }
  assert.equal(crowns,7000*8)
  assert.ok(yoyogi>4900 && station<82)
  assert.ok(g.index.array.length>616000)
  assert.ok(g.index.array.every(k=>k<g.attributes.position.count))
  assert.ok(b.covers(42,-540,75))
  assert.ok(!b.covers(913,-2976,150))
  const camera=new PerspectiveCamera(58,1.7,.1,8500)
  camera.position.set(0,2.58,0)
  camera.lookAt(500,12,-730)
  camera.updateMatrixWorld()
  b.prepare(camera)
  const high=g.drawRange.count
  assert.ok(high>12000 && high<g.index.array.length*.64)
  b.prepare(camera,false)
  assert.ok(g.drawRange.count<high && g.drawRange.count>10000)
  b.dispose()
  assert.equal(freed,2)
  abort.abort()
  assert.equal(await wardSkyline(data,{},abort.signal),undefined)
  await assert.rejects(wardSkyline(data.slice(0,-2),{},new AbortController().signal))
})

test('aerial ground colour is optional, follows the quality setting and cancels stale uploads',async t=>{
  const {groundFinish}=await load('visuals/sky')
  const {GroundLight}=await load('visuals/groundLight')
  const before=globalThis.Image,images=[]
  t.after(()=>{if(before)globalThis.Image=before;else delete globalThis.Image})
  globalThis.Image=class {
    constructor(){images.push(this)}
    removeAttribute(name){delete this[name]}
  }
  const light=new GroundLight(),floor=groundFinish(light)
  const shader={...ShaderLib.lambert,uniforms:{}}
  t.after(()=>{floor.material.dispose();floor.land.dispose();light.dispose()})
  floor.material.onBeforeCompile(shader)
  const {uForest,uForestReady,uForestArea}=shader.uniforms
  assert.equal(uForestArea.value,floor.survey)
  assert.equal(uForest.value,null)
  floor.land.enable(true)
  const stale=images.at(-1).onload
  floor.land.enable(false)
  stale()
  assert.equal(uForestReady.value,false)
  floor.land.enable(true)
  images.at(-1).onload()
  assert.equal(uForestReady.value,true)
  let releases=0
  uForest.value.addEventListener('dispose',()=>releases++)
  floor.land.dispose()
  floor.land.dispose()
  assert.equal(releases,1)
  assert.equal(uForestReady.value,false)
  assert.equal(uForest.value,null)
})

test('aerial inspection keeps glass, street props and the aperture at coherent ranges', async()=>{
  const {Sightline}=await load('visuals/sightline')
  const {StreetView}=await load('map/visibility')
  const {PerspectiveCamera,Group}=await import('three')
  const c=new PerspectiveCamera(54,1.67,.35,2600),v=new StreetView(),s=new Sightline()
  c.position.set(-49,89,65);c.lookAt(0,1,0)
  c.updateMatrixWorld()
  s.update(c,0,.35,0)
  assert.equal(s.target.value.w,2)
  c.lookAt(-89,8,-30);c.updateMatrixWorld()
  s.update(c,0,.35,0)
  assert.equal(s.target.value.w,0)
  c.position.set(0,151,24);c.lookAt(0,0,0)
  c.updateMatrixWorld()
  v.update(c,.0035);v.inTile(new Group())
  assert.ok(!v.fixture(0,1,19,94,false))
  assert.ok(v.fixture(0,1,7,340,false))
  c.fov=18;c.updateProjectionMatrix();v.update(c,.0035)
  assert.ok(v.fixture(0,1,19,94,false))
})

test('all three Shibuya departure orbits keep the line to the crossing clear of measured roofs',async()=>{
  const {Airspace}=await load('map/airspace')
  const {Flight}=await load('core/drone')
  const {buildLive}=await load('workers/decode')
  const tiles=Array.from(surveys,([key,p])=>buildLive({
    ...surveyJob(key,p),buildings:undefined,planOnly:true,
  }))
  const anchor={x:3.35,y:.35,z:-1}
  const grid=new Airspace(anchor,frame,tiles)
  const pilot=new Flight(grid,0,{x:-anchor.x,z:-anchor.z})
  for(let i=0;i<3;i++){
    pilot.reset(i)
    pilot.circle()
    let blocked=0,furthest=0
    const start=pilot.point.clone()
    for(let j=0;j<430;j++){
      pilot.step(.1)
      const p=pilot.point
      furthest=Math.max(furthest,p.distanceTo(start))
      assert.ok(p.y>grid.floor(p.x,p.z)+5.998)
      for(let line=8;line<=40;line++){
        const t=line/40
        if(grid.floor(p.x*t,p.z*t)>t*p.y){
          blocked++
          break
        }
      }
    }
    assert.ok(furthest>110)
    assert.equal(blocked,0,`station orbit ${i}`)
  }
})
