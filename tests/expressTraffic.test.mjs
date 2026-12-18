import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { Scene, PerspectiveCamera } from 'three'
const server=await createServer({server:{middlewareMode:true,ws:false,hmr:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {ExpressTraffic,Motorway,PassRound,drivingArc}=await load('game/expressTraffic')
const {passTime}=await load('game/passBands')
const {LocalFrame}=await load('core/geo')
const {datum}=await load('map/daiba')
const {Traffic}=await load('vehicle/traffic')
const {departureByName}=await load('core/cities')
const {expressTile}=await load('workers/expressTile')
const {RoadIndex}=await load('map/roadIndex')
const {CityRuns}=await load('game/runs')
const delta=(x,L)=>((x+1.5*L)%L)-.5*L
const close=(a,b,e=1e-6)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b)
const driver={speed:28,sliding:false,recovering:false,heading:0,source:'archive'}
const init=name=>{
  const {lon,lat}=departureByName(name)
  return new LocalFrame(lon,lat)
}
function fixture(name){
  const frame=init(name)
  const centre=frame.tileAt(0,0)
  const data=[]
  for(let x=-1;x<=1;x++)for(let y=-1;y<=1;y++){
    const id={...centre,x:centre.x+x,y:centre.y+y}
    data.push(expressTile({id,size:frame.tileGroundSize(id)},name))
  }
  const stream={circuit:name,activeTiles:()=>data,onCenterlines(fn){
    for(const tile of data)fn({type:'load',tile:tile.id,lines:tile.centerlines,source:tile.source})
    return ()=>{}
  }}
  const index=new RoadIndex(stream,frame)
  return {frame,stream,index}
}
test('Scheduled traffic · signed headways survive merges and the time seam',t=>{
  for(const name of ['rainbow','shibaura']){
    const way=new Motorway(name)
    let gap=Infinity,width=Infinity
    for(let i=0;i<1040;i++){
      way.clock=way.period*1.15*i/1040
      way.advance(0)
      for(let j=0;j<way.cars.length;j++){
        const a=way.cars[j],b=way.cars[(j+1)%way.count]
        gap=Math.min(gap,delta(b.s-a.s,way.road.length))
        const row=way.road.at(a.s,a.side)
        width=Math.min(width,row.width*.5-Math.abs(a.side))
        if(row.width<6.1)assert.equal(Math.abs(a.side),0)
        close(row.x,a.x);close(row.z,a.z);close(row.y,a.y)
        assert.ok(Number.isFinite(a.pitch+a.yaw+a.spin+a.steer))
      }
    }
    assert.ok(gap>18&&width>1.49)
    t.diagnostic(name+' · '+way.count+' cars, minimum gap '+gap.toFixed(1)+' m, minimum shoulder '+width.toFixed(3)+' m')
  }
})

test('Overtake · clear the entire car, chain lane changes, reject farming, contact, reversing and R',()=>{
  const way=new Motorway('rainbow')
  const score=new PassRound(way)
  const p={s:9,side:1.83,forward:1}
  const step=(s,d=driver)=>{p.s=s;score.step(.05,p,d)}
  for(const car of way.cars)car.s=1200
  const a=way.cars[1],b=way.cars[2]
  a.s=24;a.side=-1.83
  b.s=58;b.side=1.83
  for(let j=9;j<=29;j++)step(j)
  assert.equal(score.passes,0)
  step(30)
  assert.equal(score.bank,100)
  p.side=-1.83
  for(let j=31;j<=66;j++)step(j)
  assert.equal(score.passes,2)
  assert.equal(score.bank,255)
  const c=way.cars[3]
  c.s=90;c.side=-1.83
  for(let j=67;j<=100;j++)step(j)
  assert.equal(score.chain,0)
  assert.equal(score.contacts,1)
  assert.equal(score.bank,255)
  for(let j=99;j>=10;j--)step(j,{...driver,speed:-4})
  p.side=1.83
  for(let j=11;j<108;j++)step(j)
  assert.equal(score.passes,2)
  const e=way.cars[4]
  e.s=130;e.side=-1.83
  for(let j=108;j<=142;j++)step(j,{...driver,recovering:j===128})
  assert.equal(score.bank,255)
  const f=way.cars[5]
  f.s=158;f.side=-1.83
  for(let j=143;j<=167;j++)step(j,{...driver,sliding:j>=155&&j<159})
  assert.equal(score.bank,255)
  assert.equal(score.bestChain,2)
})

test('Overtake · a fresh grid, paused clock, protected lap and recycled three-batch fleet',async()=>{
  const {index,stream,frame}=fixture('rainbow')
  const hit=index.query(0,0,9).sort((a,b)=>a.distance-b.distance)[0]
  assert.ok(hit)
  const d={...driver,speed:0,key:hit.key,x:0,z:0,layer:4,axis:hit.crossing}
  let grid
  const runs=new CityRuns(frame,index,stream,p=>{grid=p;return true})
  runs.update(0,d)
  const offers=await runs.offers()
  assert.ok(offers?.sprint&&runs.startPassing())
  assert.ok(grid.axis.viaduct)
  const flow=runs.express
  const road=flow.active.road
  assert.equal(drivingArc(frame,flow.roads[1].road,grid.axis,grid),undefined)
  runs.update(.05,grid);runs.update(0,{...grid,speed:11})
  assert.equal(runs.passing.elapsed,0)
  assert.ok(flow.nearby.length>0)
  const scene=new Scene(),traffic=new Traffic(scene,index)
  traffic.express(flow,0,0)
  const camera=new PerspectiveCamera(72,1.72,.3,1400)
  camera.position.set(0,63,18);camera.lookAt(-90,48,-15);camera.updateMatrixWorld()
  traffic.prepareView(camera)
  const bodies=scene.getObjectByName('Traffic bodies')
  assert.ok(bodies.count>0&&bodies.count<=20)
  const m=bodies.instanceMatrix.array
  for(let i=0;i<bodies.count;i++)assert.ok(Number.isFinite(m[16*i+13])&&m[16*i+13]>3)
  const trial=runs.passing
  runs.update(.05,{...grid,speed:11})
  assert.ok(trial.elapsed>0)
  assert.ok(runs.start(offers.sprint))
  runs.update(.05,grid)
  assert.equal(runs.passing,undefined)
  assert.ok(flow.nearby.every(c=>c.id>=1000))
  runs.reset();traffic.reset()
  assert.equal(runs.express,undefined)
  assert.equal(bodies.count,0)
  traffic.dispose()
  assert.equal(scene.children.length,0)
  index.dispose()
})

test('Overtake · a ninety second drive retains local scores per deck through a rebase',t=>{
  const store=new Map()
  const disk={setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k)}
  const frame=init('rainbow')
  const service=new ExpressTraffic('rainbow',frame,disk)
  const way=service.active,line=way.road
  const start=line.rows[line.grid].s
  service.start(start)
  const dt=.05
  let side=1.61,near=false,shifts=0
  for(let j=0;j<passTime/dt+3;j++){
    const s=start+dt*j*28.3
    const row=line.at(s)
    const k=line.rows.findLastIndex(r=>r.s<=row.s),a=line.rows[k],b=line.rows[(k+1)%line.rows.length]
    const ahead=way.cars.find(v=>delta(v.s-s,line.length)>0&&delta(v.s-s,line.length)<58)
    if(ahead&&delta(ahead.s-s,line.length)>20)side=-Math.sign(ahead.side)*1.61
    const p=line.at(s,side),o=datum(frame),dx=b.x-a.x,dz=b.z-a.z
    const d=(dx*dx+dz*dz)*o.scale
    const east=dx/d,south=dz/d
    const q={east,south,offset:-(o.x+a.x*o.scale)*east-(o.z+a.z*o.scale)*south,
      viaduct:{phase:k,count:line.rows.length}}
    const car={...driver,x:o.x+p.x*o.scale,z:o.z+p.z*o.scale,deck:p.y,heading:Math.atan2(p.tx,-p.tz)}
    const arc=service.arc(q,car)
    close(arc.side,side,.016)
    service.update(dt,car,q,false)
    if(service.nearby.length>3)near=true
    if(frame.rebaseIfNeeded(car.x,car.z))shifts++
  }
  assert.equal(service.round.ended,'done')
  assert.ok(near&&shifts>0)
  assert.ok(service.round.passes>=4&&service.round.bank>300)
  assert.equal(service.round.bank,service.record)
  assert.equal(new ExpressTraffic('rainbow',frame,disk).record,service.record)
  assert.equal(new ExpressTraffic('shibaura',frame,disk).record,0)
  t.diagnostic('Passes '+service.round.passes+' · '+service.round.bank+' pts')
})
