import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import ts from 'typescript'
import { createServer } from 'vite'
import { RedFormat,ShaderLib } from 'three'
import { readFileSync,readdirSync } from 'node:fs'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {GroundLight}=await load('visuals/groundLight')
const {TravellingShade}=await load('visuals/travellingShade')
const {planCrowd,stepPedestrian}=await load('map/footsteps')

test('one depthless red channel collects a moving fleet and articulated pedestrians and releases on a Fast bypass',()=>{
  const lamp=new GroundLight(),shade=lamp.moving
  const shader={uniforms:{},fragmentShader:ShaderLib.lambert.fragmentShader,vertexShader:ShaderLib.lambert.vertexShader}
  lamp.apply(shader,'1.')
  const {uMovingChart,uMoving}=shader.uniforms
  assert.equal(uMoving.value,null)
  const state={name:'main'}
  let fail=false,renders=0
  const renderer={
    target:state,autoClear:false,shadowMap:{needsUpdate:true},
    getRenderTarget(){return this.target},
    setRenderTarget(t){this.target=t},
    render(scene,camera){
      renders++
      assert.ok(this.autoClear&&!this.shadowMap.needsUpdate)
      assert.equal(scene.children.length,1)
      assert.ok(camera.isCamera)
      assert.equal(this.target.texture.format,RedFormat)
      assert.equal(this.target.depthBuffer,false)
      assert.equal(this.target.texture,uMoving.value)
      if(fail)throw new Error('simulated context loss')
    },
  }
  shade.begin(0,0,'day','clear')
  const {scene,g,target,a,b}=shade.gpu
  const list=planCrowd()
  for(const [i,lane] of list.entries()){
    const p=stepPedestrian(lane,44,{})
    shade.person(p,lane.seed,0,0,1)
    if(i<24)shade.vehicle(5,i,1,.98,i%5)
  }
  shade.vehicle(1,1,.58,1,'s72')
  shade.render(renderer)
  assert.equal(renders,1)
  assert.ok(g.instanceCount>550&&g.instanceCount<a.count)
  for(const attr of [a,b]) {
    assert.ok(attr.array.every(Number.isFinite))
    assert.equal(attr.updateRanges.length,1)
    assert.equal(attr.updateRanges[0].count,4*g.instanceCount)
  }
  assert.equal(renderer.target,state)
  assert.ok(!renderer.autoClear&&renderer.shadowMap.needsUpdate)
  fail=true
  assert.throws(()=>shade.render(renderer),/context loss/)
  assert.equal(renderer.target,state)
  assert.ok(!renderer.autoClear&&renderer.shadowMap.needsUpdate)
  let disposed=0
  for(const resource of [target,g,scene.children[0].material])resource.addEventListener('dispose',()=>disposed++)
  shade.dispose();shade.dispose()
  assert.equal(disposed,3)
  assert.equal(uMoving.value,null)
  assert.equal(uMovingChart.value.z,0)
  lamp.dispose()
})

test('dynamic shadows follow a rebase, fade at night, ignore unloaded actors and stay within capacity',()=>{
  const s=new TravellingShade()
  const pose={x:-4,z:6,height:0,yaw:.894,metres:942,gait:1}
  function pass(x,z){
    s.begin(x,z,'dusk','rain')
    s.vehicle(x+2,z-1,Math.PI*.42,1,'apex')
    s.person(pose,.37,x,z,1.001)
    return s.gpu.a.array.slice(0,s.count*4).map((v,i)=>v-(i%2?z:x))
  }
  const near=pass(2013,-3011)
  const after=pass(0,0)
  assert.ok(near.length>55&&after.every((x,i)=>Math.abs(near[i]-x)<.0002))
  s.begin(0,0,'night','clear')
  s.vehicle(0,0,.2,1,'gt')
  s.vehicle(88,0,.2)
  s.person(pose,.33,-228,4,1)
  assert.equal(s.count,0)
  s.person(pose,.33,0,0,1)
  assert.equal(s.count,2)
  for(let i=0;i<1300;i++)s.vehicle(0,0,0)
  assert.equal(s.count,s.gpu.a.count)
  s.dispose()
})

// The TS checker cannot diagnose shader locals named after a GLSL ES
// reserved word. Exercise the source snippets, then compile the actual
// variants in the browser suite, including the injected Three.js chunks.
test('inline GLSL does not declare future-reserved identifiers',()=>{
  const dir=new URL('../src/',import.meta.url)
  const words='cast patch sample filter resource active partition subroutine common input output half namespace image buffer shared union packed centroid signed typedef template this resource inline public friend row_major layout volatile'.split(' ')
  const pattern=new RegExp(String.raw`\b(?:int|uint|float|(?:[biu]?vec|mat)[234]|bool|void)\s+(?:${words.join('|')})\b`,'g')
  for(const file of readdirSync(dir,{recursive:true}))if(file.endsWith('.ts')){
    const text=readFileSync(new URL(file,dir),'utf8')
    const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest)
    const inspect=node=>{
      if(ts.isStringLiteralLike(node)||ts.isTemplateLiteralToken(node)){
        const snippet=node.text.replace(/\/\/.*|\/\*[\s\S]*?\*\//g,'')
        assert.deepEqual(snippet.match(pattern),null,file)
      }
      ts.forEachChild(node,inspect)
    }
    inspect(source)
  }
})

test('celestial basis maps declination to the local horizon, east to positive X, and preserves catalogue positions',async()=>{
  const {toHorizon,resolveStars}=await load('visuals/observatory')
  const {Vector3}=await import('three')
  for(const lat of [-71,-37,0,35.6595,48.8738,84]) {
    const m=toHorizon(lat,0)
    const pole=new Vector3(0,0,1).applyMatrix3(m)
    assert.ok(Math.abs(Math.asin(pole.y)*180/Math.PI-lat)<1e-6)
    assert.ok(pole.z<0)
    assert.ok(new Vector3(0,1,0).applyMatrix3(m).distanceTo(new Vector3(1,0,0))<1e-9)
    assert.ok(Math.abs(m.determinant()-1)<1e-9)
  }
  const {centers,photometry}=resolveStars()
  assert.equal(centers.length,6822*3)
  assert.equal(photometry.length,6822*2)
  const pt=new Vector3()
  let sirius=Infinity
  for(let i=0;i<centers.length;i+=3) {
    pt.fromArray(centers,i)
    assert.ok(Math.abs(pt.length()-1)<1e-6)
    const ra=Math.atan2(pt.y,pt.x)*180/Math.PI
    const dec=Math.asin(pt.z)*180/Math.PI
    if(photometry[i/3*2]>.9)sirius=Math.min(sirius,Math.hypot(ra-101.287,dec+16.716))
  }
  assert.ok(sirius<.18)
})

test('a single, camera-relative point field follows the night mask and releases alongside the dome',async()=>{
  const {CitySky}=await load('visuals/sky')
  const {Vector3,Color}=await import('three')
  const sky=new CitySky()
  const night=()=>sky.set('night','clear',new Color(0x242341),new Vector3(1,2,3))
  const move=()=>sky.advance(.035,true)
  night()
  sky.place(37.1,'monument')
  move()
  const stars=sky.mesh.children[0]
  const m=stars.material.uniforms.uHorizon.value.clone()
  assert.ok(stars.visible && stars.geometry.attributes.position.count>6000)
  assert.ok(!stars.material.depthWrite)
  sky.advance(.01,false)
  assert.equal(stars.visible,false)
  sky.place(48.8738,'paris')
  sky.set('night','fog',new Color(),new Vector3(1,2,3))
  move()
  assert.equal(stars.visible,false)
  night()
  move()
  assert.ok(stars.visible && !m.equals(stars.material.uniforms.uHorizon.value))
  sky.set('day','clear',new Color(),new Vector3(1,2,3))
  move()
  assert.equal(stars.visible,false)
  assert.equal(sky.mesh.children.length,1)
  let disposed=0
  for(const item of [sky.mesh.geometry,sky.mesh.material,stars.geometry,stars.material,sky.mesh.material.uniforms.airField.value])
    item.addEventListener('dispose',()=>disposed++)
  sky.dispose()
  assert.equal(disposed,5)
  assert.equal(sky.mesh.children.length,0)
})
