import { test,after } from 'node:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { Group,PerspectiveCamera,Vector3 } from 'three'
import { createServer } from 'vite'

const server=await createServer({appType:'custom',server:{middlewareMode:true,ws:false,hmr:false}})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {CameraRig}=await load('core/cameraRig')
const {readTownhouses,parisPin}=await load('workers/etoile')
const {buildLive}=await load('workers/decode')
const {RoadIndex}=await load('map/roadIndex')
const {unpackDistrict}=await load('map/archive')
const {offChart,precincts}=await load('map/woodland')
const {inventory}=await load('visuals/avenueTrees')
const {branching}=await load('visuals/arbor')
const {candelabra}=await load('visuals/lanterns')
const {boulevards}=await load('visuals/boulevards')
const {GroundLight}=await load('visuals/groundLight')
const {esplanade}=await load('visuals/ceremonial')
const {Structure}=await load('visuals/structure')
const {Fabric}=await load('visuals/fabric')
const frame=new LocalFrame(parisPin.lon,parisPin.lat)
const pin=frame.tileAt(0,0)
const file=gunzipSync(readFileSync('src/data/atlas/paris.bin'))
const raw=unpackDistrict(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength))
function build(dx,dz,planOnly=false) {
  const id={x:pin.x+dx,y:pin.y+dz,z:pin.z}
  const sourceId={x:id.x>>1,y:id.y>>1,z:14}
  const bytes=raw.get((sourceId.y<<14)+sourceId.x).slice().buffer
  return buildLive({id,size:frame.tileGroundSize(id),bytes,sourceId,source:'archive',planOnly})
}
const index=new RoadIndex({onCenterlines(fn) {
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++) {
    const tile=build(i,j,true)
    fn({type:'load',tile:tile.id,source:'archive',lines:tile.centerlines})
  }
  return ()=>{}
}},frame)
after(()=>index.dispose())

test('municipal building sections preserve outlines, roof pitches and the window seed',()=>{
  const records=readTownhouses().flatMap(b=>b.levels)
  assert.equal(records.length,844)
  assert.equal(records.filter(p=>p.slate.length).length,509)
  assert.ok(records.every(p=>p.polygons[0][0].length>=3))
  const home=build(0,0)
  const {buildings,roads}=home.meshes
  assert.ok(home.surveyCount>=390)
  const pitched=buildings.wallStarts.filter(j=>buildings.facade[4*j+3]&4096)
  assert.ok(pitched.length>300)
  assert.ok(buildings.facade.every((v,i)=>i%4!==3||v<8192))
  assert.ok(buildings.uvs.some((v,i)=>i%2&&v< -8))
  assert.ok(buildings.positions.every(Number.isFinite))
  assert.ok(roads.positions.every(Number.isFinite))
  assert.ok(roads.roadInfo.some((v,i)=>i%3===2&&v===-2))
  assert.ok(roads.roadInfo.some((v,i,a)=>i%3===2&&v===1&&a[i-1]===0))
})

test('a mansard and its courtyard keep the correct plan area across a cut edge',async()=>{
  const {mansard}=await load('workers/mansard')
  const square=(a,b)=>[{x:a,z:a},{x:b,z:a},{x:b,z:b},{x:a,z:b}]
  for (const size of [16,25]){
    const tri=[],points=[]
    const batch={indices:tri,vertex(p){return points.push(p)-1}}
    mansard(batch,[square(0,20),square(8,12)],[ [square(1.5,18.5),square(6.5,13.5)] ],24,size,208)
    let total=0
    for(let i=0;i<tri.length;i+=3) {
      const [a,b,c]=tri.slice(i,i+3).map(j=>points[j])
      const x=(a.x+b.x+c.x)/3,z=(a.z+b.z+c.z)/3
      assert.ok(x<=8||x>=12||z<=8||z>=12)
      total+=Math.abs((a.x-b.x)*(c.z-b.z)-(a.z-b.z)*(c.x-b.x))/2
    }
    assert.ok(Math.abs(total-(Math.min(20,size)**2-16))<.001)
  }
})

test('Étoile ring, survey cuts and twelve radiating streets survive clipping into neighbouring tiles',()=>{
  const ways=index.query(3,2,78).filter(h=>h.line.name==='Place Charles de Gaulle'&&!h.line.layer)
  assert.ok(ways.length>=12)
  for(const hit of ways)assert.ok(Math.abs(hit.width-27.2)<.02)
  for(const a of [-2.696,-2.167,-1.704,-1.124,-.554,-.095,.463,.988,1.449,2.013,2.584,3.074]){
    const x=3+Math.cos(a)*119,z=2+Math.sin(a)*119
    const hits=index.query(x,z,20).filter(h=>!h.line.layer && h.width>9 && h.distance<9)
    assert.ok(hits.length,'No approach at '+a)
  }
  const segments=index.query(0,0,330)
  assert.ok(segments.every(h=>h.length>0 && Number.isFinite(h.width)))
})

test('lanterns and avenue trees have radial clearance from every surface corridor',()=>{
  const lights=candelabra('paris'),trees=inventory('paris')
  for(const [id,n,l] of [['paris',1308,470],['eiffel',3649,629],['san-francisco',776,0]]){
    const woods=inventory(id)
    assert.equal(woods.length,n)
    assert.equal(candelabra(id).length,l)
    assert.ok(woods.every(t=>t.d>=.084 && t.height>=3.6 && t.r>0 && t.species>=0 && t.species<=6))
  }
  assert.ok(lights.some(t=>t.kind===4&&t.h===10))
  for(const [items,expected,margin] of [[lights,235,.28],[trees,585,.7]]) {
    let n=0
    for(const {x,z} of items) {
      if(Math.hypot(x,z)>=238)continue
      for(const hit of index.query(x,z,36)){
        if(hit.line.layer||hit.line.brunnel)continue
        assert.ok(hit.distance-hit.width/2>margin)
      }
      n++
    }
    assert.equal(n,expected)
  }
})

test('inventory masks track the surveyed centre and remain identical after floating-origin shifts',()=>{
  for(const {id,site,radius,lon,lat} of precincts) {
    const f=new LocalFrame(site.lon,site.lat)
    const p=f.toLocal(lon,lat),tile=f.tileAt(p.x,p.z),t=f.tileTransform(tile)
    const x=(p.x-t.x)/t.scale,z=(p.z-t.z)/t.scale
    const input=new Float32Array([x,z,.25,1,x+radius+21,z,.32,.98])
    const kept=offChart(input,f,tile)
    assert.deepEqual(kept,input.slice(4))
    f.rebaseIfNeeded(2218,0)
    assert.deepEqual(offChart(input,f,tile),kept)
    if (id==='san-francisco')assert.deepEqual(offChart(input,f,tile,true),input)
  }
})

test('three crown levels share diameter coordinates and decrease in triangle count',()=>{
  let last=Infinity
  for(const band of [0,1,2]){
    const mesh=branching(band)
    assert.ok(mesh.index.count<last)
    last=mesh.index.count
    assert.ok(mesh.attributes.girth.array.some(x=>x>.35))
    for(const b of Object.values(mesh.attributes)){
      assert.equal(b.count,mesh.attributes.position.count)
      assert.ok(b.array.every(Number.isFinite))
    }
    mesh.dispose()
  }
})

test('esplanade visitors stay on the central pavement and outside the stone piers',()=>{
  const walk=esplanade(new Group(),new Structure(),new Fabric())
  assert.equal(walk.poses.length,100)
  const {tracks}=walk
  for(const t of tracks) {
    const dist=Math.hypot(t.x-3,t.z-2)
    const align=(t.x-3)*t.s+(t.z-2)*t.c
    const farthest=Math.hypot(Math.abs(align)+t.run/2,Math.sqrt(Math.max(0,dist**2-align**2)))+t.r
    assert.ok(farthest<51)
    assert.ok(dist-t.r>14.5)
  }
})

test('precinct batches compact at runtime, cast light and dispose every instance, map and material',t=>{
  const prev=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},
  })})}
  t.after(()=>{if(prev)globalThis.document=prev;else delete globalThis.document})
  const scene=new Group(),stage=boulevards('paris'),camera=new PerspectiveCamera(63,1.5)
  scene.add(stage.root)
  camera.position.set(-84,2.6,-19)
  camera.updateMatrixWorld()
  stage.update(.02,.7,true,true)
  stage.prepareView(camera)
  const near=stage.root.getObjectByName('Avenue trees · scaffold limbs')
  assert.ok(near.count>5)
  stage.update(.02,0,false,false)
  stage.prepareView(camera)
  assert.equal(near.count,0)
  const field=new GroundLight()
  assert.ok(field.setField(stage.field))
  assert.ok(!field.setField(stage.field))
  field.update(-84,-19,[],true,true)
  const data=field.texture.image.data
  assert.ok(data.some((v,i)=>i%4===3&&v>111))
  assert.ok(data.some((v,i)=>i%4===2&&v>121))
  field.setField(undefined)
  field.update(-84,-19,[],true,true)
  assert.ok(!data.some(v=>v!==0))
  field.dispose()
  const resources=new Map()
  stage.root.traverse(o=>{
    if(o.isInstancedMesh)resources.set(o,0)
    for(const r of [o.geometry,o.material,o.customDepthMaterial,o.material?.map])if(r)resources.set(r,0)
  })
  for(const [r] of resources)r.addEventListener('dispose',()=>resources.set(r,resources.get(r)+1))
  stage.dispose()
  for(const [r,n] of resources)assert.equal(n,1,r.name)
  assert.equal(scene.children.length,0)
})

test('the across-traffic arrival camera is shift invariant and yields to wheel input',()=>{
  const camera=new PerspectiveCamera(59,1.7),rig=new CameraRig(camera)
  const p=new Vector3(-52.36,.36,-36.89)
  rig.arrive('paris')
  rig.follow(p,-2.529,.016,true,0,-1,27.2)
  const old=camera.position.clone().sub(p)
  const dir=new Vector3().subVectors(p,camera.position).setY(0).normalize()
  const target=new Vector3(3,0,2).sub(p).setY(0).normalize()
  assert.ok(target.dot(dir)>.91)
  rig.shift(2001,631)
  p.add(new Vector3(2001,0,631))
  rig.follow(p,-2.529,.016,false,0,-1,27.2)
  assert.ok(old.distanceTo(camera.position.clone().sub(p))<1e-5)
  for(let i=0;i<180;i++)rig.follow(p,-2.529,1/60,false,12,-1,27.2)
  const moving=new Vector3().subVectors(p,camera.position).setY(0).normalize()
  const forward=new Vector3(Math.sin(-2.529),0,-Math.cos(-2.529))
  assert.ok(moving.dot(forward)>.996)
  assert.ok(moving.dot(dir)<.44)
})
