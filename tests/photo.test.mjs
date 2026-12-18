import assert from 'node:assert/strict'
import { after,test } from 'node:test'
import { PerspectiveCamera,Scene,Vector3 } from 'three'
import { createServer } from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=module=>server.ssrLoadModule('/src/'+module+'.ts')
const {skyVector}=await load('visuals/observatory')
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

const { Viewfinder, assignments }=await load('game/assignments')
const { departureByName }=await load('core/cities')
const { Passport }=await load('game/passport')
const { ratingsKey, flareCost }=await load('game/portfolio')
const { Album,albumCapacity }=await load('game/album')
const { LocalFrame }=await load('core/geo')

test('all twelve shot cards point to distinct surveyed starts and every style can score on narrow and wide screens',()=>{
  assert.deepEqual(new Set(assignments.map(t=>t.id)),new Set(DEPARTURES.map(d=>d.id)))
  assert.equal(assignments.length,DEPARTURES.length)
  const aim=new Viewfinder()
  const heights={'san-francisco':58,bixby:75,monument:68,iroha:178}
  for(const task of assignments) {
    const place=departureByName(task.start)
    assert.equal(place.id,task.id)
    const frame=new LocalFrame(place.lon,place.lat)
    const x=place.id==='paris'?77:0
    const here=frame.toGeo(x,0)
    for(const aspect of [.44,1.8]) {
      const lens=new PhotoLens(new PerspectiveCamera(),new Vector3(),0)
      const altitude=heights[place.id]??.4
      const observe=()=>aim.inspect(place.id,here.lon,here.lat,altitude,task.light,'clear',aspect,lens)
      lens.yaw=Math.atan2(task.x-x,-task.z)*180/Math.PI
      lens.fov=task.style==='telephoto'?28:80
      lens.distance=8
      lens.elevation=2
      lens.showCar=task.style!=='landscape'
      let best=0
      for(let a=-24;a<=39;a+=1) {
        lens.set('rise',a)
        best=Math.max(best,observe().stars)
        if(best===3)break
      }
      assert.equal(best,3,task.id)
      const far=frame.toGeo(3520,-3850)
      assert.equal(aim.inspect(place.id,far.lon,far.lat,altitude,task.light,'clear',aspect,lens).stars,0)
      lens.yaw+=180
      assert.equal(observe().stars,0)
      lens.yaw-=180
      lens.aperture=60
      assert.equal(observe().sharp,!lens.showCar)
    }
  }
  assert.equal(aim.inspect('custom',0,0,0,'night','clear',1,null),undefined)
})

test('photo stars count best frames once across two tabs, require public streets and unlock Flare separately from stamps',()=>{
  const store=new Map()
  const mem={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}
  store.set(ratingsKey,JSON.stringify({tokyo:10,ghost:3,paris:-1,gate:'3'}))
  const p=new Passport(mem),q=new Passport(mem)
  assert.equal(p.portfolio.stars,0)
  assert.ok(!p.canUse('flare'))
  for(const n of [0,NaN,Infinity,1.5,4,-3])assert.equal(p.portfolio.record('tokyo',n,'live'),0)
  for(const source of [undefined,'mock'])assert.equal(p.portfolio.record('tokyo',3,source),0)
  assert.equal(p.portfolio.record('custom',3,'live'),0)
  assert.equal(p.portfolio.record('tokyo',1,'live'),1)
  assert.equal(q.portfolio.record('gate',3,'archive'),3)
  assert.equal(p.portfolio.record('tokyo',3,'archive'),2)
  assert.equal(q.portfolio.record('tokyo',2,'live'),0)
  assert.equal(q.portfolio.stars,6)
  q.portfolio.record('monument',3,'archive')
  p.portfolio.record('bixby',3,'archive')
  assert.equal(p.portfolio.stars,flareCost)
  assert.ok(new Passport(mem).canUse('flare'))
  assert.equal(p.count,0)
  assert.ok(!p.canUse('aurum'))
  assert.deepEqual(Object.keys(JSON.parse(store.get(ratingsKey))),DEPARTURES.map(d=>d.id))
})

test('denied IndexedDB offers a bounded session. Keep omits raw location and full PNG from the listing. Delete is explicit',async()=>{
  const album=new Album(()=>{throw Error('Denied')})
  const info={place:'tokyo',light:'night',weather:'clear',wet:true,width:1200,height:960,model:'gt',finish:'ember',
    stars:3,created:385,pose:[1,2,3],lat:18,lon:100}
  const png=new Blob(['PNG'],{type:'image/png'}),thumb=new Blob(['jpg'],{type:'image/jpeg'})
  assert.equal(await album.keep(info,thumb,thumb),'unavailable')
  for(let i=0;i<albumCapacity;i++)assert.equal(await album.keep({...info,created:i},thumb,png),'session')
  assert.ok(album.volatile)
  const slides=await album.list()
  assert.equal(slides.length,albumCapacity)
  assert.equal(slides[0].created,albumCapacity-1)
  assert.equal(await album.keep(info,thumb,png),'full')
  for(const key of ['pose','lat','lon','png'])assert.ok(!(key in slides[0]))
  const id=slides.at(-1).id
  assert.equal(await album.print(id),png)
  assert.equal(await album.remove(id),true)
  assert.equal(await album.print(id),undefined)
  assert.equal(await album.keep(info,thumb,png),'session')
  album.dispose()
  assert.equal((await album.list()).length,0)
  assert.equal(await album.keep(info,thumb,png),'unavailable')
})

test('Studio sunlight · place light projects onto the upper right thirds in shifted, rolled and portrait compositions',()=>{
  for(const aspect of [.424,.9,1.64,2.13])for(const roll of [-12,0,15]){
    const camera=new PerspectiveCamera(51,aspect,.35,2600)
    camera.position.set(14,1.6,-71)
    const p=new Vector3(12,.453,18)
    const lens=new PhotoLens(camera,p,.23)
    lens.yaw=123
    lens.elevation=5
    lens.set('roll',roll)
    lens.set('shift',-14)
    lens.set('rise',14)
    const axis=skyVector(238.34,4.43)
    lens.setSource(axis)
    const start=lens.lightVersion
    assert.ok(skyVector(lens.azimuth,lens.altitude).distanceTo(axis)<1e-11)
    lens.placeLight(aspect)
    lens.compose(camera,p)
    const q=skyVector(lens.azimuth,lens.altitude).multiplyScalar(1250).add(camera.position).project(camera)
    assert.ok(Math.abs(q.x-1/3)<1e-9&&Math.abs(q.y-1/3)<1e-9)
    lens.set('haze',2)
    lens.set('clouds',-50)
    lens.set('hours',14)
    assert.deepEqual([lens.haze,lens.clouds,lens.hours],[70,0,12])
    lens.resetSky()
    assert.ok(lens.lightVersion>start)
    assert.ok(skyVector(lens.azimuth,lens.altitude).distanceTo(axis)<1e-11)
    assert.deepEqual([lens.haze,lens.clouds,lens.hours],[100,100,0])
  }
})

test('Sky composition · a marker below the horizon lifts the horizon and preserves the bumper without changing focal length',()=>{
  const p=new Vector3(0,.44,0)
  for(const aspect of [.47,1.7])for(const fov of [24,38,72]){
    const camera=new PerspectiveCamera(fov,aspect,.2,2500)
    const lens=new PhotoLens(camera,p,0)
    Object.assign(lens,{distance:8.2,rise:0,elevation:43,yaw:0,fov})
    lens.placeLight(aspect)
    lens.compose(camera,p)
    assert.equal(camera.fov,fov)
    assert.ok(lens.altitude>4.48)
    const light=skyVector(lens.azimuth,lens.altitude).multiplyScalar(1500).add(camera.position).project(camera)
    assert.ok(Math.abs(light.x-1/3)<1e-9&&Math.abs(light.y-1/3)<1e-9)
    const bumper=p.clone().add(new Vector3(0,.06,2.47)).project(camera)
    assert.ok(bumper.y>-.94,JSON.stringify({fov,aspect,bumper}))
  }
})
