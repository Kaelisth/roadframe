import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { ShaderLib, Vector3 } from 'three'
import { createServer } from 'vite'

const server = await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load = module => server.ssrLoadModule('/src/'+module+'.ts')
const { Coupe } = await load('vehicle/coupe')
const { models } = await load('vehicle/garage')
const { TestCar, CAR_HALF_WIDTH } = await load('vehicle/testCar')

test('each car fits the road envelope with independent light groups, finite indexed parts and four instanced wheels',()=>{
  const car=new Coupe(), variations=new Set()
  try {
    const body=car.body.children.filter(o=>o.isMesh)
    const wheels=car.wheels.children.find(o=>o.isInstancedMesh)
    assert.equal(body.length,2)
    assert.equal(wheels.count,4)
    for(const [index,model] of models.entries()) {
      car.configure(model,1)
      const shader={...ShaderLib.physical,uniforms:{}}
      body[0].material.onBeforeCompile(shader)
      assert.equal(shader.uniforms.uCarStyle.value,index)
      for(const [i,mesh] of [...body,wheels].entries()) {
        const g=mesh.geometry
        g.computeBoundingBox()
        const {min,max}=g.boundingBox
        assert.ok(Math.max(Math.abs(min.x),max.x)<=CAR_HALF_WIDTH)
        assert.ok(max.z<2.34 && min.z> -2.34)
        for(const name of ['position','normal','color']) assert.ok(g.attributes[name].array.every(Number.isFinite))
        assert.ok(g.index.array.every(j=>j<g.attributes.position.count))
        if (i===2) continue
        const ids=g.attributes.surfaceId.array
        assert.equal(new Set(ids).size,i?4:2)
        const index=g.index.array
        for(let t=0;t<index.length;t+=3) {
          assert.equal(ids[index[t]],ids[index[t+1]])
          assert.equal(ids[index[t]],ids[index[t+2]])
        }
      }
      const l=new Vector3(),r=new Vector3()
      car.getTailLightSpan(l,r)
      assert.ok(r.x>l.x && l.z>2 && l.z<2.3)
      if(model==='spyder') assert.ok(Math.abs(r.x-l.x-1.126)<1e-6)
      if(model==='s72') {
        assert.ok(Math.abs(r.x-l.x-1.36)<1e-6 && l.y>.65 && l.y<.66)
        assert.ok(car.beam.color.r>car.beam.color.b)
      }else assert.ok(car.beam.color.b>car.beam.color.r)
      const triangles=body.reduce((n,m)=>n+m.geometry.index.count/3,4*wheels.geometry.index.count/3)
      assert.ok(triangles>30000 && triangles<72000)
      variations.add(triangles)
    }
    assert.equal(variations.size,models.length)
  } finally {car.dispose()}
})

test('garage changes replace only retired meshes and switching traffic side moves the driver, preserving the wheels',()=>{
  const car=new Coupe()
  const meshes=[...car.body.children.filter(o=>o.isMesh),car.wheels.children.find(o=>o.isInstancedMesh)]
  const watched=new Map()
  const watch=()=>{
    for(const mesh of meshes) for(const r of [mesh.geometry,mesh.material]) {
      if (!watched.has(r)) {
        watched.set(r,0)
        r.addEventListener('dispose',()=>watched.set(r,watched.get(r)+1))
      }
    }
  }
  try {
    watch()
    for (const model of ['spyder','apex','s72','gt','spyder']) {
      const old=meshes.map(m=>m.geometry)
      car.configure(model,1)
      watch()
      for (const r of old) assert.equal(watched.get(r),1)
      for(const m of meshes) assert.equal(watched.get(m.material),0)
      const [a,b,c]=meshes.map(m=>m.geometry)
      car.configure(model,1)
      assert.deepEqual(meshes.map(m=>m.geometry.uuid),[a.uuid,b.uuid,c.uuid])
      car.configure(model,-1)
      watch()
      assert.equal(watched.get(a),1)
      assert.equal(watched.get(b),1)
      assert.equal(c,meshes[2].geometry)
      assert.notDeepEqual(b.attributes.position.array,meshes[1].geometry.attributes.position.array)
    }
  } finally {car.dispose()}
  for (const count of watched.values()) assert.equal(count,1)
})

test('different driving profiles change acceleration while retaining the same boost ceiling',t=>{
  const orig=[globalThis.document,globalThis.window]
  const sink=new EventTarget()
  globalThis.window=sink
  globalThis.document=Object.assign(new EventTarget(),{createElement:()=>({getContext:()=>({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},
  })})})
  t.after(()=>{
    for(const [i,name] of ['document','window'].entries()) {
      if (orig[i]) globalThis[name]=orig[i]
      else delete globalThis[name]
    }
  })
  const car=new TestCar(), speeds={}
  try {
    for(const model of models) {
      car.reset()
      car.configure(model,1)
      car.setInput('forward',true)
      car.setInput('boost',true)
      for(let i=0;i<100;i++) {
        car.update(.05)
        if(i===19) speeds[model]=car.speed
      }
      assert.ok(Math.abs(car.speed*3.6-120)<.001)
      car.setInput('handbrake',true)
      car.update(.05)
      assert.equal(car.braking,true)
      car.clearInput()
    }
    assert.ok(speeds.apex>speeds.gt && speeds.gt>speeds.spyder && speeds.spyder>speeds.s72)
  } finally {car.dispose()}
})
