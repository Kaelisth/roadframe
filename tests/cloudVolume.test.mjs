import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'
import { LinearMipmapLinearFilter, RepeatWrapping, RGFormat, Vector3 } from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const {CloudVolume,weatherSize}=await server.ssrLoadModule('/src/visuals/cloudVolume.ts')
const {SkyTransport,CloudShadow}=await server.ssrLoadModule('/src/visuals/march.ts')
const bytes=Uint8Array.from(gunzipSync(readFileSync('src/data/sky/cumulus.bin')))
const ready=()=>new Promise(resolve=>setImmediate(resolve))

test('Cumulus · scalar mass and diffuse depth have a clear boundary and a denser core',()=>{
  const n=160*160
  assert.equal(bytes.length,n*2*32)
  let core=0,shadow=0,outside=0,peak=0
  for(let i=0;i<n;i++){
    assert.equal(bytes[2*i],0)
    assert.equal(bytes[2*(31*n+i)],0)
    let column=0
    for(let j=1;j<31;j++){
      const k=2*(i+j*n),density=bytes[k]
      column+=density
      if(density>223){core++;shadow+=bytes[k+1]}
    }
    if(!column)outside++
    peak=Math.max(peak,column)
  }
  assert.ok(core>8000&&shadow/core<165&&peak>3800)
  assert.ok(outside/n>.5&&outside/n<.85)
})
test('Cumulus · 3D weather evolves in metre space across signed origin resets',()=>{
  const bank=new CloudVolume()
  const eye=new Vector3(47.13,102,-2611.24)
  bank.observer(eye)
  const p=bank.uniforms.skyEye.value.clone()
  for(const [dx,dz] of [[-2456,992],[107500,1906],[371,-4488],[-2e6,10987]]){
    bank.shift(dx,dz)
    eye.add(new Vector3(dx,0,dz))
    bank.observer(eye)
    assert.ok(p.distanceTo(bank.uniforms.skyEye.value)<1e-11)
  }
  eye.x+=120
  bank.observer(eye)
  assert.ok(Math.abs((bank.uniforms.skyEye.value.x-p.x)*weatherSize-120)<1e-9)
  bank.reset()
  bank.observer({x:0,y:0,z:0})
  assert.deepEqual(bank.uniforms.skyEye.value.toArray(),[0,0,1830])
  bank.dispose()
})
test('Cumulus · Fast stays light and each High allocation is retired, even after an in-flight switch',async()=>{
  let wake,reads=0,retired=0
  const bank=new CloudVolume((_,signal,cap)=>{
    assert.ok(!signal.aborted&&cap===bytes.length)
    reads++
    return new Promise(r=>{wake=r})
  })
  const {vapour,massMix}=bank.uniforms
  bank.update(false,.04)
  assert.equal(reads,0)
  bank.update(true,.04)
  bank.update(false,.04)
  wake(bytes.buffer)
  await ready()
  assert.equal(vapour.value,null)
  for(let i=0;i<4;i++){
    for(let j=0;j<24;j++)bank.update(true,.033)
    const map=vapour.value
    assert.equal(map.format,RGFormat)
    assert.equal(map.wrapT,RepeatWrapping)
    assert.equal(map.minFilter,LinearMipmapLinearFilter)
    assert.ok(map.isData3DTexture&&map.generateMipmaps&&map.image.depth===32)
    assert.equal(massMix.value,1)
    map.addEventListener('dispose',()=>retired++)
    if(i===3)bank.dispose()
    else bank.update(false,.04)
    assert.equal(retired,i+1)
    assert.equal(vapour.value,null)
    assert.equal(massMix.value,0)
  }
  bank.dispose()
  assert.equal(retired,4)
  assert.equal(reads,1)
})
test('Cumulus · failure, corrupt packed data and late completion leave the lightweight sky usable',async()=>{
  for(const read of [async()=>new ArrayBuffer(20),async()=>{throw Error('offline')}]){
    const bank=new CloudVolume(read)
    bank.update(true,.02)
    await ready()
    bank.update(true,.02)
    assert.equal(bank.uniforms.vapour.value,null)
    bank.dispose()
  }
  let done,token
  const bank=new CloudVolume((_,signal)=>new Promise(resolve=>{done=resolve;token=signal}))
  bank.update(true,.04)
  bank.dispose()
  assert.ok(token.aborted)
  done(bytes.buffer)
  await ready()
  assert.equal(bank.uniforms.vapour.value,null)
})

test('Cumulus · only complete sweeps reach mirrors and the sky, with bounded writes and zero stale buffers',()=>{
  const sky=new SkyTransport()
  const u=sky.uniforms
  const allocated=new Set(),retired=new Set()
  const old={}
  let target=old,tick=0,px=0,draws=0,defer=true
  const renderer={
    domElement:{width:1300,height:720},autoClear:true,
    getRenderTarget:()=>target,setRenderTarget:t=>{target=t},
    render(quad){
      assert.equal(this.autoClear,false)
      assert.ok(target.scissorTest&&!target.depthBuffer)
      if(!allocated.has(target)){
        allocated.add(target)
        target.addEventListener('dispose',e=>retired.add(e.target))
      }
      assert.notEqual(target.texture,u.cloudA.value)
      assert.notEqual(target.texture,u.cloudB.value)
      if(defer)return
      const {x,z,w}=target.scissor
      assert.equal(x,px)
      px+=z
      if(px===target.width)px=0
      assert.equal(w,target.height)
      draws++
      quad.onAfterRender()
    },
  }
  const eye=new Vector3(.998,.8,1780),sun=new Vector3(.6,.8,0)
  function frame(dt=.05) {
    sky.render(renderer,{}, {},eye,sun,0,tick+=dt)
    assert.equal(target,old)
    assert.ok(renderer.autoClear)
  }
  frame()
  assert.equal(u.cloudA.value,null)
  defer=false
  frame()
  const a=u.cloudA.value
  assert.ok(a&&a===u.cloudB.value)
  frame(0)
  assert.equal(draws,1)
  eye.x=.002
  frame()
  // The shortest periodic displacement is +43.6 m less the east wind.
  assert.ok(Math.abs(u.driftA.value.x-(43.6-10.3*.05)/(1780-1830*.29+309))<1e-10)
  for(let i=1;i<23;i++)frame()
  assert.equal(u.cloudB.value,a)
  frame()
  assert.ok(a!==u.cloudB.value)
  assert.equal(u.cloudA.value,a)
  assert.equal(px,0)
  for(let i=0;i<181;i++)frame()
  assert.equal(allocated.size,4)
  assert.equal(retired.size,1)
  assert.ok(px>0)
  sky.clear()
  px=0 // partial sweep was retired
  assert.equal(retired.size,4)
  assert.equal(u.cloudA.value,null)
  assert.equal(u.cloudB.value,null)
  frame()
  frame()
  sky.dispose()
  assert.equal(allocated.size,6)
  assert.deepEqual(retired,allocated)
})

test('Cumulus · water and terrain use the same periodic projection regardless of rebase, altitude or observer',()=>{
  const observer=new CloudVolume(),mask=new CloudShadow()
  const p=new Vector3(-2727,127.58,6183),tree=new Vector3(153,27,-3138),sun=new Vector3(.6,.8,0)
  const compute=()=>{
    observer.observer(p)
    mask.set({},p,observer.uniforms.skyEye.value,20,sun,0,.92)
    const axis=mask.uCloudBase.value,path=mask.uLightSlope.value
    assert.equal(axis.w,.92)
    const h=axis.z+1030*.38-tree.y
    const u=axis.x+(tree.x+path.x*h)/weatherSize
    const v=axis.y+(tree.z+path.y*h)/weatherSize
    return [u-Math.floor(u),v-Math.floor(v)]
  }
  const [x,z]=compute()
  for(const [dx,dz] of [[2727,-3523],[-58293,2257],[21,18004]]){
    observer.shift(dx,dz)
    p.x+=dx+125;p.z+=dz+61;p.y+=35
    tree.x+=dx;tree.z+=dz
    const [u,v]=compute()
    assert.ok(Math.hypot(u-x,v-z)<1e-10)
  }
  mask.clear()
  assert.equal(mask.uHumidity.value,null)
  assert.equal(mask.uCloudBase.value.w,0)
  observer.dispose()
})
