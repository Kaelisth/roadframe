import {after,test} from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {gridHeading}=await load('game/race')
const {CityRuns}=await load('game/runs')
const {gates}=await load('game/itinerary')
const {Passport}=await load('game/passport')
const {Championship,score,cupKey,maximum}=await load('game/cup')
const {DEPARTURES}=await load('core/cities')
const {relativeSound}=await load('audio/paddock')
const {unpackGrid}=await load('vehicle/gridModels')
const straight=(width=9,length=762)=>({length,path:[0,length].map(s=>({x:0,z:-s,s,width,y:.37,layer:0,key:'a',kind:'primary'}))})
const driver={x:0,z:0,driveSide:1,layer:0,key:'a',heading:0,sliding:false,speed:0,source:'archive',recovering:false}
const trip=(route,cup='club')=>({mode:'sprint',legs:[{route,name:'Trial'}],length:route.length,cup})
const city=(restore=()=>true)=>new CityRuns({toGeo:(x,z)=>({lon:x/1e5,lat:z/1e5})},
  {readyAt:()=>true,revision:1},{},restore,undefined,()=>'brooklyn')
function makeGame(route,cup='club',d=driver){
  const runs=city()
  runs.update(.05,{...d})
  assert.ok(runs.start(trip(route,cup)))
  for(let j=0;j<60;j++)runs.update(.05,{...d})
  return runs
}
function memory(){
  const values=new Map()
  return {getItem:key=>values.get(key)??null,setItem:(k,v)=>values.set(k,v)}
}

test('championship counts the strongest result by region only, and never stores a route',()=>{
  const storage=memory(),cup=new Championship(storage)
  assert.equal(cup.total,0)
  for(const [id,source] of [['brooklyn','mock'],['custom','live'],['__proto__','archive']]){
    assert.equal(cup.record(id,source,{place:1,division:'pro'}),undefined)
  }
  const win=cup.record('brooklyn','live',{place:1,division:'club',lon:-73.9})
  assert.equal(win.gain,10)
  assert.equal(cup.record('brooklyn','archive',{place:2,division:'pro'}).gain,0)
  assert.equal(cup.record('brooklyn','archive',{place:1,division:'pro'}).gain,5)
  assert.equal(new Passport(storage).canUse('cobalt'),false)
  const change=cup.record('tokyo','archive',{place:2,division:'pro'})
  assert.equal(change.unlocked,true)
  assert.equal(change.total,24)
  const other=new Passport(storage)
  assert.equal(other.canUse('cobalt'),true)
  assert.equal(other.canUse('flare'),false)
  assert.deepEqual(Object.keys(JSON.parse(storage.getItem(cupKey)).brooklyn).sort(),['division','place'])
  for(const area of DEPARTURES)other.cup.record(area.id,'live',{place:1,division:'pro'})
  assert.equal(other.cup.total,maximum)
  assert.equal(other.cup.trophies,4)
  assert.equal(cup.record('tokyo','archive',{place:1,division:'club'}).gain,0)
  assert.equal(cup.total,maximum)
})

test('stale storage and a rejected championship write cannot grant a car finish',()=>{
  const cup=new Championship({getItem:()=>JSON.stringify({tokyo:{place:0,division:'pro'},gate:{place:1,division:'constructor'},
    paris:{place:2,division:'club'},alien:{place:1,division:'pro'}}),setItem(){throw Error('no storage')}})
  assert.equal(cup.count,1)
  assert.equal(cup.total,6)
  assert.equal(cup.record('bixby','archive',{place:5,division:'pro'}),undefined)
  assert.equal(cup.record('paris','archive',{place:3,division:'pro'}).gain,0)
  assert.equal(cup.record('paris','archive',{place:1,division:'pro'}).gain,9)
  assert.equal(score(cup.best('paris')),15)
})

test('paused grid, stationary launch, opposite driving sides, locked retries and source changes',()=>{
  const route=straight(),a=city(),b=city()
  for(const [r,driveSide] of [[a,1],[b,-1]]){
    r.update(.05,{...driver,speed:23,heading:Math.PI,driveSide})
    assert.ok(!r.canCruise(trip(route)))
    assert.ok(!r.start(trip(route),true))
    assert.ok(r.start(trip(route)))
    assert.equal(r.position.speed,0)
    assert.equal(r.position.heading,0)
    assert.equal(r.race.place,4)
    assert.equal(r.race.countdown,3)
    assert.equal(r.rival,undefined)
    assert.equal(r.guiding.pack.length,3)
    assert.ok(driveSide*r.race.cars[2].lane<0)
    assert.ok(driveSide*r.position.x>0)
    for(let i=0;i<120;i++)r.update(0,{...driver,driveSide})
    assert.equal(r.race.countdown,3)
    for(let i=0;i<59;i++)r.update(.05,{...driver,driveSide})
    assert.equal(r.race.countdown,1)
    assert.equal(r.race.clock,0)
    assert.equal(r.active.elapsed,0)
    assert.ok(r.locked)
    r.update(.05,{...driver,driveSide})
    assert.ok(!r.locked)
    for(let i=0;i<30;i++)r.update(.05,{...driver,driveSide})
    assert.ok(r.race.clock>1.49)
    assert.ok(r.race.cars.every(c=>c.speed>4))
    assert.ok(r.retry())
    assert.ok(r.locked)
    assert.equal(r.race.clock,0)
    r.update(.05,{...driver,driveSide,source:'mock'})
    assert.equal(r.active.ended,'newSource')
    assert.ok(!r.locked && !r.guiding)
  }
  assert.deepEqual(a.race.cars.map(c=>c.x),b.race.cars.map(c=>-c.x))
})

test('AI plan passes using road width and brake before a turn with no player rubber band',()=>{
  const results=[]
  for(const cup of ['club','pro']){
    const runs=makeGame(straight(8),cup),race=runs.race
    let changers=0,closest=100
    for(let i=0;i<1050;i++){
      runs.update(.05,{...driver})
      for(const c of race.cars){
        assert.ok(Math.abs(c.lane)<=4-1.16)
        if(c.pass)changers++
        for(const q of race.cars)if(c!==q && !c.finish && !q.finish){
          closest=Math.min(closest,Math.hypot((q.s-c.s)/4.62,(q.lane-c.lane)/2))
        }
      }
    }
    assert.ok(changers>0)
    assert.ok(closest>1)
    assert.deepEqual(race.sequence.map(e=>e.id),[2,1,0,'player'])
    for(const c of race.cars){
      assert.equal(c.splits.length,runs.active.checks.length)
      assert.equal(c.splits.at(-1),c.finish)
      assert.ok(c.splits.every((n,i)=>i===0||n>c.splits[i-1]))
    }
    results.push(race.cars[2].finish)
  }
  assert.ok(results[0]>results[1]+8)
  const bend=straight(6,175)
  bend.path.push({...bend.path[1],s:385,x:210})
  bend.length=385
  const game=makeGame(bend,'pro')
  let brake=false,turn=100
  for(let i=0;i<550;i++){
    game.update(.05,{...driver})
    const c=game.race.cars[0]
    if(c.s<171&&c.braking)brake=true
    if(Math.abs(c.s-175)<3.1)turn=Math.min(turn,c.speed)
  }
  assert.ok(brake && turn<8)
})

test('cup results require gates, gain points only once, preserve regular trial and ghost storage',t=>{
  const prev=globalThis.localStorage
  globalThis.localStorage=memory()
  t.after(()=>{if(prev)globalThis.localStorage=prev;else delete globalThis.localStorage})
  const route=straight(9,550)
  const runs=makeGame(route)
  runs.update(.05,{...driver,z:-549,speed:20})
  assert.equal(runs.active.result,undefined)
  assert.equal(runs.cup.total,0)
  assert.ok(runs.retry())
  for(let i=0;i<60;i++)runs.update(.05,{...driver})
  for(let i=0;i<423;i++)runs.update(.05,{...driver,z:-1.4*i,speed:28})
  assert.equal(runs.race.place,1)
  assert.equal(runs.active.result.grade,'Gold')
  assert.equal(runs.cup.total,10)
  assert.equal(runs.race.award.gain,10)
  assert.equal(runs.active.splits.length,gates(route).length)
  assert.equal(runs.active.result.record,undefined)
  assert.equal(localStorage.getItem('roadframe.runs.v1'),null)
  assert.equal(localStorage.getItem('roadframe.ghosts.v1'),null)
  assert.equal(runs.guiding,undefined)
  assert.equal(runs.preview(trip(route)).best,undefined)
  assert.ok(runs.retry())
  for(let i=0;i<60;i++)runs.update(.05,{...driver})
  for(let i=0;i<423;i++)runs.update(.05,{...driver,z:-1.4*i,speed:28})
  assert.equal(runs.race.award.gain,0)
  assert.equal(runs.cup.total,10)
  runs.reset()
  assert.equal(runs.race,undefined)
  assert.equal(runs.active,undefined)
})

test('a stopped or recovering driver cannot freeze rivals, claim a wake or move past an uncollected gate',()=>{
  const route=straight(8)
  const r=makeGame(route)
  const aim=r.race.cars[2]
  r.update(.05,{...driver,x:aim.x,speed:10})
  assert.ok(r.race.drafting)
  for(let n=0;n<60;n++)r.update(.05,{...driver,z:-460,recovering:true})
  assert.ok(!r.race.drafting && r.race.clock>3)
  assert.ok(r.race.cars.every(c=>c.speed>8))
  assert.equal(r.active.stage,0)
  assert.equal(r.race.sequence.at(-1).s,0)
  r.update(.05,{...driver,z:-552})
  assert.ok(r.race.sequence.find(e=>e.id==='player').s<r.active.checks[0].s)
})

test('graded deck poses and heading survive rebase to sub-millimetre precision',()=>{
  const route=straight(10,842)
  route.path[1].y=42.47
  assert.equal(gridHeading(route),0)
  const r=makeGame(route)
  const before=r.race.cars.map(c=>({...c}))
  r.shift(-2021.6,1795.139)
  r.race.cars.forEach((c,i)=>{
    assert.ok(Math.abs(c.pitch-Math.atan(.05))<1e-6)
    assert.ok(Math.abs(c.x-before[i].x+2021.6)<1e-7)
    assert.ok(Math.abs(c.z-before[i].z-1795.139)<1e-7)
    assert.ok(Math.abs(c.y-before[i].y)<1e-7)
  })
  assert.ok(Math.abs(r.active.checks[0].z-gates(route)[0].z)<1e-7)
})

test('the packed competition shells retain moving wheels, surface boundaries and sub-millimetre indexing',()=>{
  const packet=Uint8Array.from(gunzipSync(readFileSync('src/data/grid.bin')))
  const cars=unpackGrid(packet.buffer)
  assert.equal(cars.length,3)
  for(const car of cars){
    assert.ok(car.userData.full/3>14000 && car.userData.full/3<33000)
    assert.equal(car.userData.full,car.drawRange.count)
    assert.ok(car.index.count-car.drawRange.count<17000)
    assert.deepEqual([...new Set(car.attributes.surfaceId.array)].sort(),[0,1,2,3,4,5,6])
    const v=car.attributes.position.array
    assert.ok(v.every(p=>Number.isFinite(p)&&Math.abs(p)<2.8))
    assert.ok(car.index.array.every(i=>i<car.attributes.position.count))
    for(let i=0;i<car.index.count;i+=3){
      const ids=car.attributes.surfaceId.array
      const a=ids[car.index.array[i]]
      assert.equal(ids[car.index.array[i+1]],a)
      assert.equal(ids[car.index.array[i+2]],a)
    }
    car.dispose()
  }
  assert.throws(()=>unpackGrid(packet.subarray(0,54).slice().buffer))
  assert.throws(()=>unpackGrid(new ArrayBuffer(18)))
})

test('Doppler and stereo image are invariant across an origin shift',()=>{
  const p={...driver,speed:14}
  const other={x:3,z:10,heading:0,speed:23}
  const a=relativeSound(other,p)
  assert.ok(a.pan>0&&a.fade>0&&a.pitch>1)
  assert.ok(relativeSound({...other,z:-10},p).pitch<1)
  const b=relativeSound({...other,x:-2012,z:2336},{...p,x:-2015,z:2326})
  assert.deepEqual(a,b)
  assert.equal(relativeSound({...other,x:100},p).fade,0)
})

test('a sanctioned event keeps the pedestrian platoons off the road and releases them on exit',async()=>{
  const {Crossings}=await load('map/crossings')
  const {plazaTile,rhythm}=await load('map/square')
  const {planCrowd,stepPedestrian}=await load('map/footsteps')
  const {LocalFrame}=await load('core/geo')
  const cross=new Crossings(new LocalFrame(139.7004,35.6595))
  const cells=[{root:{},data:{id:plazaTile,source:'archive'}}]
  const people=planCrowd()
  for(let i=0;i<1875;i++){
    cross.advance(.05,cells,true)
    assert.ok(cross.square.time<rhythm.start)
    assert.equal(stepPedestrian(people[i%people.length],cross.square.time,{}).gait,0)
  }
  for(let i=0;i<1500;i++){
    cross.advance(.05,cells)
    if(stepPedestrian(people[4],cross.square.time,{}).gait>0)return
  }
  assert.fail('Crossing still closed')
})

test('Pro cars use the grid power class, reach its high gears and independently brake for a tight bend',async t=>{
  const {topSpeed}=await load('vehicle/garage')
  function run(model,curve=false,width=14,dt=.05,later=model) {
    const road=straight(width,2200)
    if(curve){
      road.path.push({...road.path[1],s:2450,x:250})
      road.length+=250
    }
    const start={...driver,model}
    const game=makeGame(road,'pro',start)
    const car=game.race.cars[2]
    let peak=0,braked=false,turn=100
    for(let i=0;i<Math.ceil(62/dt)&&!car.finish;i++){
      game.update(dt,{...start,model:later})
      peak=Math.max(peak,car.speed)
      if(car.s>1700&&car.s<2120&&car.braking)braked=true
      if(Math.abs(car.s-2200)<2.1)turn=Math.min(turn,car.speed)
    }
    assert.ok(car.finish)
    return {peak:peak*3.6,turn,braked,finish:car.finish}
  }
  const f6=run('f6')
  for(const model of ['s72','gt','apex','f6']){
    const race=model==='f6'?f6:run(model)
    assert.ok(Math.abs(race.peak-topSpeed(model)*.978)<.05)
    t.diagnostic(`${model} Pro · ${race.peak.toFixed(1)} km/h, ${race.finish.toFixed(2)} s`)
    assert.ok(Math.abs(run(model,false,14,1/60).finish-race.finish)<.08)
  }
  assert.deepEqual(run('f6',false,14,.05,'s72'),f6)
  assert.ok(run('f6',false,6).peak<f6.peak*.62)
  const corner=run('f6',true)
  assert.ok(corner.peak>320&&corner.turn<9&&corner.braked)
})
