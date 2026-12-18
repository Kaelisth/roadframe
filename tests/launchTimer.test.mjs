import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LaunchTimer,quarterMile}=await load('game/launchTimer')
const {TestCar}=await load('vehicle/testCar')
const {departure}=await load('core/departure')
const {topSpeed}=await load('vehicle/garage')
const memory=()=>{
  const data=new Map()
  return {data,setItem:(k,v)=>data.set(k,v),getItem:k=>data.get(k)}
}
const step={model:'gt',dt:1/60,speed:0,from:0,dx:0,dz:0,eligible:true,sliding:false,braking:false,throttle:0,heading:0}
const near=(actual,n,tolerance=.00001)=>assert.ok(Math.abs(actual-n)<tolerance,`${actual} ≉ ${n}`)

function sample(timer,dt,from,speed,extra={}) {
  timer.sample({...step,model:timer.model,dt,from,speed,dz:-(from+Math.max(0,speed))*.5*dt,
    throttle:speed>from?1:0,braking:speed<from,...extra})
}
function accelerate(timer,dt,limit,accel=9) {
  let from=0
  while(from<limit){
    const speed=Math.min(limit,from+accel*dt)
    sample(timer,dt,from,speed)
    from=speed
  }
}

test('launch links · explicit opt-in with no new remote settings',()=>{
  assert.equal(departure('?city=gate&timer=1&car=f6').timer,true)
  for(const url of ['','?timer=0','?timer=yes','?timer=true','?timer=false&timer=1']){
    assert.equal(departure(url).timer,false)
  }
})

test('standing starts · interpolated targets match exact constant-acceleration crossings at varied frame rates',()=>{
  for(const hz of [20,30,60,144]){
    const dt=1/hz,timer=new LaunchTimer(memory())
    timer.open('f6')
    sample(timer,dt,40,40)
    assert.equal(timer.phase,'waiting')
    for(let i=0;i<50;i++)sample(timer,dt,0,0)
    assert.equal(timer.phase,'armed')
    assert.equal(timer.elapsed,0)
    accelerate(timer,dt,90,9)
    for(let i=0;i<7*hz;i++)sample(timer,dt,90,90)
    assert.equal(timer.phase,'runout')
    const r=timer.current
    near(r.to100,100/3.6/9)
    near(r.to200,200/3.6/9)
    near(r.to300,300/3.6/9)
    near(r.quarter,Math.sqrt(2*quarterMile/9))
    near(timer.trap,Math.sqrt(18*quarterMile)*3.6)
    near(r.kilometre,10+550/90)
    near(timer.elapsed,r.kilometre)
    near(timer.distance,1000)
    near(r.peak,324)
    for(let i=0;i<5*hz;i++)sample(timer,dt,90-i*18*dt,90-(i+1)*18*dt)
    assert.equal(timer.phase,'done')
    near(r.brake,(100/3.6)**2/36)
  }
})

test('standing starts · paused clocks, steering cuts, centre resets and interrupted runs cannot produce records',()=>{
  const storage=memory()
  for(const cause of [{eligible:false},{sliding:true},{heading:Math.PI/3},{dx:2112},{speed:NaN}]){
    const timer=new LaunchTimer(storage)
    timer.open('gt')
    accelerate(timer,.05,40)
    const t=timer.elapsed
    sample(timer,0,40,40)
    assert.equal(timer.elapsed,t)
    sample(timer,.05,40,39,cause)
    assert.equal(timer.phase,'invalid')
    assert.equal(storage.data.size,0)
    timer.close()
    sample(timer,.05,0,1)
    assert.equal(timer.phase,'off')
  }
  const timer=new LaunchTimer(storage)
  timer.open('gt')
  accelerate(timer,.05,40)
  sample(timer,.05,40,40,{model:'f6'})
  assert.equal(timer.phase,'waiting')
  assert.equal(timer.model,'f6')
  assert.deepEqual(timer.current,{})
  assert.equal(storage.data.size,0)
})

test('standing starts · a released brake and a turn after the line cannot falsify a stopping distance',()=>{
  const storage=memory(),timer=new LaunchTimer(storage)
  timer.open('gt')
  accelerate(timer,.05,50)
  for(let i=0;i<400;i++)sample(timer,.05,50,50)
  assert.equal(timer.phase,'runout')
  const time=timer.elapsed
  for(let i=0;i<50;i++)sample(timer,.05,50-i,49-i,{braking:i!==37})
  assert.equal(timer.phase,'done')
  assert.equal(timer.current.brake,undefined)
  timer.open('gt')
  near(timer.previous.kilometre,time)
  accelerate(timer,.05,50)
  for(let i=0;i<400;i++)sample(timer,.05,50,50)
  sample(timer,.05,50,49,{heading:Math.PI})
  assert.equal(timer.phase,'done')
  near(timer.elapsed,time)
  timer.open('gt')
  near(timer.previous.kilometre,time)
  assert.equal(timer.previous.brake,undefined)
})

test('standing starts · only physical splits persist, isolated by model and robust to unavailable storage',()=>{
  const storage=memory(),timer=new LaunchTimer(storage)
  storage.data.set('roadframe.accel.v1.gt','{"peak":9999,"to100":"wrong","position":[4,3],"quarter":-15}')
  timer.open('gt')
  assert.deepEqual(timer.previous,{})
  accelerate(timer,.05,35)
  for(let i=0;i<35;i++)sample(timer,.05,35-i,34-i)
  assert.equal(timer.phase,'done')
  const first=timer.current.to100
  near(timer.current.brake,(100/3.6)**2/40)
  assert.deepEqual(Object.keys(JSON.parse([...storage.data.values()][0])).sort(),['brake','peak','to100'])
  timer.open('gt')
  near(timer.previous.to100,first)
  accelerate(timer,.05,35,6)
  for(let i=0;i<35;i++)sample(timer,.05,35-i,34-i)
  timer.open('gt')
  near(timer.previous.to100,first)
  timer.open('s72')
  assert.deepEqual(timer.previous,{})
  const fail=()=>{throw Error('private')}
  const incognito=new LaunchTimer({getItem:fail,setItem:fail})
  incognito.open('apex')
  accelerate(incognito,.05,35)
  for(let i=0;i<35;i++)sample(incognito,.05,35-i,34-i)
  assert.equal(incognito.phase,'done')
  near(incognito.current.to100,first)
  incognito.open('apex')
  near(incognito.previous.to100,first)
  incognito.open('s72')
  assert.deepEqual(incognito.previous,{})
})

test('standing starts · production driveline crosses a kilometre and brakes to a halt at 20 and 60 Hz',t=>{
  const original=[globalThis.window,globalThis.document]
  globalThis.window=new EventTarget()
  globalThis.document=Object.assign(new EventTarget(),{createElement:()=>({getContext:()=>({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},
  })})})
  const car=new TestCar()
  t.after(()=>{
    car.dispose()
    for(const [i,name] of ['window','document'].entries()){
      if(original[i])globalThis[name]=original[i]
      else delete globalThis[name]
    }
  })
  const timer=new LaunchTimer(memory())
  for(const model of ['gt','f6','vx']){
    car.configure(model,1)
    let reference
    for(const hz of [20,60]){
      const dt=1/hz
      timer.open(model)
      car.reset()
      const advance=()=>{
        const {x,z}=car.position,from=car.speed
        car.update(dt)
        timer.sample({...step,model,dt,from,speed:car.speed,dx:car.position.x-x,dz:car.position.z-z,
          heading:car.heading,braking:car.serviceBrake,throttle:car.throttle})
      }
      advance()
      car.setInput('forward',true)
      for(let i=0;timer.phase!=='runout' && i<hz*24;i++)advance()
      assert.equal(timer.phase,'runout')
      if(model==='vx'){
        assert.equal(timer.challenge,'go')
        const mark=timer.current.kilometre
        for(let i=0;i<hz*6&&car.speed*3.6<411.99;i++)advance()
        assert.equal(timer.challenge,'brake')
        near(mark,timer.elapsed)
        assert.ok(timer.current.to400>mark)
      }
      car.setInput('forward',false)
      car.setInput('backward',true)
      for(let i=0;timer.phase!=='done' && i<hz*9;i++)advance()
      assert.equal(timer.phase,'done')
      const splits=timer.current
      t.diagnostic(`${model} · ${hz} Hz · ${JSON.stringify(splits)}`)
      near(splits.peak,topSpeed(model),.01)
      assert.ok(splits.brake>16&&splits.brake<27)
      assert.equal(!!splits.to300,model!=='gt')
      if(model==='vx'){
        assert.equal(timer.challenge,'complete')
        assert.ok(splits.sprint>22&&splits.sprint<24)
        assert.ok(timer.fullDistance>1610&&timer.fullDistance<1640)
        if(reference)near(splits.sprint,reference.sprint,.11)
        timer.open('vx')
        near(timer.previous.to400,Math.min(reference?.to400??Infinity,splits.to400))
        near(timer.previous.sprint,Math.min(reference?.sprint??Infinity,splits.sprint))
      }
      if(reference)for(const k of ['to100','to200','quarter','kilometre'])near(splits[k],reference[k],.06)
      reference=splits
    }
  }
})

test('400–0 · speed after the kilometre, interrupted stops, and missed attempts',()=>{
  for(const cause of ['release','swerve','timeout','handbrake','none']){
    const timer=new LaunchTimer(memory()),dt=.05
    timer.open('vx')
    accelerate(timer,dt,112,5)
    assert.equal(timer.phase,'runout')
    near(timer.elapsed,20)
    near(timer.current.to400,400/3.6/5)
    near(timer.current.peak,403.2)
    if(cause==='timeout')for(let i=0;i<14/dt;i++)sample(timer,dt,112,112)
    for(let i=0;i<112;i++)sample(timer,dt,112-i,111-i,{
      braking:!(cause==='release'&&i===21),sliding:cause==='swerve'&&i===17,handbrake:cause==='handbrake'&&i===2,
    })
    assert.equal(timer.phase,'done')
    if(cause==='none'){
      near(timer.current.sprint,28)
      near(timer.fullDistance,1568)
    }else assert.equal(timer.current.sprint,undefined)
    timer.open('vx')
    near(timer.previous.to400,400/3.6/5)
    near(timer.previous.kilometre,20)
    assert.equal(timer.previous.sprint!==undefined,cause==='none')
    if(cause==='none')near(timer.previous.sprint,28)
  }
})
