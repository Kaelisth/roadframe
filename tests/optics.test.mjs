import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import {
  Color,DirectionalLight,Group,HalfFloatType,Mesh,LinearFilter,LinearMipmapLinearFilter,Matrix4,MeshLambertMaterial,
  PerspectiveCamera,Scene,ShaderLib,Vector2,Vector3,WebGLRenderTarget,
} from 'three'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/visuals/'+name+'.ts')
const {CityStrip}=await load('cityStrip')
const {CoachMirror}=await load('coachMirror')
const {StreetMirror}=await load('streetMirror')
const {WaterFinish}=await load('water')
const {CoachResolve}=await load('coachResolve')

function fakeRenderer(){
  let target=null
  const frames=[]
  return {
    frames,
    domElement:{width:1920,height:1080},autoClear:false,shadowMap:{needsUpdate:true},
    getActiveCubeFace:()=>0,getActiveMipmapLevel:()=>0,
    setRenderTarget(t){target=t},
    getRenderTarget:()=>target,
    render(){frames.push(target)},
  }
}

test('coat · two independent surveys cross-fade in scene space and shift together at a rebase',()=>{
  const strip=new CityStrip(),car=new Vector3(0,42,0)
  const shader={uniforms:{},vertexShader:'#include <common>',fragmentShader:'#include <common>'}
  strip.apply(shader)
  const u=shader.uniforms
  const cell={root:new Group(),data:{plan:Int16Array.of(4,56,64,-80,88,-80,88,80,64,80)}}
  const update=(dt=1/60)=>strip.update(true,car,1,[cell],18,dt,41.65)
  update()
  const {data,width,height}=strip.texture.image
  assert.equal(height,2)
  assert.equal(data[0],8)
  assert.equal(u.uSurveyDatum.value,41.65)
  assert.equal(u.uSurveyBalance.value,1)
  car.x=2
  update()
  assert.equal(data[width*4],8)
  assert.equal(data[0],6)
  assert.equal(u.uSurveyBalance.value,0)
  const version=strip.texture.version
  update(.05)
  assert.ok(Math.abs(u.uSurveyBalance.value-.5)<1e-6)
  const shift=new Vector3(-2117,0,57)
  strip.shift(shift.x,shift.z)
  cell.root.position.add(shift)
  car.add(shift)
  update()
  assert.equal(strip.texture.version,version)
  assert.equal(u.uSurveyPosition.value.x,car.x)
  assert.equal(u.uPreviousSurvey.value.x,car.x-2)
  assert.ok(u.uSurveyBalance.value>.5)
  assert.equal(u.uStreetSpeed.value,18)
  car.x+=40
  update()
  assert.ok(data[width*2]>29) // The wall is behind us, still in range.
  assert.ok(data.subarray(width*4).every(n=>n===0))
  car.x+=120
  update()
  assert.ok(data.every(n=>n===0))
  assert.equal(u.uSurveyBalance.value,1)
  strip.update(false,car,1,[],-11)
  assert.equal(u.uReflectCity.value,false)
  assert.equal(u.uStreetSpeed.value,11)
  strip.dispose()
})

test('coat · no rolling exposures or stationary recapture pops, even as tiles change at high speed',()=>{
  const probe=new CoachMirror(),renderer=fakeRenderer(),scene=new Scene(),body=new Group(),position=new Vector3()
  let revision=1
  const step=(speed=0,photo=false)=>probe.update(renderer,scene,body,position,revision,true,1/60,speed,photo,false,1)
  for(let i=0;i<540;i++)step()
  assert.equal(renderer.frames.length,6)
  const first=probe.texture.value
  assert.equal(probe.mix.value,1)
  revision++
  for(let i=0;i<30 && probe.texture.value===first;i++)step()
  assert.notEqual(probe.texture.value,first)
  assert.equal(probe.previous.value,first)
  assert.equal(probe.transition.value,0)
  for(let i=0;i<31;i++){
    const before=probe.transition.value
    step()
    assert.ok(probe.transition.value>=before && probe.transition.value-before<.06)
  }
  assert.equal(probe.previous.value,null)
  assert.equal(probe.transition.value,1)
  let last=1
  for(let i=0;i<90;i++){
    const speed=i*.16
    position.z-=speed/60
    step(speed)
    assert.ok(probe.mix.value<=last && last-probe.mix.value<.13)
    last=probe.mix.value
  }
  assert.equal(last,0)
  for(let i=0;i<180;i++){
    revision++;position.z-=1.53;step(92)
    assert.equal(probe.mix.value,0)
  }
  assert.equal(renderer.frames.length,12)
  // A frame at a barely moving crawl followed by a launch must abandon
  // those partial faces, never publish them on the next stop.
  step(.03)
  assert.equal(renderer.frames.length,13)
  position.z-=20
  step(30)
  for(let i=0;i<60;i++)step()
  assert.equal(renderer.frames.length,19)
  assert.equal(probe.eye.z,position.z)
  assert.equal(probe.mix.value,1)
  probe.dispose()
  assert.equal(probe.texture.value,null)
  assert.equal(probe.previous.value,null)
})

test('water · trilinear reflection mips, bounded pose error and ownership independent of wet streets',()=>{
  const sea=new StreetMirror(true,true),asphalt=new StreetMirror(false)
  const camera=new PerspectiveCamera(65,16/9,.2,2400)
  camera.position.set(0,12,10)
  const scene=new Scene(),r=fakeRenderer()
  const draw=m=>m.render(r,scene,camera,-6,1)
  const tex=draw(sea)
  assert.equal(tex.generateMipmaps,true)
  assert.equal(tex.minFilter,LinearMipmapLinearFilter)
  assert.equal(tex.type,HalfFloatType)
  const targets=new Set(r.frames)
  const prev=sea.projection.clone()
  camera.position.x+=2
  assert.equal(draw(sea),tex)
  assert.ok(!prev.equals(sea.projection))
  const turn=sea.projection.clone()
  camera.rotation.y+=.03
  assert.equal(draw(sea),tex)
  assert.ok(!turn.equals(sea.projection))
  assert.equal(r.frames.length,3)
  assert.equal(new Set(r.frames).size,1)
  assert.equal(draw(asphalt).minFilter,LinearFilter)
  const street=r.frames.at(-1)
  let retired=0
  for(const target of [...targets,street])target.addEventListener('dispose',()=>retired++)
  assert.ok(!targets.has(street))
  sea.dispose();sea.dispose()
  assert.equal(retired,1)
  asphalt.dispose()
  assert.equal(retired,2)
})

test('water · rivers and distant bays share one slope spectrum and release it with their material owner',()=>{
  const surface=new MeshLambertMaterial(),finish=new WaterFinish(surface,{value:new Vector3()},{value:.52})
  const shader={...ShaderLib.lambert,uniforms:{}}
  surface.onBeforeCompile(shader)
  const optics=finish.optics
  const spectrum=optics.uWaterWaves.value
  assert.equal(shader.uniforms.uWaterWaves.value,spectrum)
  assert.equal(spectrum.image.data.length,128*128*4)
  assert.ok(spectrum.generateMipmaps && spectrum.anisotropy>1)
  assert.match(shader.fragmentShader,/sunGlitter\(/)
  assert.match(shader.fragmentShader,/textureGrad\(uWaterWaves/)
  const extra=new WebGLRenderTarget(32,32)
  finish.reflect(extra.texture,new Matrix4(),.45)
  assert.equal(optics.enabled.value,.45)
  assert.equal(optics.skyline.value,extra.texture)
  finish.reflect(extra.texture,new Matrix4(),3)
  assert.equal(optics.enabled.value,1)
  let disposals=0
  spectrum.addEventListener('dispose',()=>disposals++)
  finish.dispose()
  assert.equal(disposals,1)
  assert.equal(optics.skyline.value,null)
  assert.equal(optics.enabled.value,0)
  extra.dispose();surface.dispose()
})

test('body resolve · a bounded crop reprojects the sprung shell through origin shifts, restores the target and retires history',()=>{
  const history=new CoachResolve(),u=history.uniforms,r=fakeRenderer(),shell=new Group()
  const buffer=new WebGLRenderTarget(3840,2160,{type:HalfFloatType})
  const camera=new PerspectiveCamera(63,16/9,.31,2600)
  camera.position.set(0,3.1,7)
  camera.lookAt(0,1,0)
  const prep=()=>{camera.updateMatrixWorld();history.prepare(buffer,camera,shell,.016)}
  let copies=0,freed=0
  r.copyFramebufferToTexture=(t,origin)=>{
    copies++
    assert.ok(t.image.width<=640 && t.image.height<=368)
    assert.ok(origin.x>=0 && origin.x+t.image.width<=buffer.width)
    assert.ok(origin.y>=0 && origin.y+t.image.height<=buffer.height)
    assert.equal(t.type,buffer.texture.type)
    assert.equal(r.getRenderTarget(),buffer)
  }
  prep()
  assert.equal(u.uRetention.value,0)
  u.uEnamel.value.addEventListener('dispose',()=>freed++)
  history.capture(r,buffer)
  assert.equal(r.getRenderTarget(),null)
  const bodySpace=u.uBodyFromView.value.clone()
  const offset=new Vector3(-2030,0,63)
  shell.position.add(offset);camera.position.add(offset)
  prep()
  assert.ok(u.uRetention.value>0 && u.uRetention.value<.9)
  u.uBodyFromView.value.elements.forEach((n,i)=>assert.ok(Math.abs(n-bodySpace.elements[i])<1e-10))
  history.capture(r,buffer)
  assert.equal(copies,2)
  buffer.setSize(317,527)
  prep()
  assert.equal(freed,1)
  assert.equal(u.uRetention.value,0)
  u.uEnamel.value.addEventListener('dispose',()=>freed++)
  history.capture(r,buffer)
  r.copyFramebufferToTexture=()=>{throw Error('interrupted copy')}
  assert.throws(()=>history.capture(r,buffer),/interrupted copy/)
  assert.equal(r.getRenderTarget(),null)
  history.prepare(buffer,camera,undefined,.03)
  assert.equal(u.uEnamel.value,null)
  history.dispose()
  assert.equal(freed,2)
  buffer.dispose()
})

test('sun shadow · a 24 m refresh and a floating-origin shift both retain exact texel phase',async()=>{
  const {alignShadowGrid}=await load('shadowGrid')
  for(const direction of [new Vector3(-75,24,-48),new Vector3(42,55,-55),new Vector3(45,75,-40)]){
    direction.normalize()
    const light=new DirectionalLight()
    const size=new Vector2(1536,1024)
    light.shadow.mapSize.copy(size)
    Object.assign(light.shadow.camera,{left:-86,right:86,bottom:-86,top:86,near:1,far:530})
    light.shadow.camera.updateProjectionMatrix()
    const refresh=(centre,shift)=>{
      alignShadowGrid(centre,shift,direction,light.shadow)
      light.target.position.copy(centre)
      light.position.copy(centre).addScaledVector(direction,285)
      light.target.updateMatrixWorld();light.updateMatrixWorld()
      light.shadow.updateMatrices(light)
      const point=new Vector3(2050.47-shift.x,.837,113.278-shift.y).applyMatrix4(light.shadow.matrix)
      return new Vector2(point.x,point.y).multiply(size)
    }
    const a=refresh(new Vector3(2040,0,108),new Vector2())
    const b=refresh(new Vector3(2064,6,120),new Vector2())
    const c=refresh(new Vector3(0,6,0),new Vector2(2058.346,116.138))
    for(const v of [b,c]){
      const delta=v.sub(a)
      assert.ok(Math.abs(delta.x-Math.round(delta.x))<1e-8)
      assert.ok(Math.abs(delta.y-Math.round(delta.y))<1e-8)
    }
  }
})

test('coverage · a fixed subpixel lattice preserves world depth, lighting and all unrelated layers',async()=>{
  const {VehiclePass}=await load('vehiclePass')
  const scene=new Scene(),eye=new PerspectiveCamera(58,1.6,.35,2100)
  const sky=new Color(0xdfeeff),r=fakeRenderer(),sun=new DirectionalLight()
  const car=new Group(),body=new Group(),shadow=new Mesh(),glass=new Mesh(),light=new DirectionalLight()
  scene.add(car,sun);scene.background=sky
  car.add(shadow,body);body.add(glass,light)
  glass.layers.enable(1)
  sun.layers.enable(1)
  const world=new WebGLRenderTarget(576,360,{type:HalfFloatType}),write=world.clone()
  const pass=new VehiclePass(scene,eye,[sun])
  pass.subject=car
  let alpha=.73,background=new Color(0xddeeff),fail=false
  const detail=new Set()
  let disposed=0,plates=0,worlds=0
  r.getClearColor=c=>c.copy(background)
  r.getClearAlpha=()=>alpha
  r.setClearColor=(c,a)=>{background.set(c);alpha=a}
  r.clear=()=>{}
  r.render=(s,c)=>{
    const render=r.getRenderTarget()
    if(s!==scene){
      assert.equal(render,world)
      const plate=s.children[0]
      assert.equal(plate.material.premultipliedAlpha,true)
      assert.match(plate.material.fragmentShader,/gl_FragDepth=depth/)
      plates++
      return
    }
    scene.updateMatrixWorld()
    if(c===eye){
      worlds++
      assert.equal(s.background,sky)
      assert.equal(render,world)
      assert.equal(glass.layers.test(c.layers),!pass.subject)
      assert.ok(shadow.layers.test(c.layers))
      return
    }
    if(fail)throw Error('cancelled detail')
    assert.equal(s.background,null)
    assert.equal(alpha,0)
    assert.ok(!shadow.layers.test(c.layers))
    for(const o of [glass,light,sun])assert.ok(o.layers.test(c.layers))
    assert.equal(render.texture.type,HalfFloatType)
    assert.equal(render.depthTexture.image.width,render.width)
    assert.ok(render.width*render.height<=1700000)
    if(!detail.has(render)){
      detail.add(render)
      render.addEventListener('dispose',()=>disposed++)
    }
    const p=new Vector3(.18,1.22,.12).applyMatrix4(body.matrixWorld)
    const a=p.clone().project(eye),b=p.clone().project(c)
    const crop=pass.uniforms.crop.value
    assert.ok(Math.abs((b.x+1)*crop.z+2*crop.x-(a.x+1))<1e-8)
    assert.ok(Math.abs((b.y+1)*crop.w+2*crop.y-(a.y+1))<1e-8)
    assert.ok(Math.abs(a.z-b.z)<1e-12)
    assert.ok(Math.abs(crop.x*world.width-Math.round(crop.x*world.width))<1e-8)
    assert.ok(Math.abs(crop.y*world.height-Math.round(crop.y*world.height))<1e-8)
  }
  const frame=()=>{
    eye.position.copy(car.position).add(new Vector3(0,3.6,8.5))
    eye.lookAt(car.position)
    eye.updateMatrixWorld()
    pass.render(r,write,world,.03,false)
  }
  const restored=()=>{
    assert.equal(sun.layers.mask,3)
    assert.equal(glass.layers.mask,3)
    assert.equal(light.layers.mask,1)
    assert.equal(r.getRenderTarget(),null)
    assert.equal(alpha,.73)
    assert.equal(background.getHex(),0xddeeff)
    assert.equal(scene.background,sky)
    assert.equal(scene.matrixWorldAutoUpdate,true)
  }
  frame();restored()
  car.position.set(2023,55,192)
  frame();restored()
  assert.equal(detail.size,1)
  world.setSize(1600,1000)
  frame();restored()
  assert.equal(disposed,1)
  assert.equal(detail.size,2)
  assert.equal(plates,3)
  assert.equal(pass.uniforms.tall.value,false)
  for(const [w,h] of [[1920,1080],[2730,1536],[1080,2100],[387,805],[844,390]]){
    world.setSize(w,h)
    eye.aspect=w/h
    eye.updateProjectionMatrix()
    const n=plates
    frame();restored()
    assert.equal(plates,n+1,`coverage disabled at ${w}×${h}`)
    assert.equal(pass.uniforms.narrow.value,h>=1080)
    assert.equal(pass.uniforms.tall.value,h===390||w===387)
  }
  assert.equal(disposed,6)
  assert.equal(detail.size,7)
  fail=true
  assert.throws(frame,/cancelled detail/)
  restored()
  pass.subject=undefined
  frame()
  assert.equal(plates,8)
  assert.equal(worlds,10)
  pass.dispose()
  assert.equal(disposed,7)
  shadow.geometry.dispose();glass.geometry.dispose()
  shadow.material.dispose();glass.material.dispose()
  world.dispose();write.dispose()
})

test('coat · a late tile at the same location eases in, a new city discards the old facade',()=>{
  const strip=new CityStrip()
  const shader={uniforms:{},vertexShader:'#include <common>',fragmentShader:'#include <common>'}
  strip.apply(shader)
  const cell={root:new Group(),data:{plan:Int16Array.of(4,56,64,-80,88,-80,88,80,64,80)}}
  const here=new Vector3(0,.42,0)
  const revision=(n,cells)=>strip.update(true,here,n,cells,0,1/60,0)
  const {data,width}=strip.texture.image
  revision(1,[cell])
  assert.equal(data[0],8)
  revision(2,[{root:cell.root,data:{plan:new Int16Array()}}])
  assert.equal(data[0],0)
  assert.equal(data[width*4],8)
  assert.equal(shader.uniforms.uSurveyBalance.value,0)
  for(let i=0;i<5;i++){
    revision(i+3,[cell])
    assert.ok(shader.uniforms.uSurveyBalance.value>0)
    assert.equal(data[width*4],8)
  }
  revision(8,[cell])
  assert.equal(data[0],8)
  revision(9,[{data:cell.data}]) // requests exist but every resident root detached
  assert.ok(data.every(v=>v===0))
  assert.equal(shader.uniforms.uReflectCity.value,false)
  revision(10,[cell])
  strip.reset()
  assert.ok(data.every(v=>v===0))
  revision(11,[])
  assert.ok(data.every(v=>v===0))
  assert.equal(shader.uniforms.uSurveyBalance.value,1)
  strip.dispose()
})

test('Fast coverage · a two-row roof uses bounded memory and bypasses cleanly under pressure',async()=>{
  const {VehiclePass}=await load('vehiclePass')
  const scene=new Scene(),eye=new PerspectiveCamera(56,1.6,.35,2100)
  eye.position.set(0,3.6,8.5)
  eye.lookAt(new Vector3())
  eye.updateMatrixWorld()
  const car=new Group(),hinge=new Group(),metal=new Mesh()
  const world=new WebGLRenderTarget(576,360),write=world.clone()
  hinge.add(metal);car.add(hinge);scene.add(car)
  const pass=new VehiclePass(scene,eye,[])
  pass.economical=true
  const r=fakeRenderer()
  r.getClearColor=c=>c.setHex(0)
  r.getClearAlpha=()=>0
  r.setClearColor=r.clear=()=>{}
  const run=(on=true)=>{
    r.frames.length=0
    pass.subject=on?car:undefined
    pass.render(r,write,world,.05,false)
    assert.equal(metal.layers.mask,1)
  }
  run()
  const crop=r.frames[1]
  assert.equal(r.frames.length,3)
  assert.ok(crop.width*crop.height<100000)
  assert.equal(pass.uniforms.tall.value,false)
  assert.equal(pass.uniforms.narrow.value,true)
  let released=0
  crop.addEventListener('dispose',()=>released++)
  for(let i=0;i<40;i++){
    run()
    assert.equal(crop,r.frames[1])
  }
  world.setSize(1920,1080)
  run()
  assert.deepEqual(r.frames,[world])
  assert.equal(released,1)
  assert.equal(pass.uniforms.enamelDepth.value,null)
  world.setSize(576,360)
  eye.updateMatrixWorld()
  run()
  r.frames[1].addEventListener('dispose',()=>released++)
  run(false)
  assert.deepEqual(r.frames,[world])
  assert.equal(released,2)
  pass.dispose()
  world.dispose();write.dispose()
  metal.geometry.dispose();metal.material.dispose()
})
