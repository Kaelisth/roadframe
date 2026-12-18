import {after,test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {ShaderLib,Vector3,MeshStandardMaterial,RGBADepthPacking} from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {Coupe}=await load('vehicle/coupe')
const {models}=await load('vehicle/garage')
const {selection,keepSelection,original,wraps,rims}=await load('vehicle/options')
const {Orbit,views}=await load('garage/orbit')
const {renderSize}=await load('garage/viewer')

test('the body shop only persists per-model trim. Private browsing and stale data keep working',()=>{
  const saved=new Map(),store={setItem:(key,v)=>saved.set(key,v),getItem:key=>saved.get(key)}
  const spec={wrap:'spectrum',rim:'fan',alloy:'bronze'}
  keepSelection({...spec,model:'gt',finish:'jade',room:'amber'},store)
  assert.deepEqual(selection('gt',store),spec)
  assert.deepEqual(selection('apex',store),original)
  assert.deepEqual(JSON.parse([...saved.values()][0]),spec)
  assert.deepEqual(selection('gt',{getItem:()=>'{"wrap":"__proto__","alloy":5,"rim":"mesh"}'}),{...original,rim:'mesh'})
  for(const value of [null,'','[]','null','['])assert.deepEqual(selection('gt',{getItem:()=>value}),original)
  const fail=()=>{throw new Error('Blocked')}
  assert.doesNotThrow(()=>keepSelection({...spec,model:'gt'},{setItem:fail}))
  assert.deepEqual(selection('gt',{getItem:fail}),original)
})

test('all indexed wheel combinations fit every chassis without an extra draw or wheel rebuild on vinyl changes',()=>{
  const c=new Coupe(true),parts=c.body.children.filter(o=>o.isMesh),carpet=new Map()
  const wheels=c.wheels.children.find(o=>o.isInstancedMesh)
  const track=g=>{
    if(carpet.has(g))return
    carpet.set(g,0)
    g.addEventListener('dispose',()=>carpet.set(g,carpet.get(g)+1))
  }
  const shader={...ShaderLib.physical,uniforms:{}}
  const rubber={...ShaderLib.standard,uniforms:{}}
  parts[0].material.onBeforeCompile(shader)
  wheels.material.onBeforeCompile(rubber)
  try{
    for(const model of models)for(const rim of rims){
      c.configure(model,1,{...original,rim})
      const gs=[...parts,wheels].map(o=>o.geometry)
      gs.forEach(track)
      const tri=gs[0].index.count/3+gs[1].index.count/3+4*gs[2].index.count/3
      assert.ok(tri<=72000,model+' '+rim+' '+tri)
      assert.ok(gs[2].attributes.position.array.every(Number.isFinite))
      assert.ok(gs[2].attributes.normal.array.every(Number.isFinite))
      assert.ok(gs[2].index.array.every(i=>i<gs[2].attributes.position.count))
      assert.equal(wheels.count,4)
      for(const [i,wrap] of wraps.entries()){
        c.configure(model,1,{rim,wrap,alloy:'bronze'})
        assert.equal(shader.uniforms.uWrap.value,i)
        assert.equal(rubber.uniforms.uAlloy.value.getHex(),0xbd8045)
        assert.equal(wheels.geometry,gs[2])
        assert.equal(parts[0].geometry,gs[0])
        assert.equal(parts[1].geometry,gs[1])
      }
    }
  }finally{c.dispose()}
  assert.ok([...carpet.values()].every(n=>n===1))
})

const sizes=[
  [320,568,0,73,320,270],[390,844,0,92,390,441],[430,932,0,97,430,504],
  [844,390,35,60,490,341],[768,1024,0,116,768,678],[1366,768,0,128,961,669],
  [2550,1260,0,170,2148,1116],[1536,2048,0,166,1123,1930],
]
test('garage portrait lens fits the three-quarter and profile silhouettes inside the room on phones, tablets and desktops',()=>{
  for(const model of models)for(const [width,height,left,top,right,bottom] of sizes) {
    const o=new Orbit(),point=new Vector3()
    for(const v of views){
      o.change(v)
      for(let i=0;i<50;i++)o.advance(.05)
      assert.equal(o.advance(.1),false)
      const box={width,height,left,top,right,bottom}
      o.place(box,model)
      assert.ok(o.camera.position.length()<12.5)
      for(const q of o.camera.projectionMatrix.elements)assert.ok(Number.isFinite(q))
      if(!['hero','tail','profile'].includes(v))continue
      for(const x of [-.84,.84])for(const z of [-2.195,2.195])for(const y of [.19,.74]){
        point.set(x,y,z).project(o.camera)
        const px=(point.x+1)*width/2,py=(1-point.y)*height/2
        assert.ok(px>left && px<right && py>top && py<bottom,[v,model,width,height,px,py].join(','))
      }
    }
    o.change('wheel')
    o.scale(1000)
    for(let j=0;j<96;j++){
      o.pan(.068,j<48?.026:-.026)
      o.advance(.088)
      o.place({width,height,left,top,right,bottom},model)
      const p=o.camera.position
      assert.ok(p.y>1.63||Math.abs(p.x)>1.24||Math.abs(p.z)>2.48)
    }
    const {w,h}=renderSize(width,height,4,true)
    assert.ok(w*h<=2124000 && w<=4096 && h<=4096)
  }
})

test('a road scene releases both its standard and instanced depth variants before the driver loses the GL context',async()=>{
  const {shadowFor}=await load('visuals/caster')
  const mat=new MeshStandardMaterial(),other=new MeshStandardMaterial()
  const a=shadowFor(mat),b=shadowFor(other)
  assert.equal(a,shadowFor(mat))
  assert.notEqual(a,b)
  assert.equal(a.depthPacking,RGBADepthPacking)
  const events=[]
  a.addEventListener('dispose',()=>events.push('a'))
  b.addEventListener('dispose',()=>events.push('b'))
  other.dispose();other.dispose()
  assert.deepEqual(events,['b'])
  mat.dispose()
  assert.deepEqual(events,['b','a'])
  const next=shadowFor(mat)
  assert.notEqual(a,next)
  mat.dispose()
})

test('studio softboxes stay in the reflection rig and do not occlude the overhead lens',async()=>{
  const {buildHall}=await load('garage/hall')
  const hall=buildHall()
  const disposed=new Set()
  for(const {material,geometry} of hall.group.children){
    for(const item of [material,geometry])item.addEventListener('dispose',()=>disposed.add(item))
  }
  try{
    let hidden=0
    for(const {geometry:g} of hall.group.children.slice(1)){
      const p=g.attributes.position,indices=g.index.array
      assert.ok(g.drawRange.count>0&&g.drawRange.count<=indices.length)
      for(const i of indices.subarray(0,g.drawRange.count)){
        assert.ok(Math.hypot(p.getX(i),p.getZ(i))>13)
      }
      for(const i of indices.subarray(g.drawRange.count)){
        if(Math.hypot(p.getX(i),p.getZ(i))<5)hidden++
      }
    }
    assert.ok(hidden>32)
  }finally{hall.dispose()}
  assert.equal(disposed.size,8)
})

test('active aero · 31/23 m/s deployment hysteresis, high-speed trim and independent braking',async()=>{
  const {AirBrake}=await load('vehicle/airBrake')
  const actuator=new AirBrake(),wing=actuator.position
  const advance=(v,brake=false,n=360)=>{
    let drag=0
    for(let i=0;i<n;i++)drag=actuator.update(1/120,v,brake)
    return drag
  }
  assert.equal(advance(30),0)
  assert.deepEqual(wing.toArray(),[0,0])
  assert.equal(advance(46),0)
  assert.ok(wing.x>.172 && wing.y>.12)
  advance(27)
  assert.ok(wing.x>.172)
  advance(114)
  assert.ok(wing.x>.172 && wing.y<.023)
  const drag=advance(114,true,76)
  assert.ok(wing.x>.212 && wing.y>.785 && drag>2.67 && drag<2.75)
  assert.equal(advance(12,true),0)
  assert.deepEqual(wing.toArray(),[0,0])
  assert.equal(advance(-7,true),0)
  assert.deepEqual(wing.toArray(),[0,0])
  advance(60)
  actuator.reset()
  assert.deepEqual(wing.toArray(),[0,0])
})

test('VX12 · both rotating foil finishes and the extending spar share one actuator, even after swapping rims',()=>{
  const c=new Coupe(true)
  try{
    c.configure('vx',-1,original)
    const body=c.body.children.filter(o=>o.isMesh)
    assert.equal(body.length,2)
    for(const [i,part] of body.entries()){
      const s={...(i?ShaderLib.standard:ShaderLib.physical),uniforms:{}}
      part.material.onBeforeCompile(s)
      assert.equal(s.uniforms.uAirfoil.value,c.foil.position)
      assert.match(s.vertexShader,/objectNormal\.yz=hinge/)
      assert.match(s.vertexShader,/panelId==11\./)
      const id=part.geometry.getAttribute('panelId').array
      assert.ok(id.includes(11))
      if(i)assert.ok(id.includes(12))
    }
    c.foil.update(.22,65,true)
    const angle=c.foil.position.y
    assert.ok(angle>.66)
    c.configure('vx',-1,{...original,rim:'blade'})
    assert.equal(c.foil.position.y,angle)
    c.configure('f6',1,original)
    assert.deepEqual(c.foil.position.toArray(),[0,0])
  }finally{c.dispose()}
})
