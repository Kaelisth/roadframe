import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'
import { PerspectiveCamera,Euler,Vector3,Mesh,Raycaster } from 'three'

const server=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false}})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {Grade,GRADE_N}=await load('map/grade')
const {LocalFrame}=await load('core/geo')
const {DEPARTURES}=await load('core/cities')
const {hillside}=await load('core/hillside')
const {drape}=await load('workers/drape')
const {CameraRig}=await load('core/cameraRig')
const {setIncline}=await load('vehicle/attitude')
const {unpackDistrict}=await load('map/archive')
const {assemble}=await load('workers/assemble')

const city=DEPARTURES.find(d=>d.id==='san-francisco')
const frame=()=>new LocalFrame(city.lon,city.lat)
const height=Grade.at(frame())
const nearly=(a,b,d=1e-4)=>assert.ok(Math.abs(a-b)<d,`${a} != ${b}`)
test('Nob Hill heights agree between world, neighbouring z15 cells, resets and projected ground',()=>{
  const f=frame(),id=f.tileAt(0,0)
  assert.equal(Grade.at(new LocalFrame()),undefined)
  assert.ok(height.elevation(0,0)>5 && height.elevation(0,0)<9)
  assert.ok(height.elevation(-780,-67)-height.elevation(0,0)>68)
  for(const p of [height.lowX,height.highX]) nearly(height.elevation(p,0),0)
  const base=f.tileTransform(id),chart=Grade.tile(id,f.tileGroundSize(id))
  const east={...id,x:id.x+1},right=Grade.tile(east,f.tileGroundSize(east))
  const geo=hillside(height),hills=new Mesh(geo)
  assert.equal(geo.attributes.position.count,(GRADE_N+3)**2)
  const down=new Vector3(0,-1,0)
  for(let i=1;i<45;i++){
    const off=i/46
    const x=base.x+f.tileSize(id.z),z=base.z+f.tileSize(id.z)*off
    const y=chart.elevation(f.tileGroundSize(id),f.tileGroundSize(id)*off)
    nearly(y,right.elevation(0,f.tileGroundSize(east)*off))
    nearly(y,height.elevation(x,z))
    const eye=new Vector3(19.3-i*23.141,340,35.36-i*8.777)
    const [hit]=new Raycaster(eye,down).intersectObject(hills)
    nearly(hit.point.y,height.elevation(eye.x,eye.z))
  }
  const point=f.toGeo(-500,-114)
  const delta=f.rebaseIfNeeded(-2093,23)
  assert.equal(delta.x,2093)
  const rebased=Grade.at(f)
  // The latitude correction changes too. Compare the same physical point.
  const p=f.toLocal(point.lon,point.lat)
  nearly(rebased.elevation(p.x,p.z),height.elevation(-500,-114),1e-7)
  geo.dispose()
  hills.material.dispose()
})

test('paved triangles, curbs, stripes and the ground have exactly the same piecewise slope',()=>{
  const f=frame(),id=f.tileAt(0,0)
  const p=gunzipSync(readFileSync('src/data/atlas/san-francisco.bin'))
  const raw=unpackDistrict(p.buffer.slice(p.byteOffset,p.byteOffset+p.byteLength))
  const parent={x:id.x>>1,y:id.y>>1,z:14}
  const bytes=raw.get((parent.y<<14)+parent.x).slice().buffer
  const size=f.tileGroundSize(id)
  const {meshes}=assemble({id,source:'archive',sourceId:parent,size,bytes})
  const g=Grade.tile(id,size)
  const {buildings,roads}=meshes
  assert.ok(buildings.footings.length===buildings.wallStarts.length)
  assert.ok(buildings.footings.some(y=>y>15))
  assert.ok(roads.indices.length>90000)
  const xz=roads.positions, ix=roads.indices
  let peak=0
  for(let i=0;i<ix.length;i+=3) {
    let ux=0,uz=0,at=0
    for(let n=0;n<3;n++){
      const k=ix[i+n]*3,x=xz[k],z=xz[k+2]
      ux+=x;uz+=z
      at+=g.elevation(x,z)
    }
    peak=Math.max(peak,Math.abs(at/3-g.elevation(ux/3,uz/3)))
  }
  assert.ok(peak<.0001,'lift mismatch in metres '+peak)
  assert.ok(roads.normals.some((x,i)=>!(i%3)&&x>8))
  assert.ok(roads.positions.every(Number.isFinite))
  assert.ok(roads.uvs.every(Number.isFinite))
})

test('draping interpolates a long route and keeps vertical checkpoints vertical',()=>{
  const positions=[-754,.37,-75,-754,4,-75,0,.37,-192]
  const values=[0,0,1]
  const indices=[0,1,2]
  drape({indices,positions,normals:[],cut(a,b,t){
    for(let k=0;k<3;k++)positions.push(positions[a*3+k]*(1-t)+positions[b*3+k]*t)
    values.push(values[a]*(1-t)+values[b]*t)
    return values.length-1
  }},height)
  assert.ok(indices.length>100)
  nearly(positions[4]-positions[1],3.63)
  for(let i=0;i<values.length;i++)nearly(positions[i*3],-754*(1-values[i]))
  const cuts=new Set()
  height.breaks(-754,-75,754,-117,cuts)
  assert.ok(cuts.size>=24)
  for(const q of cuts)assert.ok(values.some(v=>Math.abs(v-q)<1e-6))
})

test('upright suspension, bumper and pursuit eyes share the local road pitch',()=>{
  const car=new Vector3(-589,height.elevation(-589,-99)+.36,-99)
  const cam=new PerspectiveCamera(56,1.55),rig=new CameraRig(cam),a=1.41
  rig.grade=height
  const angles=new Euler()
  setIncline(angles,height,car.x,car.z,-a)
  const front=new Vector3(0,0,-1).applyEuler(angles)
  assert.ok(front.y<-.066)
  const dir=front.clone().setY(0).normalize()
  nearly(front.y/Math.hypot(front.x,front.z),height.rise(car.x,car.z,dir.x,dir.z))
  for (const mode of ['chase','cockpit','tiltshift']){
    rig.setMode(mode)
    rig.follow(car,a,1/60,true,19,-1,14)
    assert.ok(cam.position.y>height.elevation(cam.position.x,cam.position.z)+.9)
    if(mode==='cockpit')assert.ok(cam.getWorldDirection(new Vector3()).y<-.09)
  }
  setIncline(angles,undefined,0,0,-a)
  assert.equal(angles.x,0)
  assert.equal(angles.z,0)
})

test('GPU walking spans follow a single sidewalk triangle through turnarounds on steep slopes',()=>{
  let truncated=0
  for(let i=0;i<192;i++){
    const x=-845+i*4.22, z=Math.cos(i*7.55)*129, bearing=i*.28
    const path=height.sidewalk(x,z,bearing,19.59)
    if(path.span<19.5)truncated++
    assert.ok(path.span>4)
    for(let j=0;j<=12;j++){
      const q=j/12-.5
      const px=path.x+Math.sin(bearing)*path.span*q,pz=path.z+Math.cos(bearing)*path.span*q
      assert.ok(Math.hypot(px-x,pz-z)<9.796)
      nearly(path.y+path.slope*q,height.elevation(px,pz),1e-6)
    }
  }
  assert.ok(truncated>110)
})
