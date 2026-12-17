import { after,test } from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera,Scene,Vector3 } from 'three'
import { createServer } from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {models}=await load('vehicle/garage')
const {glove,steeringWheel,sleeve}=await load('visuals/cabin/grip')
const {fascia}=await load('visuals/cabin/fascia')
const {binnacle}=await load('visuals/cabin/binnacle')
const {Auxiliary}=await load('visuals/secondary')
const {bendMirrors}=await load('visuals/bendMirrors')
const {Group}=await import('three')

function renderer(){
  return {
    autoClear:false,shadowMap:{needsUpdate:true},calls:0,
    target:null,
    setRenderTarget(t){this.target=t},getRenderTarget(){return this.target},
    render(scene,camera){
      assert.ok(scene.isScene)
      assert.ok(this.autoClear&&!this.shadowMap.needsUpdate)
      assert.ok(!camera.layers.isEnabled(0)&&camera.layers.isEnabled(1)&&camera.layers.isEnabled(2))
      assert.ok(this.target.texture.name)
      this.calls++
    },
  }
}

test('all steering assemblies use indexed panels with aligned normals and a finish per vertex',()=>{
  for(const model of models){
    const list=[glove(1,model,0),glove(-1,model,0),sleeve(-1),steeringWheel(model,0),fascia(model,1,0)]
    for(const g of list) {
      const {normal,position,finishId,color}=g.attributes
      for(const a of [position,normal,color,finishId]){
        assert.equal(a.count,position.count)
        assert.ok(a.array.every(Number.isFinite))
      }
      assert.ok(finishId.array.every(id=>id>=0&&id<=3))
      assert.ok(g.index.array.every(x=>x<position.count))
      assert.ok(g.index.count<83000)
      g.computeBoundingBox()
      g.dispose()
    }
    assert.ok(Math.abs(list[0].boundingBox.max.x+list[1].boundingBox.min.x)<.001)
    assert.ok(list[4].boundingBox.max.z<list[3].boundingBox.min.z-.55)
  }
})

test('a mirror restores the target, clear policy and pending shadow update even on failed rendering',()=>{
  const view=new Auxiliary('test',128,96,49)
  const gl=renderer(),scene=new Scene()
  const previous=gl.target={name:'Main'}
  view.capture(gl,scene)
  const texture=view.image
  assert.equal(texture.image.width,128)
  assert.equal(texture.image.height,96)
  assert.ok(gl.target===previous&&gl.shadowMap.needsUpdate&&!gl.autoClear)
  let disposed=0
  view.target.addEventListener('dispose',()=>disposed++)
  gl.render=()=>{throw Error('test exception')}
  assert.throws(()=>view.capture(gl,scene),/test exception/)
  assert.equal(view.image,texture)
  assert.ok(gl.target===previous&&gl.shadowMap.needsUpdate&&!gl.autoClear)
  view.dispose();view.dispose()
  assert.equal(view.image,undefined)
  assert.equal(disposed,1)
})

test('only a visible, nearby, front-facing road mirror samples the world, and Fast bypasses the camera',()=>{
  const group=new Group(),scene=new Scene(),camera=new PerspectiveCamera(60,1,.35,200)
  scene.add(group)
  const gl=renderer()
  const mirrors=bendMirrors(group,[-9,-16,5,-110].map(z=>({x:0,y:0,z,yaw:0,tilt:.12})))
  mirrors.render(gl,scene,camera,true)
  assert.equal(gl.calls,1)
  mirrors.render(gl,scene,camera,false)
  assert.equal(gl.calls,1)
  camera.position.z=80
  camera.updateMatrixWorld()
  mirrors.render(gl,scene,camera,true)
  assert.equal(gl.calls,1)
  group.position.z=80
  mirrors.render(gl,scene,camera,true)
  assert.equal(gl.calls,2)
  assert.equal(group.children.length,1)
  assert.ok(group.children[0].visible)
  mirrors.dispose()
})

test('the cockpit follows a rebase, turns both wrists, changes sides and releases all geometry and its rear view',t=>{
  const before=[globalThis.window,globalThis.document]
  globalThis.window={innerHeight:720}
  const gradient={addColorStop(){}}
  const ctx={translate(){},save(){},restore(){},createLinearGradient(){return gradient},fillRect(){},beginPath(){},arc(){},stroke(){},fillText(){},roundRect(){},fill(){}}
  globalThis.document={createElement:()=>({getContext:()=>ctx})}
  t.after(()=>['window','document'].forEach((key,i)=>{
    if(before[i])globalThis[key]=before[i]
    else delete globalThis[key]
  }))
  const scene=new Scene(),camera=new PerspectiveCamera(70,1.8,.35,2700)
  const gl=renderer()
  for(const side of [1,-1]) {
    const kit=binnacle(scene,'gt',side)
    const drive={side,model:'gt',wipe:.31,dt:.05,speed:22,braking:false,steering:.767,throttle:.74,preset:'dusk',cruise:false}
    camera.position.set(38,62,-51);camera.lookAt(45,61,-71)
    kit.update(camera,drive)
    const get=key=>kit.root.getObjectByName('Driver · '+key)
    const p=get('steering wheel')
    assert.ok(p.rotation.z<-.5)
    for(const part of ['right glove','left glove'])assert.ok(get(part).rotation.z<-.3)
    const original=p.getWorldPosition(new Vector3()).sub(camera.position)
    camera.position.x-=2543
    kit.update(camera,{...drive,dt:0})
    assert.ok(p.getWorldPosition(new Vector3()).sub(camera.position).distanceTo(original)<1e-8)
    kit.render(gl,scene,camera,true)
    const screen=get('looking glass')
    assert.ok(screen.parent.position.x*side<0)
    assert.ok(screen.material.map)
    const resources=new Set()
    kit.root.traverse(o=>{
      if(!o.isMesh)return
      resources.add(o.geometry)
      resources.add(o.material)
    })
    resources.add(get('instruments').material.map)
    const released=new Set()
    for(const r of resources)r.addEventListener('dispose',()=>{assert.ok(!released.has(r));released.add(r)})
    camera.aspect=.55
    kit.update(camera,drive)
    assert.ok(!screen.parent.visible && !screen.material.map)
    camera.aspect=1.8
    kit.dispose()
    assert.equal(scene.children.length,0)
    assert.equal(resources.size,released.size)
  }
  assert.equal(gl.calls,2)
  for(const side of [1,-1]){
    const rally=binnacle(scene,'r4',side)
    const dash=rally.root.getObjectByName('Driver · instruments')
    const display=dash.geometry
    assert.equal(display.attributes.position.count,8)
    for(let i=0;i<8;i++){
      const p=display.attributes.position,u=display.attributes.uv
      if(i<4)assert.ok(u.getY(i)>188/476)
      else assert.ok(u.getY(i)<188/476 && p.getX(i)*side<-.35)
    }
    assert.equal(dash.material.map.image.height,476)
    const own=[display,dash.material,dash.material.map]
    let count=0
    for(const r of own)r.addEventListener('dispose',()=>count++)
    rally.update(camera,{side,model:'r4',dt:.04,speed:11,steering:-.4,throttle:.73,braking:false,
      preset:'day',wipe:-1,cruise:false,onboard:{heading:1.06,x:22,z:0}})
    rally.dispose()
    assert.equal(count,3)
    assert.equal(scene.children.length,0)
  }
  const retro=binnacle(scene,'s72',1)
  const clock={side:1,model:'s72',wipe:-1,dt:.05,speed:0,braking:false,steering:0,throttle:.4,preset:'day',cruise:false}
  retro.update(camera,clock)
  const needles=retro.root.getObjectByName('S72 · speed and crankshaft')
  assert.equal(needles.count,2)
  const base=needles.instanceMatrix.array.slice()
  clock.speed=20
  retro.update(camera,clock)
  const {array}=needles.instanceMatrix
  for(const i of [0,16]){
    assert.notDeepEqual(array.slice(i,i+12),base.slice(i,i+12))
    assert.deepEqual(array.slice(i+12,i+16),base.slice(i+12,i+16))
  }
  let freed=0
  for(const o of [needles,needles.material,needles.geometry])o.addEventListener('dispose',()=>freed++)
  retro.dispose()
  assert.equal(freed,3)
  assert.equal(scene.children.length,0)
})

test('both hinged wipers match the optical clock at each edge of the sweep on left and right-hand cars',async()=>{
  const {swingAt}=await load('core/wipers')
  const {wiperPair}=await load('visuals/cabin/wiper')
  const {MeshStandardMaterial}=await import('three')
  const material=new MeshStandardMaterial()
  const wipers=wiperPair(material)
  assert.equal(swingAt(0),swingAt(2.55))
  assert.ok(swingAt(.92)>2)
  const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6)
  for(const aspect of [.438,.89,1.55,2.33])for(const sign of [-1,1]){
    for(const time of [.02,.85,1.12,1.71,1.84,2.592,5.78,128]){
      wipers.place(time,sign,aspect)
      for(const [i,arm] of wipers.mount.children.entries()) {
        const h=2*Math.abs(arm.position.z)*Math.tan(35*Math.PI/180)
        const a=swingAt(time)
        close(arm.rotation.z,-sign*a)
        close(arm.position.y/h+.5,.304)
        const u=arm.position.x/(h*aspect)+.5
        close(sign>0?1-u:u,i?.58:.142)
        close(arm.scale.y/h,Math.min(.654,aspect*(aspect<1?.786:.45)))
      }
    }
  }
  assert.equal(wipers.mount.children[0].geometry,wipers.mount.children[1].geometry)
  let count=0
  wipers.mount.children[0].geometry.addEventListener('dispose',()=>count++)
  wipers.dispose();material.dispose()
  assert.equal(count,1)
})

test('tile culling restores roads in the two looking glasses but never in a pavement reflection',async()=>{
  const {TileVisibility,StreetView}=await load('map/visibility')
  const {Mesh,BufferGeometry}=await import('three')
  const tile=new Group(),cell=new TileVisibility(1000),view=new StreetView()
  const mirror=new Auxiliary('Driver',220,74,25),roadMirror=new PerspectiveCamera()
  roadMirror.layers.set(1)
  const main=new PerspectiveCamera()
  const objects=['buildings','roads','surfaces'].map(name=>{
    const mesh=new Mesh(new BufferGeometry())
    mesh.name=name
    tile.add(mesh)
    return mesh
  })
  for(const visible of [true,false,true]){
    for(const o of objects)o.geometry.setDrawRange(0,visible?3:0)
    view.update(mirror.eye,.003,1.43)
    cell.update(view,tile)
    for(const o of objects){
      assert.equal(o.layers.test(mirror.eye.layers),visible)
      assert.equal(o.layers.test(roadMirror.layers),visible&&o.name==='buildings')
      assert.equal(o.layers.test(main.layers),visible)
    }
  }
  for(const o of objects){o.material.dispose();o.geometry.dispose()}
  mirror.dispose()
})
