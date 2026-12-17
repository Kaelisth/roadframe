import { after,test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { Scene } from 'three'
const server=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false}})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {LocalFrame}=await load('core/geo')
const {Session}=await load('game/session')
const {CityRuns}=await load('game/runs')
const {Recorder,TapeShelf,paceCar}=await load('game/shadowRun')
const {GhostCar}=await load('visuals/ghostCar')
const {RoadConstraint}=await load('vehicle/roadConstraint')
const near=(a,b,d=.01)=>assert.ok(Math.abs(a-b)<d,`${a} != ${b}`)
const pose={model:'apex',x:1387.812,z:-764.32,key:'15/5/5/1',heading:Math.PI/2,source:'live',
  layer:0,steering:0,braking:false,speed:0,recovering:false,sliding:false,deck:.36}
function race(corner=false) {
  const p=(s,x,z=0)=>({...pose,x:x+pose.x,z:z+pose.z,s,y:.36,width:8,kind:'minor'})
  const path=corner?[p(0,0),p(87,87),p(163,87,76),p(281,205,76)]:[p(0,0),p(180,180),p(281,281)]
  return {mode:'sprint',legs:[{route:{path,length:281}}],length:281}
}

test('centimetre ghost trace samples a variable frame rate, shortest yaw and a fractional finish after origin shifts',()=>{
  const start={...pose,heading:Math.PI-.08}
  const recorder=new Recorder(start)
  let t=0
  for (let i=0;i<87;i++){
    const anchor=i<44?pose:{x:pose.x-2465,z:pose.z+625}
    t+=[.0109,.023,.049,.021][i%4]
    recorder.take(t,{...pose,...anchor,x:anchor.x-t*17.6,z:anchor.z+t*3.81,
      braking:t>1,steering:t*.32,heading:t<.11?Math.PI-.08:-Math.PI+.075},anchor)
  }
  const store={setItem(k,v){this.content=v},getItem(){return this.content}}
  const tape=recorder.finish('abcd',[.743,t])
  assert.ok(tape.data.length<550 && !JSON.stringify(tape).includes('1387'))
  new TapeShelf(store).replace('abcd',tape)
  const shelf=new TapeShelf(store)
  assert.equal(shelf.rival('abcd',t+1),undefined)
  const replay=shelf.rival('abcd',t)
  assert.equal(replay.model,'apex')
  for(const s of [0,.105,.524,1.14,t]) {
    const p=replay.sample(s,{x:93,z:246})
    near(p.x,93-s*17.6);near(p.z,246+s*3.81)
    near(p.steering,s*.32)
    near(Math.cos(p.heading),-1)
    assert.equal(p.braking,s>1)
    assert.equal(p.y,.36)
  }
  assert.equal(replay.sample(t+.0001,pose),undefined)
  assert.equal(shelf.rival('other',t),undefined)
})

test('blocked storage, invalid data, resets and mid-race vehicle swaps cannot create corrupt or unbounded traces',()=>{
  const blocked={getItem(){throw Error('no')},setItem(){throw Error('no')}}
  const shelf=new TapeShelf(blocked)
  for (const p of [{recovering:true},{x:0},{model:'spyder'}]){
    const recorder=new Recorder(pose)
    recorder.take(.05,{...pose,...p},pose)
    assert.equal(recorder.finish('abc',[.05]),undefined)
  }
  const a=new Recorder(pose)
  a.take(.05,pose,pose)
  for(let i=0;i<28;i++)shelf.replace(String(i),a.finish(String(i),[.05]))
  assert.equal(shelf.rival('0',.05),undefined)
  assert.ok(shelf.rival('27',.05))
  const data=JSON.stringify([{...a.finish('27',[.05]),data:'x'.repeat(300)}])
  assert.equal(new TapeShelf({getItem:()=>data}).rival('27',.05),undefined)
  shelf.replace('27')
  assert.equal(shelf.rival('27',.05),undefined)
  a.take(241,pose,pose)
  assert.equal(a.finish('abc',[241]),undefined)
})

test('new courses have a gold rival that brakes before corners, follows the route and hits the last gate on target',()=>{
  const s=new Session(race(true),'live',pose.heading)
  const ghost=paceCar(s,'gt')
  near(ghost.splits.at(-1),s.target,1e-6)
  assert.ok(ghost.splits[0]>0)
  let braking=0,turned=0,prev=pose
  for(let i=1;i<=350;i++){
    const a=ghost.sample(s.target*i/350)
    assert.ok(Math.hypot(a.x-prev.x,a.z-prev.z)<2.3)
    assert.ok(Math.min(Math.abs(a.z-pose.z),Math.abs(a.x-87-pose.x),Math.abs(a.z-76-pose.z))<.01)
    if(a.braking)braking++
    if(Math.abs(a.steering)>.5)turned++
    prev=a
  }
  assert.ok(braking>42 && turned>4)
  assert.equal(ghost.sample(s.target+.03),undefined)
  s.shift(-2005,453)
  near(ghost.sample(0).x,pose.x-2005)
  near(ghost.sample(0).z,pose.z+453)
})

test('a finished run can be retried against its real best with gate deltas, without double-counting rebases',()=>{
  const restore=[],index={readyAt:()=>true,revision:1},f=new LocalFrame()
  const r=new CityRuns(f,index,{activeTiles:()=>[]},p=>!!restore.push({...p}))
  r.update(0,{...pose});assert.ok(r.start(race()))
  assert.equal(r.rival.type,'gold')
  for(let i=1;i<287;i++)r.update(.05,{...pose,speed:20,x:pose.x+i})
  assert.ok(r.active.result.improved)
  assert.ok(r.split(0)<0)
  const old=r.active.elapsed
  assert.ok(r.retriable)
  assert.ok(r.retry())
  assert.equal(r.rival.type,'best')
  assert.equal(r.active.elapsed,0)
  assert.equal(restore[0].x,pose.x)
  near(r.at(7).x,pose.x+140)
  f.rebaseIfNeeded(2100,0);r.shift(-2100,0)
  near(r.at(7).x,pose.x+140-2100)
  for(let i=1;i<287;i++)r.update(.05,{...pose,speed:20,x:pose.x+i-2100})
  near(r.active.elapsed,old)
  near(r.split(1),0)
  assert.equal(r.active.result.improved,false)
  r.cycle(true);assert.equal(r.racing(true),'gold')
  r.cycle(true);assert.ok(r.retry())
  assert.equal(r.rival,undefined)
  assert.equal(restore[1].x,pose.x-2100)
  r.reset()
  assert.equal(r.retriable,false)
})

test('retry refuses to jump layers, sources, missing tiles or the edge of the original carriageway',()=>{
  const hit={ax:0,az:0,bx:100,bz:0,length:100,tx:1,tz:0,width:8,distance:0,source:'archive',
    key:pose.key,line:{layer:0,roadClass:'minor'}}
  let ready=true
  const constraint=new RoadConstraint({readyAt:()=>ready,query:()=>[hit]},1)
  const start={...pose,x:50,z:1}
  assert.ok(constraint.restore(start)>.34)
  for(const change of [{layer:1},{source:'mock'},{z:4}]){
    assert.equal(constraint.restore({...start,...change}),undefined)
  }
  ready=false
  assert.equal(constraint.restore(start),undefined)
})

test('the ghost has a single vehicle batch, fades at overlap and releases on trip end',()=>{
  const scene=new Scene(),ghost=new GhostCar(scene)
  const pacer=paceCar(new Session(race(),'live',0),'apex')
  ghost.update(pacer,pacer.sample(3),pose)
  assert.equal(scene.children.length,1)
  const car=scene.children[0]
  assert.ok(car.visible && car.material.transparent && !car.material.depthWrite)
  let disposed=0
  for(const item of [car.geometry,car.material]) item.addEventListener('dispose',()=>disposed++)
  ghost.update(pacer,pacer.sample(.086),pose)
  assert.equal(car.visible,false)
  ghost.update(undefined,undefined,pose)
  assert.equal(disposed,2)
  assert.equal(scene.children.length,0)
})
