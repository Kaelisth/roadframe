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
const {bayLap}=await load('game/bayCircuits')
const {circuitTile}=await load('workers/circuit')
const {qualifying,stint,lapReadout}=await load('game/laps')
const {buildLive}=await load('workers/decode')
const {TestCar,CAR_HALF_WIDTH}=await load('vehicle/testCar')
const {RoadConstraint}=await load('vehicle/roadConstraint')
const {stageAt,extendStage}=await load('game/roadTrips')
const {plan}=await load('game/itinerary')
const {surveyRoute,roadReading}=await load('game/roadbook')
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
  if(id==='fuji'||id==='furka'||id==='bixby'||id==='iroha'||id==='monument')installRelief(decodeRelief(id,read('relief/'+id)))
  let terrain=site.circuit==='monaco'?Grade.circuit(frame):Grade.at(frame,id==='tokyo')
  const tiles=unpackDistrict(read('atlas/'+id))
  let emit,key=''
  const active=new Map()
  const index=new RoadIndex({onCenterlines(fn){emit=fn;return ()=>{}}},frame)
  function stepWindow(u,v){
    const a=frame.tileAt(u,v),tag=a.x+'/'+a.y
    if(key===tag)return
    key=tag
    const r=id==='monument'?4:1
    for(const [k,tile] of active)if(Math.abs(tile.x-a.x)>r||Math.abs(tile.y-a.y)>r){
      emit({type:'unload',tile});active.delete(k)
    }
    for(let x=a.x-r;x<=a.x+r;x++)for(let y=a.y-r;y<=a.y+r;y++) {
      if(active.has(x+'/'+y))continue
      const tile={x,y,z:15},sourceId={x:x>>1,y:y>>1,z:14}
      const data=tiles.get((sourceId.y<<14)+sourceId.x)
      if(!site.circuit)assert.ok(data)
      const job={source:'archive',id:tile,sourceId,size:frame.tileGroundSize(tile),planOnly:true,valley:id==='tokyo'}
      const {centerlines}=site.circuit?circuitTile({...job,circuit:site.circuit}):buildLive({...job,bytes:data.slice().buffer})
      emit({type:'load',tile,source:'archive',lines:centerlines})
      active.set(x+'/'+y,tile)
    }
    assert.equal(active.size,(2*r+1)**2)
  }
  stepWindow(0,0)
  const constraint=new RoadConstraint(index,CAR_HALF_WIDTH)
  constraint.reset(site.laneOffset,id==='tokyo'?code:id)
  const car=carFixture(t)
  car.configure(model,site.driveSide)
  car.reset(site.heading)
  for(let i=0;i<21;i++)car.update(.05,constraint,terrain)
  const state=()=>({x:car.position.x,z:car.position.z,heading:car.heading,layer:constraint.road?.line.layer,
    speed:car.speed,sliding:constraint.sliding,source:'archive',key:constraint.road?.key,model,steering:car.steering,
    deck:constraint.road?.crossing?.bay?car.position.y:car.roadHeight,absolute:!!constraint.road?.crossing?.bay,
    recovering:constraint.recovering,driveSide:site.driveSide})
  const origin=state(),stage=stageAt(frame,origin)
  const roads=index.query(origin.x,origin.z,id==='monument'||stage?.continuation==='bay'?5300:1800)
  extendStage(stage,frame,index,roads)
  const trip=site.circuit&&site.circuit!=='monaco'?bayLap(site.circuit,frame,index,origin):site.circuit?qualifying(roads):plan({roads,origin,places:[],stage}).board.sprint
  const route=trip.legs[0].route
  assert.ok(route.controls)
  const runs=new CityRuns(frame,index,{circuit:site.circuit,activeTiles(){return []}})
  runs.update(.05,origin)
  t.after(()=>{runs.reset();index.dispose()})
  function advance(dt) {
    car.update(dt,constraint,terrain)
    const p=car.position,d=frame.rebaseIfNeeded(p.x,p.z)
    if(d){
      p.x+=d.x;p.z+=d.z
      runs.shift(d.x,d.z)
      constraint.shift(d.x,d.z)
      terrain=Grade.at(frame,id==='tokyo')
    }
    stepWindow(p.x,p.z)
    return d
  }
  return {car,terrain,constraint,origin,state,route,runs,trip,advance}
}

for(const [code,model,length,gates] of [
  ['shuto','gt',1251,9],['meiji','gt',1433,10],
  ['monument','s72',4831,7],['iroha','apex',4433,29],['bixby','spyder',1528,4],['rocky-creek','gt',1610,5],
  ['tenjo','r4',4624,12],['brooklyn','gt',706,4],['manhattan-bridge','r4',1343,6],['gate','apex',1190,4],['fuji','spyder',962,4],
]) test(`${code} · drive the real road graph on analog inputs, cross every control and brake to rest`,t=>{
  const {car,advance,terrain,constraint,origin,state,route,runs,trip}=course(code,model,t)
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
    if(code==='tenjo'||code==='shuto'||code==='meiji')advance(dt)
    else car.update(dt,constraint,terrain)
    const driver=state()
    runs.update(dt,driver)
    trace.take(session.elapsed,driver,origin)
    const along=locate(route,driver,session.guide.cursor)
    worst=Math.max(worst,along.offset)
    assert.ok(!driver.sliding && !driver.recovering,`${session.guide.cursor} ${JSON.stringify(driver)}`)
    if(code==='shuto')assert.equal(constraint.road.crossing?.shuto,'main',String(session.guide.cursor))
    else assert.ok(Math.abs(car.deck)<1)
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

for(const [code,model,metres,gates] of [
  ['furka','s72',2919,9],['belvedere','r4',2878,8],['belvedere','gt',2878,8],['gletsch','apex',10450,19],
])test(`${code} · ${model} follows surveyed grades through a real moving 3×3, bridge ends and the hotel hairpin`,t=>{
  const {car,advance,origin,state,runs,trip,route,terrain}=course(code,model,t)
  const relief=surveyRoute(route,terrain)
  const start=roadReading(relief,0),end=roadReading(relief,route.length)
  const hairpins=relief.notes.filter(n=>n.rating===0)
  assert.ok(hairpins.length>0)
  assert.ok(Math.abs(relief.climb-relief.descent-(end.height-start.height))<1.05)
  assert.ok(Math.abs(end.height-2428)<4)
  t.diagnostic(`${start.height} m to ${end.height} m, ${Math.round(relief.climb)} ascent, ${relief.notes.length} calls, ${hairpins.length} hairpins`)
  assert.ok(Math.abs(route.length-metres)<3,route.length+' m')
  assert.ok(runs.start(trip,true))
  const run=runs.active,ref={x:origin.x,z:origin.z}
  const trace=new Recorder(origin,true)
  const floor=car.position.y
  let shifts=0,worst=0,maxRise=0,transitions=0,layer=origin.layer
  for(let i=0;i<24000&&!run.stopped;i++){
    const dt=.05
    const input=runs.cruiseInput(dt,false)
    assert.ok(input,`control lost at ${run.guide.cursor} m`)
    car.setAnalog(input)
    const y=car.position.y
    const d=advance(dt)
    if(d){shifts++;ref.x+=d.x;ref.z+=d.z}
    maxRise=Math.max(maxRise,Math.abs(car.position.y-y))
    const p=state()
    if(p.layer!==layer){layer=p.layer;transitions++}
    runs.update(dt,p)
    assert.ok(!p.sliding&&!p.recovering,`wall at ${run.guide.cursor}, ${p.key}`)
    trace.take(run.elapsed,p,ref)
    worst=Math.max(worst,locate(route,p,run.guide.cursor).offset)
  }
  const finish=car.position.y
  t.diagnostic(JSON.stringify({length:route.length,shifts,transitions,elapsed:run.elapsed,worst,maxRise,climb:finish-floor}))
  assert.equal(run.result?.grade,'Finish')
  assert.ok(shifts>=(code==='gletsch'?2:1))
  assert.ok(worst<2.15 && maxRise<.31)
  assert.ok(finish-floor>(code==='gletsch'?665:150))
  assert.deepEqual(roadReading(relief,route.length),end)
  assert.equal(run.splits.length,gates)
  const shelf=new TapeShelf()
  shelf.replace(code,trace.finish(code,run.splits))
  const replay=shelf.rival(code,run.elapsed)
  const last=replay.sample(run.elapsed,ref)
  assert.ok(Math.hypot(last.x-car.position.x,last.z-car.position.z)<.03)
})

test('R4 tripmaster shares road-book chainage, reads the hill and never mistakes off-course guidance for a pace note',async t=>{
  const {tripReading}=await load('visuals/cabin/tripmaster')
  const {routeBook}=await load('game/roadbook')
  const {route,terrain,origin,runs,trip}=course('furka','r4',t)
  assert.ok(runs.start(trip,true))
  const chart=routeBook(route,terrain)
  assert.equal(routeBook(route,terrain),chart)
  const hairpin=chart.notes.find(n=>!n.rating), cursor=hairpin.entry-1
  const guide={...runs.guiding,route,cursor,direction:'straight',distance:682}
  const display=tripReading({...origin,grade:terrain,guide})
  assert.deepEqual(display.slice(0,3),[hairpin.side==='left'?'LHP':'RHP','1 m','ALT'])
  assert.ok(Math.abs(parseFloat(display[3])-chart.levels[0])<3)
  assert.deepEqual(tripReading({...origin,guide:{...guide,lost:true}}).slice(0,2),['OFF','682 m'])
  assert.deepEqual(tripReading({heading:-Math.PI/2,x:0,z:0}),['W','270°','UNIT','R4.19'])
})

for(const [code,way,metres,gates,layers] of [
  ['bay-bridge','west',3055,9,[2]],
  ['eastbound','east',6898,17,[1,0,-2,0,2]],
  ['skyway','west',7012,17,[2,3,-1,2]],
])test(`${code} · maintain the surveyed deck through layer changes, shifts and full tape playback`,t=>{
  const {car,advance,constraint,origin,state,route,runs,trip}=course(code,'gt',t)
  assert.ok(Math.abs(route.length-metres)<7,route.length+' m')
  assert.equal(route.controls.length,gates-1)
  assert.ok(runs.start(trip,true))
  const session=runs.active,trace=new Recorder(origin,true)
  const anchor={...origin},samples=[],actual=[]
  let shifts=0,worst=0,limit=0,height=0,last=car.position.y
  for(let i=0;i<7000&&!session.stopped;i++){
    const dt=.05,input=runs.cruiseInput(dt,false)
    assert.ok(input,`Assist lost at ${session.guide.cursor} m`)
    car.setAnalog(input)
    const delta=advance(dt)
    if(delta){anchor.x+=delta.x;anchor.z+=delta.z;shifts++}
    const driver=state()
    runs.update(dt,driver)
    const at=session.guide.cursor
    assert.equal(constraint.road?.crossing?.bay,way,at+' m')
    assert.ok(driver.absolute&&!driver.recovering&&!driver.sliding,at+' m')
    if(driver.layer!==actual.at(-1))actual.push(driver.layer)
    const step=Math.abs(driver.deck-last)
    assert.ok(step<.05,`${step} m step at ${at}`)
    last=driver.deck
    height=Math.max(height,last)
    limit=Math.max(limit,driver.speed)
    worst=Math.max(worst,locate(route,driver,at).offset)
    if(i%17===0)samples.push([session.elapsed,last])
    trace.take(session.elapsed,driver,anchor)
  }
  assert.deepEqual(actual,layers)
  assert.equal(shifts,gates===9?1:3)
  assert.equal(session.result?.grade,'Finish')
  assert.equal(session.splits.length,gates)
  assert.ok(worst<.24 && limit*3.6>87,`${worst} m, ${limit*3.6} km/h`)
  assert.ok(Math.abs(height-(way==='west'?79.4:71.36))<.12)
  const shelf=new TapeShelf()
  shelf.replace(code,trace.finish(code,session.splits))
  const playback=shelf.rival(code,session.elapsed)
  for(const [time,y] of samples){
    const pose=playback.sample(time,anchor)
    assert.ok(pose.absolute&&Math.abs(pose.y-y)<.006,`${pose.y} vs ${y} at ${time} s`)
  }
})

for(const [model,laps] of [['gt',1],['r4',3],['s72',1]])test('harbour circuit · '+model+' follows '+laps+' laps without a cut or skipped gate',t=>{
  const {car,advance,terrain,origin,state,runs,trip}=course('monaco',model,t)
  const tour=stint(trip,laps)
  assert.ok(Math.abs(tour.length-3308.5*laps)<2)
  assert.ok(runs.start(tour,true))
  const s=runs.active
  let last=0,max=0,sheltered=0,turns=0
  for(let i=0;i<10000*laps&&!s.stopped;i++){
    const dt=.05,input=runs.cruiseInput(dt,false)
    assert.ok(input,'Cruise at '+s.guide.cursor)
    car.setAnalog(input)
    advance(dt)
    const q=state()
    runs.update(dt,q)
    assert.ok(!q.sliding&&!q.recovering,s.guide.cursor+' · '+JSON.stringify(q))
    if(terrain.lap.exposure(q).shelter>.97)sheltered++
    if(s.guide.cursor<last-2||s.guide.cursor>last+2)turns++
    last=s.guide.cursor
    max=Math.max(max,locate(s.leg.route,q,s.guide.cursor).offset)
  }
  const lapsheet=lapReadout(s)
  t.diagnostic(JSON.stringify({max,turns,sheltered,lapsheet,seconds:s.elapsed,heading:origin.heading}))
  assert.equal(s.result?.grade,'Finish')
  assert.ok(max<1.4)
  assert.ok(sheltered>=230*laps)
  assert.equal(turns,0)
  assert.equal(lapsheet.times.length,laps)
  assert.equal(s.splits.length,16*laps)
})

for(const [code,model,distance,gates] of [['rainbow','f6',18199,31],['shibaura','apex',7755,20]]){
  test(`Tokyo Bay · ${code} runs an entire double crossing on the active deck`,async t=>{
    const {car,advance,constraint,state,route,runs,trip}=course(code,model,t)
    const offer=await runs.offers()
    assert.equal(offer?.sprint?.length,trip.length)
    assert.ok(Math.abs(route.length-distance)<3)
    assert.equal(route.lap.gates,gates)
    assert.ok(runs.start(trip,true))
    const session=runs.active
    let offset=0,height=0,shifts=0,rise=0,courseHeight=0
    for(let i=0;i<24500&&!session.stopped;i++){
      const input=runs.cruiseInput(.05,false)
      assert.ok(input,`Assist lost at ${session.guide.cursor}`)
      car.setAnalog(input)
      const last=car.position.y
      if(advance(.05))shifts++
      const driver=state()
      runs.update(.05,driver)
      const match=locate(route,driver,session.guide.cursor)
      offset=Math.max(offset,match.offset)
      height=Math.max(height,car.position.y)
      rise=Math.max(rise,Math.abs(car.position.y-last))
      const hit=constraint.road
      assert.ok(hit?.line.id.startsWith(code+'/'))
      courseHeight=Math.max(courseHeight,Math.abs(driver.deck))
      assert.ok(!driver.recovering&&!driver.sliding,`${session.guide.cursor} ${JSON.stringify(driver)}`)
    }
    t.diagnostic(JSON.stringify({offset,height,shifts,rise,courseHeight,seconds:session.elapsed,s:session.guide.cursor}))
    assert.equal(session.result?.grade,'Finish')
    assert.equal(session.splits.length,gates)
    assert.ok(height>(code==='rainbow'?57:48)&&rise<.125&&offset<1.4)
    if(code==='rainbow')assert.ok(shifts>=3)
    assert.ok(Math.abs(car.speed)<.18)
  })
}
