import assert from 'node:assert/strict'
import { after,test } from 'node:test'
import { PerspectiveCamera,Scene,Vector3 } from 'three'
import { createServer } from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=module=>server.ssrLoadModule('/src/'+module+'.ts')
const { PhotoLens,photoRatio }=await load('core/photo')
const { CameraRig }=await load('core/cameraRig')
const { DEPARTURES }=await load('core/cities')

test('a studio lens retains the exact chase framing at entry, through origin shifts and after orbit',()=>{
  for(const aspect of [.427,.78,1.639]) for (const site of DEPARTURES) {
    const cam=new PerspectiveCamera(56,aspect,.35,2600)
    const car=new Vector3(12,.453,18),heading=site.heading??-.48
    const rig=new CameraRig(cam)
    rig.arrive(site.id)
    rig.follow(car,heading,.05,true)
    const eye=cam.position.clone(),view=cam.quaternion.clone()
    const lens=new PhotoLens(cam,car,heading)
    lens.compose(cam,car)
    assert.ok(eye.distanceTo(cam.position)<1e-6,site.id)
    assert.ok(view.angleTo(cam.quaternion)<1e-6,site.id)
    lens.orbit(654,13)
    lens.set('roll',8)
    lens.compose(cam,car)
    const rotated=cam.quaternion.clone(),relative=cam.position.clone().sub(car)
    car.x+=2221
    car.z-=166
    lens.compose(cam,car)
    assert.ok(cam.position.clone().sub(car).distanceTo(relative)<1e-6)
    assert.ok(rotated.angleTo(cam.quaternion)<1e-6)
    assert.ok(lens.focus>=.75)
  }
})

test('the lens bounds the angle, pitch and exposure and clears the ground with each driving camera',()=>{
  for(const mode of ['chase','cockpit','tiltshift']) {
    const camera=new PerspectiveCamera(59,1.7,.35,2600)
    const rig=new CameraRig(camera),car=new Vector3(61,.37,18)
    rig.setMode(mode)
    rig.follow(car,.4,.034,true)
    const lens=new PhotoLens(camera,car,.4)
    lens.set('distance',.01)
    assert.equal(lens.distance,3.4)
    lens.orbit(82,-91)
    lens.set('fov',200)
    lens.set('distance',300)
    lens.set('ev',4)
    lens.set('aperture',Number.NaN)
    lens.compose(camera,car)
    assert.ok(camera.position.y>=car.y+.33)
    assert.equal(lens.fov,92)
    assert.equal(lens.ev,2)
    assert.equal(lens.aperture,0)
    assert.ok(camera.matrixWorld.elements.every(Number.isFinite))
  }
})

test('print size respects the original aspect, maximum texture dimension and attachment budgets',()=>{
  for(const [w,h] of [[375,812],[2048,1536],[900,900],[4120,1800],[1,16]]) {
    for(const high of [true,false]) for(const limit of [1280,4096]) {
      const r=photoRatio(w,h,high,limit)
      assert.ok(r>0 && r*r*w*h<=(high?4194304:2073600)+.001)
      assert.ok(r*Math.max(w,h)<=limit+.001)
    }
  }
  assert.equal(photoRatio(1280,720,true,4096),2)
  assert.equal(photoRatio(1280,720,false,4096),1.5)
})

test('a failed shutter frame always restores the display size and does not retire the scene',async()=>{
  const {DrivingScene}=await load('core/scene')
  const held={lens:{},canvas:{clientWidth:1000,clientHeight:600},camera:new PerspectiveCamera(),
    quality:'high',renderer:{capabilities:{maxTextureSize:4096},
      getContext:()=>({isContextLost:()=>false,getParameter:()=>4096}),
      setDrawingBufferSize:(_w,_h,r)=>{held.ratio=r}},
    composer:{setPixelRatio(r){held.post=r},setSize(){}},
    resize(){held.ratio=held.post=1.25},refreshScenery(){},focus(){},
    render(){held.drawn++;if(held.drawn===1) throw new Error('GPU unavailable')},drawn:0,scene:new Scene()}
  const doc=globalThis.document
  globalThis.document={createElement:()=>({})}
  try {
    assert.throws(()=>DrivingScene.prototype.takePhoto.call(held,{},true,0,new Vector3()),/GPU unavailable/)
    assert.equal(held.post,1.25)
    assert.equal(held.ratio,1.25)
    assert.equal(held.drawn,2)
  } finally {
    if (doc) globalThis.document=doc
    else delete globalThis.document
  }
})
