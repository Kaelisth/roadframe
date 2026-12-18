import { after,test } from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'
import { Group, Matrix4, PerspectiveCamera, Scene, ShaderLib, Vector3 } from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {CameraRig}=await load('core/cameraRig')
const {Coupe}=await load('vehicle/coupe')
const {CAR_HALF_WIDTH}=await load('vehicle/testCar')
const {Gearbox}=await load('vehicle/gearbox')
const {rims,original}=await load('vehicle/options')
const {frontAxle,rearAxle,driverEye}=await load('vehicle/singleSeater')
const {unpackGrid}=await load('vehicle/gridModels')
const {binnacle}=await load('visuals/cabin/binnacle')

test('F6 · wheels at full lock, rim fasteners and both swept tyre shoulders fit between wings and the collision envelope',()=>{
  const car=new Coupe()
  const m=new Matrix4(),v=new Vector3()
  try {
    const batch=car.wheels.children.find(o=>o.isInstancedMesh)
    for(const rim of rims){
      car.configure('f6',1,{...original,rim})
      const p=batch.geometry.attributes.position
      let outer=0,front=0,rear=0
      for(let turn=0;turn<=32;turn++){
        car.animateWheels(turn/16-1,turn*.611)
        for(let i=0;i<4;i++){
          batch.getMatrixAt(i,m)
          assert.ok(Math.abs(m.elements[14]-(i<2?frontAxle:rearAxle))<1e-6)
          for(let j=0;j<p.count;j++){
            v.fromBufferAttribute(p,j).applyMatrix4(m)
            outer=Math.max(outer,Math.abs(v.x))
            if(i<2)front=Math.max(front,-v.z)
            else rear=Math.max(rear,v.z)
          }
        }
      }
      assert.ok(outer<CAR_HALF_WIDTH&&outer>1.10,[rim,outer])
      assert.ok(front<1.82&&rear<1.75)
    }
  }finally{car.dispose()}
})

test('F6 · the onboard visibility tag and the metal, glass and enamel finish ids are orthogonal',()=>{
  const car=new Coupe()
  try{
    car.configure('f6',-1)
    const materials=car.body.children.filter(o=>o.isMesh)
    const count=materials.map(({geometry,material})=>{
      const {panelId,surfaceId}=geometry.attributes
      const tags=panelId.array,index=geometry.index.array
      const shader={...ShaderLib.physical,uniforms:{}}
      material.onBeforeCompile(shader)
      assert.equal(shader.uniforms.uSeat,car.seat)
      assert.ok(shader.vertexShader.includes('panelId>=7.'))
      assert.ok(surfaceId.array.every(n=>n<4))
      for(let i=0;i<index.length;i+=3){
        const tag=tags[index[i]]
        assert.equal(tags[index[i+1]],tag)
        assert.equal(tags[index[i+2]],tag)
      }
      return tags.filter(i=>i===7).length
    })
    assert.ok(count[0]>80&&count[1]>1000)
    assert.deepEqual([...new Set(materials[0].geometry.attributes.panelId.array)].sort(),[0,1,2,3,4,7])
    car.configure('gt',1)
    for(const m of materials)assert.ok(m.geometry.attributes.panelId.array.every(v=>!v))
  }finally{car.dispose()}
})

test('F6 · the driver sits on the centre line on both traffic sides and the near plane resets after rebasing',()=>{
  for(const aspect of [.425,1.718,2.7]){
    const cam=new PerspectiveCamera(50,aspect,.35,2100),rig=new CameraRig(cam)
    const pos=new Vector3(2150,93,-54)
    rig.setMode('cockpit')
    rig.setOpenWheel(true)
    rig.follow(pos,0,.016,true,0,1)
    assert.ok(cam.position.clone().sub(pos).distanceTo(new Vector3(...driverEye))<1e-8)
    const initial=cam.position.clone()
    rig.follow(pos,0,.016,false,0,-1)
    assert.ok(cam.position.distanceTo(initial)<1e-8)
    assert.ok(cam.near<.2 && cam.near*aspect<.28)
    rig.shift(-2150,54)
    pos.set(0,93,0)
    rig.follow(pos,0,0,false,0,1)
    assert.ok(cam.position.clone().sub(pos).distanceTo(new Vector3(...driverEye))<1e-8)
    rig.setOpenWheel(false)
    rig.follow(pos,0,0)
    assert.equal(cam.near,.35)
    assert.equal(cam.position.x,.36)
    rig.setOpenWheel(true)
    rig.setMode('chase')
    rig.follow(pos,0,.02)
    assert.equal(cam.near,.35)
  }
})

test('F6 · automatic shifts have hysteresis, a torque cut, 9200 rpm protection and an independent reverse',()=>{
  const gear=new Gearbox()
  gear.configure('f6')
  gear.reset()
  const n=gear.reading
  assert.equal(n.rpm,1740)
  assert.equal(n.line,9200)
  const seen=new Set()
  for(let k=0;k<=332;k++){
    const before=n.gear
    gear.update(k/3.6,1,.012)
    seen.add(n.gear)
    if(before!==n.gear)assert.ok(n.coupling<.22)
    assert.ok(n.rpm>1200&&n.rpm<=9200)
  }
  assert.equal(seen.size,8)
  gear.update(274/3.6,1,.4)
  assert.equal(n.gear,7)
  gear.update(243/3.6,1,.1)
  assert.equal(n.gear,6)
  gear.update(-4,0,.1)
  assert.equal(n.gear,0)
  gear.configure('gt')
  gear.reset()
  assert.equal(n.rpm,810)
  assert.equal(n.line,6500)
})

test('F6 · the one-make cup decodes one shared body with distinct far and near index ranges, including when offline',()=>{
  const bytes=Uint8Array.from(gunzipSync(readFileSync('src/data/formula.bin')))
  for(const raw of [bytes.buffer,undefined]){
    const fleet=unpackGrid(raw,true)
    assert.equal(fleet.length,1)
    const g=fleet[0]
    assert.deepEqual([...new Set(g.attributes.surfaceId.array)].sort(),[0,1,2,3,4,5,6])
    assert.ok(g.index.array.every(i=>i<g.attributes.position.count))
    const normal=g.attributes.normal
    for(let i=0;i<normal.count;i++)assert.ok(Math.abs(
      Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))-1)<.009)
    if(raw){
      assert.ok(g.userData.full/3>18000&&g.userData.full/3<27000)
      const reduced=g.index.count-g.userData.full
      assert.ok(reduced>=3000*3&&reduced<5000*3)
    }
    g.dispose()
  }
  assert.throws(()=>unpackGrid(bytes.buffer,false))
  assert.throws(()=>unpackGrid(bytes.slice(0,-3).buffer,true))
})

test('F6 · the LCD follows steering, mirrors share one rear capture and all views release their physical and texture resources',t=>{
  const previous=globalThis.document
  const logs=[]
  const ctx={fillRect(){},fillText(x){logs.push(x)},beginPath(){},arc(){},fill(){}}
  globalThis.document={createElement:()=>({getContext:()=>ctx})}
  t.after(()=>{if(previous)globalThis.document=previous;else delete globalThis.document})
  const scene=new Scene(),body=new Group(),camera=new PerspectiveCamera(71,1.81,.15,2100)
  const kit=binnacle(scene,'f6',-1)
  const d={model:'f6',body,dt:.05,speed:20,braking:false,throttle:.73,preset:'day',steering:.726,side:-1,
    tach:{gear:2,rpm:8010,manual:true},wipe:.1}
  const gl={
    calls:0,shadowMap:{needsUpdate:false},target:null,autoClear:false,
    getRenderTarget(){return this.target},setRenderTarget(t){this.target=t},
    render(_,cam){this.calls++;this.capture=this.target;assert.ok(!cam.layers.isEnabled(0))},
  }
  const released=new Set(),seen=new Set()
  function watch(x){
    if(seen.has(x))return
    seen.add(x);x.addEventListener('dispose',()=>{assert.ok(!released.has(x));released.add(x)})
  }
  const mirror=scene.getObjectByName('Driver · wing mirrors')
  const glass=scene.getObjectByName('Driver · instruments')
  scene.traverse(o=>{if(o.isMesh){watch(o.geometry);watch(o.material)}})
  watch(glass.material.map)
  kit.update(camera,d)
  assert.ok(logs.includes('72')&&logs.includes('8010')&&logs.includes('3'))
  assert.ok(glass.parent.rotation.z<-.7)
  kit.render(gl,scene,camera,true)
  assert.equal(gl.calls,1)
  watch(gl.capture)
  assert.ok(mirror.visible&&mirror.material.map)
  assert.equal(mirror.geometry.index.count,12)
  camera.aspect=.57
  kit.update(camera,d)
  kit.render(gl,scene,camera,true)
  assert.ok(!mirror.visible&&!mirror.material.map)
  assert.equal(gl.calls,1)
  camera.aspect=1.7
  kit.update(camera,d)
  kit.render(gl,scene,camera,false)
  assert.ok(!mirror.visible)
  kit.dispose()
  assert.equal(scene.children.length,0)
  assert.equal(seen.size,released.size)
})
