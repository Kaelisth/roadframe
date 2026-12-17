import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'
import { Scene } from 'three'

const server = await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load = name=>server.ssrLoadModule('/src/'+name+'.ts')
const {RoadGraph,gap} = await load('game/roadGraph')
const {plan,arrival,pointAt,gates} = await load('game/itinerary')
const {Session,Records,recordId,locate} = await load('game/session')
const {Guidance}=await load('visuals/guidance')
const {CityRuns}=await load('game/runs')
const {LocalFrame}=await load('core/geo')
const {clockFace}=await load('ui/runPanel')

let id=0
function street(ax,az,bx,bz,line={},fields={}) {
  const length=Math.hypot(bx-ax,bz-az)
  return {tile:{z:15,x:1,y:1},ax,az,bx,bz,tx:(bx-ax)/length,tz:(bz-az)/length,length,
    startVertex:true,endVertex:true,startNode:true,endNode:true,key:'15/1/1/'+(id++),width:7,
    source:'mock',line:{name:'One',roadClass:'primary',oneWay:0,access:'unspecified',layer:0,id:'',...line},...fields}
}
const origin={x:0,z:0,heading:Math.PI/2,layer:0,source:'mock'}
const road=street(-100,0,890,0)
const straight=new RoadGraph([road],origin,origin.heading).to({x:705,z:0})
const trial={mode:'sprint',legs:[{route:straight,name:'Straight'}],length:705}
const sample=(x,speed=14,extra={})=>({...origin,x,speed,sliding:false,recovering:false,...extra})

test('navigation splits long same-layer X, T and seam joins but rejects adjacent and forbidden streets',()=>{
  const roads=[street(-50,0,30,0),street(30.18,.05,200,0),street(54,-90,54,70),street(54.14,-48,92,-48),
    street(60,0,60,100,{access:'private'}),street(55,0,55,100,{access:'no'}),street(110,2,110,250)]
  const graph=new RoadGraph(roads,origin,origin.heading)
  const route=graph.to({x:76,z:-49},5)
  assert.ok(route.length>121 && route.length<126)
  assert.ok(Math.abs(arrival(route).x-76)<.1)
  assert.equal(arrival(route).z,-48)
  for (const x of [60,55,110]) assert.equal(graph.to({x,z:85},.3),undefined)
  assert.equal(graph.to({x:52,z:0},2).path.at(-1).kind,'primary')
})

test('directions respect reverse-only flow and true overpass ramp endpoints',()=>{
  const one=street(-90,0,80,0,{oneWay:-1})
  const bridge=street(-44,-90,-44,18,{layer:1})
  const clipped=street(-44,0,-44,-90,{layer:1},{startNode:false,startVertex:false})
  for (const elevated of [bridge,clipped]) {
    const directed=new RoadGraph([one,elevated],origin,origin.heading)
    assert.ok(directed.to({x:-53,z:0},1))
    assert.equal(directed.to({x:25,z:0},1),undefined)
    assert.equal(directed.to({x:-44,z:-63},1),undefined)
  }
  const end=street(-44,0,50,0,{oneWay:-1})
  const ramp=street(-44,0,-44,-90,{layer:1})
  const connected=new RoadGraph([end,ramp],origin,origin.heading)
  const via=connected.to({x:-44,z:-61},1)
  assert.equal(via.length,105)
  assert.equal(arrival(via).layer,1)
  assert.ok(arrival(via).y>via.path[0].y)
})

test('offers use real reachable POIs, exclude anonymous ones, and also run on a grid without POIs',()=>{
  const roads=[road]
  for (let x=50;x<=800;x+=75) roads.push(street(x,-85,x,100))
  const stops=[{x:161,z:7,kind:'cafe',name:'Cafe'},{x:630,z:7,kind:'culture',name:'Hall'},{x:218,z:0,kind:'metro',name:''}]
  const {board}=plan({origin,roads,places:stops,pin:{x:290,z:4}})
  assert.equal(board.delivery.legs[0].name,'Cafe')
  assert.equal(board.delivery.legs[1].name,'Hall')
  assert.ok(board.sights.every(t=>t.legs[0].name))
  assert.equal(board.pin.legs[0].name,'Waypoint')
  assert.ok(board.sprint.length>430)
  const offline=plan({roads,origin,places:[]}).board
  assert.ok(offline.delivery && offline.sprint && offline.sights.length)
  assert.deepEqual(plan({origin,roads:[],places:stops}).board,{sights:[]})
})

test('timing checks are in order, crossing layer, movement, pausing and position jumps are checked',()=>{
  const run=new Session(trial,'mock',origin.heading)
  const first=run.goal.x
  run.step(.05,sample(0,0))
  run.step(0,sample(first))
  assert.equal(run.elapsed,0)
  run.step(.05,sample(705))
  assert.equal(run.stage,0)
  for(let x=0;x<first+10;x++) run.step(.05,sample(x,20,{layer:1}))
  assert.equal(run.stage,0)
  assert.equal(run.needsRoute,true)
  const course=new Session(trial,'mock',origin.heading)
  for(let x=0;x<=705;x++) course.step(.05,sample(x,20))
  assert.equal(course.splits.length,gates(straight).length)
  assert.equal(course.result.grade,'Gold')
  assert.equal(course.splits.at(-1),course.elapsed)
  assert.equal(clockFace(59.999),'1:00.00')
  const fresh=new Session(trial,'mock',0)
  fresh.step(.05,sample(20,12,{source:'live'}))
  assert.equal(fresh.ended,'newSource')
})

test('a delivery requires two stationary holds and scores the cargo condition after pickup',()=>{
  const first=new RoadGraph([road],origin,origin.heading).to({x:150,z:0})
  const second=new RoadGraph([road],{x:150,z:0},origin.heading).to({x:440,z:0})
  const delivery={mode:'delivery',length:440,legs:[{name:'Cafe',route:first},{name:'Museum',route:second}]}
  function deliver(sliding) {
    const run=new Session(delivery,'mock',origin.heading)
    for(let x=0;x<=150;x++) run.step(.05,sample(x))
    assert.equal(run.stage,0)
    for(let i=0;i<20;i++) run.step(.05,sample(150,0))
    assert.equal(run.stage,1)
    for(let x=151;x<=440;x++) run.step(.05,sample(x,12,{sliding}))
    for(let i=0;i<10;i++) run.step(.05,sample(440,0))
    assert.equal(run.result,undefined)
    for(let i=0;i<11;i++) run.step(.05,sample(440,0))
    return run
  }
  const careful=deliver(false), rough=deliver(true)
  assert.ok(careful.condition>=98 && rough.condition<10)
  assert.ok(careful.result.value>rough.result.value)
  assert.equal(careful.result.grade,'Gold')
})

test('guide and per-course records survive origin shifts and work without localStorage',()=>{
  const f=new LocalFrame()
  const run=new Session(structuredClone(trial),'mock',origin.heading)
  const get=()=>recordId(run,(x,z)=>f.toGeo(x,z))
  const before=get(), goal=run.goal.x
  const delta=f.rebaseIfNeeded(2112,0)
  run.shift(delta.x,delta.z)
  assert.equal(get(),before)
  assert.equal(run.goal.x,goal+delta.x)
  assert.ok(Math.abs(locate(run.leg.route,{x:450+delta.x,z:delta.z}).s-450)<1e-6)
  const records=new Records()
  run.result={value:14}
  records.save(run,before)
  run.result={value:18}
  records.save(run,before)
  assert.equal(run.result.improved,false)
  assert.equal(records.best(before),14)
})

test('a branch instruction and the route draw use one geometry, retired at a new gate or cancellation',()=>{
  const route=new RoadGraph([street(-30,0,61,0),street(61,0,61,-268)],origin,origin.heading).to({x:61,z:-220})
  const run=new Session({mode:'explore',legs:[{name:'West',route}],length:route.length},'mock',origin.heading)
  run.step(.05,sample(0))
  assert.equal(run.guide.direction,'left')
  assert.ok(gap(pointAt(route,75),{x:61,z:-14})<.001)
  const scene=new Scene(), guide=new Guidance(scene)
  guide.update(.05,run.guide)
  assert.equal(scene.children.length,1)
  const old=scene.children[0]
  let released=0
  for (const part of [old.geometry,old.material]) part.addEventListener('dispose',()=>released++)
  guide.update(.05,run.guide)
  assert.equal(scene.children[0],old)
  guide.update(.05)
  guide.dispose()
  assert.equal(scene.children.length,0)
  assert.equal(released,2)
})

test('blocked workers still provide a playable route and session reset clears a pending trip',async()=>{
  const graph={revision:1,query:()=>[road,street(705,0,705,40)]}
  const runs=new CityRuns(new LocalFrame(),graph,{activeTiles:()=>[]})
  runs.update(.05,sample(0,0))
  const offer=await runs.offers()
  assert.ok(runs.start(offer.sprint))
  assert.ok(runs.guiding)
  runs.update(.05,sample(1))
  assert.equal(runs.active.started,true)
  const waiting=runs.offers()
  runs.reset()
  assert.equal(await waiting,undefined)
  assert.equal(runs.guiding,undefined)
})

test('a local OSM snapshot and the live service share a trial, but an unrelated grid still invalidates it',()=>{
  const run=new Session(trial,'archive',origin.heading)
  for(let x=0;x<=705;x++) run.step(.05,sample(x,20,{source:x<115?'archive':'live'}))
  assert.equal(run.result.grade,'Gold')
  const back=new Session(trial,'live',origin.heading)
  back.step(.05,sample(1,20,{source:'archive'}))
  assert.ok(!back.ended)
  back.step(.05,sample(2,20,{source:'mock'}))
  assert.equal(back.ended,'newSource')
})

test('regularity · variable absolute targets reward precision equally on either side of the slot',()=>{
  const trip={...trial,regularity:true}
  const s=new Session(trip,'mock',origin.heading)
  const c=s.schedule
  assert.ok(c && c.target>trial.length/16 && c.target<trial.length/8)
  assert.equal(c.splits.length,s.checks.length)
  assert.equal(c.splits.at(-1),c.target)
  assert.ok(c.splits.every((v,i)=>v>(c.splits[i-1]??0)))
  assert.equal(c.score(c.splits.map(t=>t+.59)),1000)
  assert.equal(c.score(c.splits.map(t=>t-1.55)),c.score(c.splits.map(t=>t+1.55)))
  assert.ok(c.score(c.splits.map(t=>t+3))<650)
  assert.ok(c.read(80,c.at(80)-1).kmh<c.read(80,c.at(80)+1).kmh)
  assert.equal(c.at(-1),0)
  assert.equal(c.at(trial.length*2),c.target)
  assert.ok(c.read(60,c.at(60)).kmh!==c.read(210,c.at(210)).kmh)
})

test('regularity · full run uses simulation time, separates PBs, disallows cruise, never spawns a ghost and survives retry',()=>{
  const f=new LocalFrame(),idx={revision:2,readyAt:()=>true}
  const run=new CityRuns(f,idx,{activeTiles:()=>[]},()=>true)
  const trip={...trial,regularity:true}
  run.update(.05,sample(0,0))
  assert.equal(run.canCruise(trip),false)
  assert.equal(run.start(trip,true),false)
  assert.ok(run.start(trip))
  assert.equal(run.rival,undefined)
  const active=run.active
  for(let i=0;i<90;i++)run.update(.05,sample(0,0))
  assert.equal(active.elapsed,0)
  const clock=active.schedule
  const dt=.05
  let last=0
  for(let t=dt;t<=clock.target+.2 && !active.stopped;t+=dt){
    let lo=last,hi=trip.length
    for(let j=0;j<20;j++){
      const mid=(lo+hi)*.5
      if(clock.at(mid)<t)lo=mid
      else hi=mid
    }
    const x=Math.min(last+1,hi)
    run.update(0,sample(last))
    run.update(dt,sample(x,(x-last)/dt))
    last=x
  }
  assert.equal(active.result?.grade,'Gold')
  assert.equal(active.result.value,1000)
  assert.ok(active.splits.every((_,i)=>Math.abs(run.split(i))<.11))
  assert.equal(run.preview(trip).best,1000)
  assert.equal(run.preview(trial).best,undefined)
  assert.ok(run.retry())
  assert.ok(run.active.schedule)
  assert.equal(run.active.elapsed,0)
  run.reset()
})
