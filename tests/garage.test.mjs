import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { ShaderLib, Vector3 } from 'three'
import { createServer } from 'vite'

const server = await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load = module => server.ssrLoadModule('/src/'+module+'.ts')
const { Coupe } = await load('vehicle/coupe')
const {gearText}=await load('vehicle/gearbox')
const {GamepadInput}=await load('vehicle/gamepad')
const { models,garage,topSpeed } = await load('vehicle/garage')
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
        const n=g.getAttribute('normal')
        for(let k=0;k<n.count;k++)assert.ok(Math.hypot(n.getX(k),n.getY(k),n.getZ(k))>.98,
          model+' panel '+i+' vertex '+k)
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
      if(model==='r4') assert.ok(Math.abs(r.x-l.x-1.248)<1e-6 && Math.abs(l.y-.767)<1e-6)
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
    for (const model of ['spyder','apex','s72','r4','gt','spyder']) {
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

function withCar(t,dispose=true){
  const orig=[globalThis.document,globalThis.window]
  const sink=new EventTarget()
  globalThis.window=sink
  globalThis.document=Object.assign(new EventTarget(),{createElement:()=>({getContext:()=>({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},
  })})})
  const car=new TestCar()
  t.after(()=>{
    if(dispose)car.dispose()
    for(const [i,name] of ['document','window'].entries()) {
      if (orig[i]) globalThis[name]=orig[i]
      else delete globalThis[name]
    }
  })
  return car
}

test('the ordinary accelerator and the overtake map reach the same high, model-specific red line',t=>{
  const car=withCar(t,false), speeds={}
  try {
    for(const model of models) {
      car.reset()
      car.configure(model,1)
      car.setInput('forward',true)
      car.setInput('boost',true)
      for(let i=0;i<510;i++) {
        car.update(.05)
        if(i===19) speeds[model]=car.speed
      }
      assert.ok(Math.abs(car.speed*3.6-topSpeed(model))<.001,model+' top '+car.speed*3.6)
      assert.equal(car.gearbox.reading.gear,garage[model].ratios.length-1)
      assert.ok(Math.abs(car.gearbox.reading.rpm-garage[model].line)<1)
      car.setInput('boost',false)
      car.update(.05)
      assert.ok(Math.abs(car.speed*3.6-topSpeed(model))<.001)
      car.reset()
      car.setInput('forward',true)
      const step=[]
      for(let i=0;i<540;i++){
        car.update(.05,{step(p,h){
          step.push(Math.hypot(p.vx,p.vz)*h)
          return {...p,x:p.x+p.vx*h,z:p.z+p.vz*h,surfaceY:.36}
        }})
        if(i===19) assert.ok(car.speed<speeds[model])
      }
      assert.ok(Math.abs(car.speed*3.6-topSpeed(model))<.001)
      assert.ok(Math.max(...step)<=.30+1e-8)
      car.setInput('handbrake',true)
      car.update(.05)
      assert.equal(car.braking,true)
      car.clearInput()
    }
    assert.deepEqual(models.map(topSpeed),[268,306,238,204,222,332,412])
    assert.ok(speeds.apex>speeds.gt && speeds.gt>speeds.spyder && speeds.spyder>speeds.s72)
  } finally {car.dispose()}
})

test('sequential drive · every gear reaches redline with rev matching, torque cut and downshift protection',t=>{
  const car=withCar(t),box=car.gearbox
  const caps=new Set()
  for(const model of models){
    car.reset();car.configure(model,1)
    box.setManual(true,0)
    assert.equal(box.shift(1,car.speed),'stopped')
    assert.equal(gearText(0,0,box.reading),'M1')
    car.setInput('forward',true)
    for(let gear=1;gear<=box.count;gear++){
      for(let i=0;i<180;i++)car.update(.05)
      const n=box.reading
      assert.equal(n.gear,gear-1)
      assert.equal(gearText(car.speed,1,n),'M'+gear)
      assert.ok(Math.abs(car.speed-box.limit)<.001)
      if(gear===1)caps.add(Math.round(car.speed*3.6))
      if(gear>1)assert.equal(box.shift(-1,car.speed),'redline')
      if(gear===box.count){
        assert.equal(n.light,false)
        assert.equal(box.shift(1,car.speed),'limit')
        break
      }
      assert.ok(n.light && n.rpm>5980)
      const speed=car.speed,rpm=n.rpm
      assert.equal(box.shift(1,car.speed),'shifted')
      assert.equal(box.shift(1,car.speed),'busy')
      car.update(.04)
      assert.ok(car.speed<=speed && n.coupling===0 && n.rpm<rpm)
    }
    assert.ok(Math.abs(car.speed*3.6-topSpeed(model))<.001)
    car.setInput('forward',false)
    car.setInput('backward',true)
    for(let j=0;j<130;j++)car.update(.05)
    assert.equal(gearText(car.speed,1,box.reading),'R')
    assert.equal(box.reading.gear,0)
  }
  assert.ok(caps.size>=4)
})

test('sequential drive · a cruise takes temporary control and hands back a usable gear while rolling',t=>{
  const car=withCar(t),box=car.gearbox
  assert.equal(box.shift(1,15),'off')
  box.setManual(true,0)
  box.assisted=true
  car.setAnalog({steering:0,pedal:1,handbrake:false,boost:true})
  for(let j=0;j<64;j++)car.update(.05)
  assert.equal(box.reading.manual,false)
  assert.ok(car.speed*3.6>100)
  box.assisted=false;car.clearInput()
  car.update(.05)
  assert.ok(box.reading.manual && box.limit>=car.speed && box.reading.gear>=2)
  const old=car.speed
  car.update(0)
  assert.equal(car.speed,old)
  box.setManual(false,car.speed)
  assert.equal(box.reading.manual,false)
})

test('standard pad · shift paddles use edges and cannot queue an input while paused',()=>{
  const pad=new GamepadInput(),buttons=Array.from({length:10},()=>({pressed:false,value:0}))
  const device={index:0,mapping:'standard',connected:true,axes:[0],buttons}
  const log=[],tick=(active=true)=>pad.sample([device],active,key=>log.push(key))
  buttons[5].pressed=true;tick();tick();tick()
  buttons[5].pressed=false;tick()
  buttons[4].pressed=true;tick(false);tick()
  buttons[4].pressed=false;tick()
  buttons[4].pressed=true;tick()
  assert.deepEqual(log,['shiftUp','shiftDown'])
})

test('top-speed runs · frame-independent launches, brake distance and no cruise ceiling on the pad',t=>{
  const car=withCar(t)
  for(const model of models){
    const max=topSpeed(model),timing=[]
    for(const dt of [.05,1/60,1/144]){
      car.reset()
      car.configure(model,-1)
      car.setAnalog({steering:0,pedal:1,handbrake:false,boost:false})
      let first,second,time=0
      const start=car.position.clone()
      while(time<32 && car.speed*3.6<max-.001){
        car.update(dt);time+=dt
        if(first===undefined && car.speed*3.6>=100)first=time
        if(second===undefined && car.speed*3.6>=200)second=time
      }
      assert.ok(first>1.75 && first<4.2 && second>first && second<22)
      assert.ok(time<27)
      const distance=start.distanceTo(car.position)
      const top=Math.abs(car.speed*3.6)
      assert.ok(Math.abs(max-top)<.001)
      car.setAnalog({steering:0,pedal:-1,handbrake:false,boost:false})
      const before=car.position.clone()
      for(let i=0;i<8/dt && car.speed>0;i++)car.update(dt)
      const braking=before.distanceTo(car.position)
      assert.ok(car.speed<=0 && (model==='vx'?braking>280&&braking<294:braking>90&&braking<220),model+' brake '+braking)
      timing.push([time,distance,braking])
      if(dt===1/60)t.diagnostic(`${model} · 100 in ${first.toFixed(2)}s, 200 in ${second.toFixed(2)}s, ${top.toFixed()} km/h in ${time.toFixed(2)}s over ${distance.toFixed()}m, stops in ${braking.toFixed()}m`)
    }
    const [slow,,fast]=timing
    assert.ok(Math.abs(slow[0]-fast[0])<.066)
    assert.ok(Math.abs(slow[1]-fast[1])<5)
    assert.ok(Math.abs(slow[2]-fast[2])<.8)
  }
})

test('emergency steering · a dropped frame cannot advance the F6 through a lane or pivot it on the spot',t=>{
  const car=withCar(t)
  car.configure('f6',1)
  car.heading=0
  car.speed=- (car.vz= -topSpeed('f6')/3.6)
  car.setInput('right',true)
  const origin=car.position.clone()
  car.update(10)
  assert.ok(car.position.distanceTo(origin)<4.62)
  for(let i=1;i<10;i++)car.update(.05)
  assert.ok(car.heading>.055 && car.heading<.16)
  assert.ok(car.speed>80)
  car.configure('s72',1)
  car.update(.05)
  assert.ok(Math.abs(car.speed*3.6)<=topSpeed('s72')+.001)
  assert.ok(Number.isFinite(car.gearbox.reading.rpm))
  assert.ok(car.gearbox.reading.gear<5)
})

test('combined brake and reverse · hold at rest, release for immediate reverse, long press for a deliberate shift',t=>{
  const car=withCar(t)
  for(const hz of [20,60,144]){
    const run=n=>{for(let i=0;i<n;i++)car.update(1/hz)}
    car.reset(.771)
    car.setInput('forward',true)
    run(3*hz)
    car.setInput('forward',false)
    car.setInput('backward',true)
    for(let i=0;i<4*hz&&car.speed>1e-4;i++)run(1)
    const position=car.position.clone()
    run(Math.floor(.4*hz))
    assert.ok(Math.abs(car.speed)<1e-4 && car.serviceBrake && car.throttle===0)
    assert.ok(position.distanceTo(car.position)<1e-4)
    run(Math.ceil(.2*hz))
    assert.ok(car.speed<-.1 && !car.serviceBrake)
    car.reset()
    car.setInput('forward',true)
    run(hz)
    car.setInput('forward',false)
    car.setInput('backward',true)
    for(let i=0;i<2*hz&&car.speed>1e-4;i++)run(1)
    assert.ok(car.serviceBrake)
    car.setInput('backward',false)
    run(1)
    car.setInput('backward',true)
    run(1)
    assert.ok(car.speed<0 && !car.serviceBrake)
  }
})
