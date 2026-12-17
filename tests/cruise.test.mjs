import { after,test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {departureByName}=await load('core/cities')
const {LocalFrame}=await load('core/geo')
const {Grade,installRelief}=await load('map/grade')
const {decodeRelief}=await load('map/terrainDecode')
const {unpackDistrict}=await load('map/archive')
const {RoadIndex}=await load('map/roadIndex')
const {buildLive}=await load('workers/decode')
const {TestCar,CAR_HALF_WIDTH}=await load('vehicle/testCar')
const {RoadConstraint}=await load('vehicle/roadConstraint')
const {stageAt,extendStage}=await load('game/roadTrips')
const {plan}=await load('game/itinerary')
const {locate}=await load('game/session')
const {aligned,Cruise}=await load('game/cruise')
const {CityRuns}=await load('game/runs')
const {Recorder,TapeShelf}=await load('game/shadowRun')

function carFixture(t) {
  const old=[globalThis.document,globalThis.window]
  globalThis.window=new EventTarget()
  globalThis.document=Object.assign(new EventTarget(),{createElement:()=>({getContext:()=>({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},
  })})})
  const car=new TestCar()
  t.after(()=>{
    car.dispose()
    for(const [i,name] of ['document','window'].entries()) {
      if(old[i])globalThis[name]=old[i]
      else delete globalThis[name]
    }
  })
  return car
}
function read(file) {
  return Uint8Array.from(gunzipSync(readFileSync('src/data/'+file+'.bin'))).buffer
}
function course(code,model,t){
  const site=departureByName(code),id=site.id
  const frame=new LocalFrame(site.lon,site.lat)
  if(id==='bixby'||id==='iroha'||id==='monument')installRelief(decodeRelief(id,read('relief/'+id)))
  const terrain=Grade.at(frame)
  const tiles=unpackDistrict(read('atlas/'+id))
  const index=new RoadIndex({onCenterlines(fn){
    const a=frame.tileAt(0,0)
    const r=id==='monument'?4:1
    for(let x=a.x-r;x<=a.x+r;x++)for(let y=a.y-r;y<=a.y+r;y++) {
      const tile={x,y,z:15},sourceId={x:x>>1,y:y>>1,z:14}
      const data=tiles.get((sourceId.y<<14)+sourceId.x)
      assert.ok(data)
      const {centerlines}=buildLive({source:'archive',id:tile,sourceId,
        size:frame.tileGroundSize(tile),bytes:data.slice().buffer,planOnly:true})
      fn({type:'load',tile,source:'archive',lines:centerlines})
    }
    return ()=>{}
  }},frame)
  const constraint=new RoadConstraint(index,CAR_HALF_WIDTH)
  constraint.reset(site.laneOffset,id)
  const car=carFixture(t)
  car.configure(model,site.driveSide)
  car.reset(site.heading)
  for(let i=0;i<21;i++)car.update(.05,constraint,terrain)
  const state=()=>({x:car.position.x,z:car.position.z,heading:car.heading,layer:constraint.road?.line.layer,
    speed:car.speed,sliding:constraint.sliding,source:'archive',key:constraint.road?.key,model,steering:car.steering,
    deck:car.deck,recovering:constraint.recovering,driveSide:site.driveSide})
  const origin=state(),stage=stageAt(frame,origin)
  const roads=index.query(origin.x,origin.z,id==='monument'?5300:1800)
  const trip=plan({roads,origin,places:[],stage}).board.sprint
  const route=trip.legs[0].route
  assert.ok(route.controls)
  const runs=new CityRuns(frame,index,{activeTiles(){return []}})
  runs.update(.05,origin)
  t.after(()=>{runs.reset();index.dispose()})
  return {car,terrain,constraint,origin,state,route,runs,trip}
}

for(const [code,model,length,gates] of [
  ['monument','s72',4831,7],['iroha','apex',4433,29],['bixby','spyder',1528,4],['rocky-creek','gt',1610,5],
  ['brooklyn','gt',706,4],['gate','apex',1190,4],['fuji','spyder',962,4],
]) test(`${code} · drive the real road graph on analog inputs, cross every control and brake to rest`,t=>{
  const {car,terrain,constraint,origin,state,route,runs,trip}=course(code,model,t)
  assert.ok(Math.abs(route.length-length)<6,route.length+' m')
  assert.equal(route.controls.length,gates-1)
  assert.ok(aligned(route,origin))
  assert.ok(runs.start(trip,true))
  assert.ok(!runs.rival)
  const session=runs.active
  const trace=new Recorder(origin,true)
  let worst=0
  for(let i=0;i<13700 && !session.stopped;i++){
    const dt=.05
    const input=runs.cruiseInput(dt,false)
    assert.ok(input,`cruise dropped at ${session.guide.cursor}`)
    car.setAnalog(input)
    car.update(dt,constraint,terrain)
    const driver=state()
    runs.update(dt,driver)
    trace.take(session.elapsed,driver,origin)
    const along=locate(route,driver,session.guide.cursor)
    worst=Math.max(worst,along.offset)
    assert.ok(!driver.sliding && !driver.recovering)
    assert.ok(Math.abs(driver.deck)<1)
    assert.equal(session,runs.active)
  }
  assert.ok(worst<(code==='iroha'?1:2.4),worst+' m')
  assert.equal(session.result?.grade,'Finish')
  assert.equal(session.splits.length,gates)
  assert.equal(session.result?.improved,undefined)
  assert.ok(!runs.touring && !runs.retriable && !runs.rival)
  assert.ok(Math.abs(car.speed)<.18)
  if(code==='iroha'){
    // Exercise longer than the four-minute urban tape limit. Touring
    // never records a best. This separate fixture checks racing replay.
    assert.ok(session.elapsed>240)
    const shelf=new TapeShelf()
    shelf.replace(code,trace.finish(code,session.splits))
    const replay=shelf.rival(code,session.elapsed)
    assert.equal(replay.splits.length,29)
    const last=replay.sample(session.elapsed,origin)
    assert.ok(Math.hypot(last.x-car.position.x,last.z-car.position.z)<.03)
  }
})

test('cruise ignores misaligned starts, ends on manual takeover, position loss and stalls, and never awards a medal',t=>{
  const {runs,origin,route,trip}=course('bixby','gt',t)
  for(const change of [{speed:8},{heading:origin.heading+2},{recovering:true}]) {
    runs.update(.05,{...origin,...change})
    assert.ok(!runs.start(trip,true))
  }
  runs.update(.05,origin)
  assert.ok(!runs.start({...trip,mode:'delivery'},true))
  assert.ok(runs.start(trip,true))
  assert.ok(runs.cruiseInput(.05,false).pedal>0)
  assert.equal(runs.cruiseInput(.05,true),undefined)
  assert.ok(!runs.active && !runs.touring)
  const cruise=new Cruise(route,-1)
  assert.ok(!cruise.drive({...origin,x:origin.x+134},.05))
  for(let i=0;i<62;i++)cruise.drive(origin,.05)
  assert.equal(cruise.drive(origin,.05),undefined)
})

test('US 163 · the road book reaches the same seven controls with only the departure tiles resident',()=>{
  const city=departureByName('monument'),frame=new LocalFrame(city.lon,city.lat)
  const atlas=unpackDistrict(read('atlas/monument'))
  const index=new RoadIndex({onCenterlines(send){
    const a=frame.tileAt(0,0)
    for(let x=a.x-1;x<=a.x+1;x++)for(let y=a.y-1;y<=a.y+1;y++) {
      const tile={x,y,z:15},sourceId={x:x>>1,y:y>>1,z:14}
      const bytes=atlas.get((sourceId.y<<14)+sourceId.x).slice().buffer
      const {centerlines:lines}=buildLive({source:'archive',id:tile,sourceId,size:frame.tileGroundSize(tile),bytes,planOnly:true})
      send({type:'load',tile,source:'archive',lines})
    }
    return ()=>{}
  }},frame)
  const origin={x:0,z:0,heading:city.heading}
  const stage=stageAt(frame,origin),rev=index.revision
  const roads=index.query(0,0,5300)
  const size=roads.length
  extendStage(stage,frame,index,roads)
  assert.equal(index.revision,rev)
  assert.ok(roads.length>size)
  for(const hit of roads.slice(size)) {
    assert.equal(hit.source,'archive')
    assert.ok(!index.hasTile(hit.tile))
    assert.equal(hit.line.roadClass,'primary')
  }
  const {board}=plan({roads,origin,places:[],stage})
  assert.ok(Math.abs(board.sprint.length-4831)<.5)
  assert.equal(board.sprint.legs[0].route.controls.length,6)
  index.dispose()
})
