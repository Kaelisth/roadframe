import { after,test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { Scene,Vector3 } from 'three'
const server=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false}})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {Drifting,slip,heatSeconds,levels}=await load('game/drift')
const {TireMarks}=await load('visuals/tread')
const {TireSpray}=await load('visuals/spray')
const {Grade}=await load('map/grade')
const {LocalFrame}=await load('core/geo')
const near=(a,b,d=.001)=>assert.ok(Math.abs(a-b)<d,`${a} != ${b}`)

function exercise() {
  const store={data:'{}',setItem(k,v){this.data=v},getItem(){return this.data}}
  const score=new Drifting(store)
  const car={x:0,z:0,heading:0,speed:14,vx:0,vz:-14,sliding:false,recovering:false,source:'archive'}
  function run(n,angle=0,extra={}) {
    const vx=Math.sin(angle*Math.PI/180)*14,vz=-Math.cos(angle*Math.PI/180)*14
    for(let i=0;i<n;i++){
      car.x+=.05*vx
      car.z+=.05*vz
      score.update(.05,{...car,vx,vz,handbrake:!!angle,steering:-Math.sign(angle),...extra})
    }
  }
  return {score,car,run,store}
}

test('score uses physical slip, deliberate initiation, forward travel and driver input',()=>{
  const {car,score,run}=exercise()
  near(slip({...car,vx:7,vz:-7}),45)
  near(slip({...car,heading:Math.PI/2,vx:7,vz:-7}),-45)
  assert.equal(slip({...car,vx:2,vz:2}),0)
  run(24,0,{handbrake:true})
  run(8,19,{handbrake:false})
  run(8,33,{speed:-14})
  run(22,11,{recovering:true})
  assert.equal(score.chain,0)
  run(10,24)
  assert.ok(score.chain>52 && score.multiple===1)
  run(4)
  run(9,-28)
  assert.equal(score.multiple,1.5)
  const value=Math.round(score.chain)
  run(37)
  assert.equal(score.best,value)
  assert.equal(score.last,value)
  assert.ok(score.lit && score.chain===0)
  run(39)
  assert.ok(!score.lit)
})
test('chain is lost against a wall or after a jump, but a world shift, pause and live upgrade preserve it',()=>{
  const {score,run,car}=exercise()
  score.begin('archive')
  run(12,-35)
  const partial=score.chain
  assert.ok(partial>0)
  for(let i=0;i<144;i++)score.update(0,car)
  near(score.chain,partial)
  car.x-=2087;car.z-=772
  score.shift(-2087,-772)
  run(3,19,{source:'live'})
  assert.ok(score.chain>partial)
  run(1,25,{sliding:true})
  assert.equal(score.message,'Chain lost')
  assert.equal(score.round.bank,0)
  run(7,-19)
  car.x+=54
  run(1,-19)
  assert.equal(score.chain,0)
  run(1,0,{source:'mock'})
  assert.equal(score.round.ended,'changed')
})
test('timed drift has a standing start, banks the last chain and persists a bounded local record',()=>{
  const {score,car,run,store}=exercise()
  score.begin('archive')
  for(let i=0;i<20;i++)score.update(.5,{...car,speed:0})
  assert.equal(score.round.elapsed,0)
  for(let i=0;i<26;i++){
    run(18,28)
    run(12,-29)
    run(38)
  }
  const result=score.round
  assert.ok(result.bank>levels.Gold && result.chains>10)
  assert.equal(result.elapsed,heatSeconds)
  assert.ok(result.ended==='done' && result.improved)
  assert.equal(result.grade,'Gold')
  assert.ok(result.longest>17 && result.top>=200)
  assert.equal(new Drifting(store).record,result.bank)
  score.reset()
  assert.equal(score.round,undefined)
  store.data='{"record":-123,"best":"oops"}'
  assert.equal(new Drifting(store).record,0)
})
test('paired tyre marks wrap without a connector, track a hill, rebase and expire without leaking',()=>{
  const scene=new Scene(),trail=new TireMarks(scene)
  const p={x:-603,z:-119,heading:Math.PI/2,deck:.36}
  const grade=Grade.at(new LocalFrame(-122.4014,37.7913))
  for(let i=0;i<703;i++){
    p.x+=.22
    trail.update(.012,p,.8,false,grade)
  }
  assert.equal(scene.children.length,1)
  const mesh=scene.children[0],g=mesh.geometry
  assert.equal(g.drawRange.count,g.index.count)
  const v=g.getAttribute('position')
  const bytes=v.array.byteLength
  for(let i=0;i<v.count;i+=8){
    near(v.getY(i),grade.elevation(v.getX(i),v.getZ(i))+.379)
    near(v.getZ(i+4)-v.getZ(i),1.754)
    near(v.getX(i+2)-v.getX(i),.22)
  }
  const x=v.getX(0),z=v.getZ(0)
  trail.shift(2066,-610)
  near(v.getX(0),x+2066);near(v.getZ(0),z-610)
  assert.equal(v.array.byteLength,bytes)
  let released=0
  for(const item of [g,mesh.material])item.addEventListener('dispose',()=>released++)
  for(let i=0;i<301;i++)trail.update(.05,p,0,false)
  assert.equal(released,2)
  assert.equal(scene.children.length,0)
})
test('dry smoke and wet tyre spray can alternate while reusing one particle draw',()=>{
  const scene=new Scene(),spray=new TireSpray(scene),p=new Vector3(0,.36,1)
  const data=spray.points.geometry.getAttribute('variation')
  for(let i=0;i<80;i++){p.z-=.33;spray.update(.02,p,0,17,.5,false,.84)}
  const smoke=Array.from({length:data.count},(_,i)=>i).filter(i=>data.getY(i)>0)
  assert.ok(smoke.length>15 && smoke.every(i=>data.getX(i)>.32))
  p.z-=.33
  spray.update(.02,p,0,17,.1,false)
  assert.equal(scene.children.length,1)
  assert.ok(smoke.some(i=>data.getY(i)===0))
  spray.dispose()
  assert.equal(scene.children.length,0)
})
