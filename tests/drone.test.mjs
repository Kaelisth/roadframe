import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { createServer } from 'vite'

const vite=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>vite.close())
const load=path=>vite.ssrLoadModule('/src/'+path+'.ts')
const { Flight }=await load('core/drone')
const { PhotoLens,skyInPrint }=await load('core/photo')
const { LocalFrame }=await load('core/geo')
const { Airspace }=await load('map/airspace')

function city(frame,anchor,boxes){
  const cells=new Map()
  for(const [x,z,w,d,h] of boxes){
    const id=frame.tileAt(anchor.x+x,anchor.z+z)
    const key=[id.x,id.y].join('/')
    if(!cells.has(key))cells.set(key,{id,plan:[]})
    const {x:u,z:v,scale}=frame.tileTransform(id)
    const buffer=cells.get(key).plan
    buffer.push(4,h)
    for(const [a,b] of [[x,z],[x+w,z],[x+w,z+d],[x,z+d]])
      buffer.push(Math.round(8*(anchor.x+a-u)/scale),Math.round(8*(anchor.z+b-v)/scale))
  }
  return [...cells.values()].map(c=>({...c,plan:Int16Array.from(c.plan)}))
}

function advance(f,n,step=.05) {
  for(let k=0;k<n;k++)f.step(step)
}

const plain={range:312,floor(){return 0}}
const station={x:0,z:0}

test('the flight chart uses the same tile transform as roads, past a seam, at latitude and after a rebase',()=>{
  const boxes=[[-53,90,18,20,52],[0,-36,15,18,85],[34,-103,14,21,-2],[50,90,12,20,44]]
  const frame=new LocalFrame(22.486,69.663)
  const xyz=frame.tilePosition(frame.tileAt(2588,-170))
  const site=new Vector3(xyz.x-4,5,xyz.z)
  const grade={ground(x,z){return 2+(x-site.x)*.03+(z-site.z)*.02}}
  for(let pass=0;pass<2;pass++){
    const planes=city(frame,site,boxes)
    const grid=new Airspace(site,frame,planes,grade)
    assert.ok(planes.length>=3)
    for(const p of planes)p.plan.fill(0)
    for(const [x,z,,,height] of boxes)assert.ok(Math.abs(grid.floor(x+6,z+8)-
      (Math.max(0,height)+grade.ground(site.x+x+6,site.z+z+8)-site.y))<1e-7)
    assert.equal(grid.floor(0,0),-3)
    if(!pass){
      const shift=frame.rebaseIfNeeded(site.x,site.z)
      assert.ok(shift)
      site.x+=shift.x;site.z+=shift.z
    }
  }
  const polar=new LocalFrame(0,85)
  assert.ok(new Airspace(new Vector3(),polar,[]).range<polar.tileSize(15))
})

test('the tallest monuments are protected even with no building layer or rooftop meshes',()=>{
  for(const [lon,lat,h] of [[2.295,48.8738,50],[-73.9857,40.7484,444],[-122.4028,37.7952,263]]){
    const area=new Airspace(new Vector3(),new LocalFrame(lon,lat),[])
    assert.equal(area.floor(0,0),h)
  }
})

test('a 74 m/s run climbs before a facade, brakes below a taller one, stays local and bounds a resumed frame',()=>{
  for(const height of [70,444]){
    const area=new Airspace(new Vector3(),new LocalFrame(),city(new LocalFrame(),new Vector3(),[[-96,38,185,45,height]]))
    const f=new Flight(area,0,station)
    f.set('distance',14)
    advance(f,120)
    assert.ok(f.altitude<14.01)
    f.set('shift',0)
    f.held.add('KeyW')
    f.held.add('ShiftLeft')
    let warned=false,peak=0
    for(let k=0;k<240;k++){
      const old=f.point.clone()
      f.step(k===16?14:.05)
      warned ||= f.guarded
      peak=Math.max(peak,f.altitude)
      assert.ok(f.range<=area.range+1e-6)
      assert.ok(f.altitude>=area.floor(f.point.x,f.point.z)+5.998)
      assert.ok(f.altitude<=316&&Math.abs(f.point.y-old.y)<=8.1+1e-6)
      assert.ok(Math.hypot(f.point.x-old.x,f.point.z-old.z)<=7.4+1e-6)
    }
    assert.ok(warned&&peak>=height*.7)
    if(height>316)assert.ok(f.point.z>83&&f.guarded)
    else assert.ok(f.point.z<-230&&f.limited)
    f.stop()
    assert.equal(f.speed,0)
    assert.equal(f.held.size,0)
  }
})

test('automatic orbit tracks a subject, sticks resume manual flight and a paused print never moves',()=>{
  const f=new Flight(plain,.8)
  const camera=new PerspectiveCamera(52,1,.1,3000)
  const hero=new Vector3(17,8,99)
  const radius=f.range,eye=f.point.clone()
  f.circle()
  advance(f,135)
  assert.ok(f.orbiting&&f.tracking&&f.point.distanceTo(eye)>100)
  assert.ok(Math.abs(f.range-radius)<1)
  f.compose(camera,hero)
  const subject=hero.clone().add(new Vector3(0,.9,0)).sub(camera.position).normalize()
  assert.ok(camera.getWorldDirection(new Vector3()).dot(subject)>.9999)
  const still=f.point.clone()
  f.paused=true
  advance(f,38)
  assert.deepEqual(f.point,still)
  f.paused=false
  f.stick(.5,.75)
  f.vertical(1)
  advance(f,18)
  assert.ok(f.tracking&&!f.orbiting&&f.altitude>still.y)
  f.turn(60,-6)
  assert.ok(!f.tracking)
  f.stop()
  const before=f.point.clone()
  advance(f,60)
  assert.equal(f.point.x,before.x)
  assert.equal(f.point.z,before.z)
  const hold=f.point.clone()
  for(const t of [-50,NaN,Infinity])f.step(t)
  assert.deepEqual(f.point,hold)
})

test('late survey updates retain framing and only correct new conflicts',()=>{
  const f=new Flight(plain,.3,station)
  const pos=f.point.clone()
  f.survey({range:312,floor:()=>12})
  assert.deepEqual(f.point,pos)
  f.survey({range:312,floor(x,z){return Math.hypot(x-pos.x,z-pos.z)<9?163:0}})
  assert.equal(f.point.y,169)
  assert.equal(f.point.x,pos.x)
  f.survey({range:312,floor(x,z){return Math.hypot(x-pos.x,z-pos.z)<9?442:0}})
  assert.ok(f.point.y<=316&&Math.hypot(f.point.x-pos.x,f.point.z-pos.z)>=9)
})

test('tracking raises the sight line past intervening roofs and releases the climb in manual framing',()=>{
  const f=new Flight({range:312,floor(x,z){return z>72&&z<96?102:0}},0,station)
  f.target()
  advance(f,120)
  assert.ok(f.altitude<316 && f.altitude>256)
  for(let i=72;i<=96;i++)assert.ok(f.altitude*i/f.point.z>102)
  f.turn(0,6)
  advance(f,120)
  assert.ok(!f.tracking&&Math.abs(f.altitude-143)<.01)
})

test('only a downward aerial print skips the sky, including banked panoramic framings',()=>{
  const camera=new PerspectiveCamera(64,1.8,.1,5000)
  const f=new Flight(plain,0,station)
  const lens=new PhotoLens(camera,new Vector3(),0)
  lens.fly(f)
  for(const [pitch,bank,aspect,visible] of [[-43,0,1.8,false],[-33,0,1.8,true],[-43,16,2.7,true],
    [-55,16,.47,false],[-43,0,.5,false],[-3,0,1,true],[24,-18,1,true]]){
    camera.aspect=aspect
    lens.set('rise',pitch)
    lens.set('roll',bank)
    lens.set('fov',64)
    lens.compose(camera,new Vector3())
    assert.equal(skyInPrint(camera),visible)
  }
})

test('flight framing, sky placement and focal length are independent of a saved driving or walking composition',()=>{
  for(const onFoot of [false,true]){
    const camera=new PerspectiveCamera(61,1.87,.15,5000)
    const car=new Vector3(23,7,-91)
    camera.position.copy(car).add(new Vector3(-5,2,6))
    camera.lookAt(car)
    const lens=new PhotoLens(camera,car,.27,onFoot)
    lens.orbit(31,18)
    lens.set('roll',5)
    lens.set('aperture',67)
    lens.compose(camera,car)
    const view=camera.quaternion.clone(),eye=camera.position.clone(),fov=camera.fov
    const f=new Flight(plain,.27,station)
    lens.fly(f)
    const views=new Set()
    for(let i=0;i<3;i++){
      lens.fov=f.next()
      lens.compose(camera,car)
      views.add(camera.position.toArray().join('/'))
    }
    assert.equal(views.size,3)
    assert.equal(lens.aperture,0)
    assert.equal(lens.roll,0)
    lens.set('distance',234)
    lens.set('rise',-61)
    lens.set('shift',204)
    lens.set('fov',36)
    assert.equal(lens.value('distance'),234)
    assert.equal(lens.value('shift'),204)
    lens.placeLight(camera.aspect)
    advance(f,80)
    lens.compose(camera,car)
    assert.ok(lens.value('rise')>-40&&lens.altitude>3)
    assert.ok(camera.position.distanceTo(f.point.clone().add(car))<1e-6)
    lens.fly()
    lens.compose(camera,car)
    assert.equal(lens.roll,5)
    assert.equal(lens.aperture,67)
    assert.equal(camera.fov,fov)
    assert.ok(view.angleTo(camera.quaternion)<1e-6&&eye.distanceTo(camera.position)<1e-6)
  }
})
