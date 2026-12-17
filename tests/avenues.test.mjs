import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'
import { Group, PerspectiveCamera } from 'three'
import { VectorTile } from '@mapbox/vector-tile'
import Pbf from 'pbf'

const server=await createServer({server:{middlewareMode:true,ws:false,hmr:false},appType:'custom'})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {LocalFrame}=await load('core/geo')
const {midtown,midtownSite,walls}=await load('map/avenues')
const {Strollers,circulate}=await load('visuals/strollers')
const {pedestrianMall}=await load('visuals/broadway')
const {Structure}=await load('visuals/structure')
const {Fabric}=await load('visuals/fabric')
const {crossingSignals}=await load('visuals/signals')
const {RoadConstraint}=await load('vehicle/roadConstraint')
const {RoadIndex}=await load('map/roadIndex')
const {unpackDistrict}=await load('map/archive')
const {buildLive}=await load('workers/decode')

const frame=new LocalFrame(midtown.lon,midtown.lat)
const id=frame.tileAt(0,0),t=frame.tileTransform(id)
const src={x:id.x>>1,y:id.y>>1,z:14}
const archive=gunzipSync(readFileSync('src/data/atlas/new-york.bin'))
const bytes=unpackDistrict(archive.buffer.slice(archive.byteOffset,archive.byteOffset+archive.byteLength)).get((src.y<<14)+src.x)
const buildings=new VectorTile(new Pbf(bytes)).layers.building
const pos=frame.tilePosition(src),size=frame.tileSize(src.z)/buildings.extent
function chart() {
  const features=[]
  for(let i=0;i<buildings.length;i++){
    const f=buildings.feature(i)
    for(const ring of f.loadGeometry()) {
      const points=ring.map(p=>({x:pos.x+p.x*size,z:pos.z+p.y*size}))
      if(!points.some(p=>p.x<155&&p.x>-165&&p.z>-212&&p.z<246))continue
      features.push({points,top:f.properties.render_height,base:f.properties.render_min_height||0})
    }
  }
  return features
}
const blocks=chart()
const streets=new RoadIndex({onCenterlines(fn){
  const {centerlines}=buildLive({id,size:frame.tileGroundSize(id),source:'archive',sourceId:src,
    bytes:bytes.slice().buffer,planOnly:true})
  fn({type:'load',tile:id,source:'archive',lines:centerlines})
  return ()=>{}
}},frame)
after(()=>streets.dispose())

test('theatre screens follow real wall ends and only the staircase, two tower sections and mast get special geometry',()=>{
  for(const [name,[x,z,X,Z]] of Object.entries(walls)){
    const near=(p,x,z)=>Math.hypot(p.x-x,p.z-z)<.081
    assert.ok(blocks.some(b=>b.points.some(p=>near(p,x,z))&&b.points.some(p=>near(p,X,Z))),name)
  }
  const site=midtownSite(id)
  const special=blocks.map(b=>site(b.points.map(({x,z})=>({x:(x-t.x)/t.scale,z:(z-t.z)/t.scale})),b.top,b.base))
    .filter(Boolean).sort()
  assert.deepEqual(special,['mast','stairs','tower','tower'])
  assert.equal(midtownSite({...id,x:id.x+1}),undefined)
})

test('Seventh Avenue start faces south and is clear of West 45th Street',()=>{
  const c=new RoadConstraint(streets,1.12)
  c.reset(0,'new-york')
  const m=c.step({x:0,z:0,vx:0,vz:0,heading:0},0)
  assert.equal(c.road?.line.name,'7th Avenue')
  assert.ok(Math.cos(m.heading)<-.8)
  assert.ok(m.x>4 && m.x<9 && m.z<-12 && m.z>-15)
  assert.ok(streets.query(m.x,m.z,25).every(s=>s.line.name==='7th Avenue'||s.distance>s.width/2+9))
})

function inside(x,z,ring){
  let hit=false
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],b=ring[j]
    if((a.z>z)!==(b.z>z)&&x<(b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x)hit=!hit
  }
  return hit
}

test('plaza loops stay on the pedestrian blocks, return smoothly and remain clear of every mapped ground floor',()=>{
  const crowd=new Strollers(new Group())
  pedestrianMall(new Structure(),crowd)
  assert.equal(crowd.tracks.length,109)
  const paths=new Set()
  for(const track of crowd.tracks) {
    const key=track.x+'/'+track.z
    if(paths.has(key))continue
    paths.add(key)
    const p={}
    const samples=Math.ceil(track.lap*3)
    for(let i=0;i<=samples;i++){
      const prev={...p}
      circulate(track,i/samples*track.lap/track.speed,p)
      if(i) {
        assert.ok(Math.hypot(p.x-prev.x,p.z-prev.z)<.335)
        assert.ok(Math.cos(p.yaw-prev.yaw)>.87)
      }
      assert.ok(streets.query(p.x,p.z,10).every(h=>h.line.layer||h.distance>h.width/2+2))
      for (const block of blocks) if(block.base<2 && block.top>1) assert.ok(!inside(p.x,p.z,block.points))
    }
  }
})

test('the moving near and far crowds share a meter chart and retire buffers when toggled off',()=>{
  const group=new Group(),crowd=new Strollers(group)
  const m=new Structure(),cloth=new Fabric()
  pedestrianMall(m,crowd,cloth)
  cloth.flag(m,0,0,10,0,3,'US')
  const canopy=cloth.build(group)
  const owned=new Set([group.children[0].geometry,group.children[0].material])
  const cam=new PerspectiveCamera(75,1.93,.1,300)
  cam.position.set(8,3,-17);cam.lookAt(-41,1,75);cam.updateMatrixWorld()
  crowd.update(.16,true,true)
  crowd.prepareView(cam)
  let n=0
  for(const obj of group.children) {
    assert.ok(obj.geometry.getAttribute('position').array.every(Number.isFinite))
    if(!obj.isInstancedMesh)continue
    assert.ok(obj.count>0)
    n+=obj.count
    owned.add(obj);owned.add(obj.geometry);owned.add(obj.material)
  }
  assert.ok(n>15&&n<109)
  let released=0
  for (const obj of owned) obj.addEventListener('dispose',()=>released++)
  crowd.update(.16,false,false)
  canopy.dispose();crowd.dispose()
  assert.equal(group.children.length,0)
  assert.equal(released,8)
})

test('regional signal changes preserve the time uniforms and retire the previous casting exactly once',()=>{
  const m=crossingSignals()
  let disposed=0
  m.seconds.value=11
  const counts=[]
  for(const code of ['JP','US','FR']) {
    m.setRegion(code)
    const g=m.geometry
    counts.push(g.getAttribute('position').count)
    g.addEventListener('dispose',()=>disposed++)
    m.setRegion(code)
    assert.equal(m.geometry,g)
    assert.equal(m.seconds.value,11)
  }
  assert.equal(new Set(counts).size,3)
  m.geometry.dispose();m.material.dispose()
  assert.equal(disposed,3)
})
