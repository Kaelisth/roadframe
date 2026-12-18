import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { Group } from 'three'
import { createServer } from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {departure}=await load('core/departure')
const {coastTile}=await load('workers/coast')
const {fv64,CoastFrame,coastItinerary,spans,starts,speedLimit,roadChart,paintType}=await load('map/fv64')
const {RoadIndex}=await load('map/roadIndex')
const {RoadGraph}=await load('game/roadGraph')
const {rallyRoute,stageAt,extendStage}=await load('game/roadTrips')
const {trails,parking}=await load('map/eldhusoya')
const {nauticalSheets}=await load('map/nautical')
const {IslandWalk,lookouts,difference}=await load('game/islandWalk')
const {CoastWatch}=await load('game/coastWatch')
const {Passport}=await load('game/passport')
const {foot,seabird}=await load('audio/foreshore')
const {drawRoute}=await load('ui/routePaint')
const {rookery}=await load('visuals/atlantic/fulmars')
const {islands}=await load('visuals/atlantic/survey')
const {heathRows}=await load('visuals/atlantic/heath')

const data=name=>gunzipSync(readFileSync('src/data/norway/'+name+'.bin'))
const array=name=>Uint8Array.from(data(name)).buffer
const road=fv64(),cells=coastItinerary()
const origin=site=>new LocalFrame(site.lon,site.lat)
const indexFor=(frame,tiles=cells)=>new RoadIndex({onCenterlines(send){
  for(const part of tiles)send({...part,type:'load',source:'archive'})
  return ()=>{}
}},frame)

test('FV64 · 59 road records, 7 bridges, unique strips at z15 boundaries and five paint families',()=>{
  assert.equal(road.rows.length,3289)
  assert.equal(spans.length,7)
  assert.equal(cells.length,21)
  assert.ok(Math.abs(road.length-8187.99)<.06)
  assert.ok(road.rows.every(v=>Math.abs(v.slope)<.096 && Math.abs(v.bank)<.072))
  assert.equal(speedLimit(510),80)
  assert.equal(speedLimit(8101),60)
  assert.equal(new Set(road.rows.map(p=>paintType(p.s))).size,5)
  const strips=new Set(),bridges=new Set(),joints=[]
  for(const {tile:id,lines} of cells){
    const {meshes,centerlines}=coastTile({id})
    assert.deepEqual(centerlines,lines)
    assert.deepEqual(coastTile({id,planOnly:true}).meshes,{})
    for(const l of lines){
      assert.equal(l.oneWay,0)
      assert.equal(l.access,'designated')
      if(l.brunnel==='bridge')bridges.add(l.name)
    }
    if(!meshes.roads)continue
    const {positions,indices,uvs,roadInfo,normals}=meshes.roads
    assert.equal(indices.length,positions.length/2)
    for(let i=0;i<uvs.length;i+=8){
      const s=uvs[i+1]
      assert.ok(!strips.has(s))
      strips.add(s)
      assert.equal(uvs[i+5],s+2.5)
      const p=road.at(s)
      const k=i/2*3
      const start=roadInfo[k+2],end=roadInfo[k+8]
      if(start<=0&&end>0)joints.push(s-start)
      assert.equal(start,roadInfo[k+5])
      assert.equal(end,roadInfo[k+11])
      assert.ok(start===6&&end===6||Math.abs(end-start-2.5)<.000002)
      const n=normals.subarray(k,k+3)
      assert.ok(Math.abs(Math.hypot(...n)-1)<1e-6)
      assert.ok(Math.abs(n[0]*p.tx+n[2]*p.tz+n[1]*p.slope)<1e-6)
      assert.ok(Math.abs(n[2]*p.tx-n[0]*p.tz+n[1]*p.bank)<1e-6)
      const chart=roadChart(id)
      const x=chart.x+chart.scale*(positions[i/2*3]+positions[i/2*3+3])*.5
      const z=chart.z+chart.scale*(positions[i/2*3+2]+positions[i/2*3+5])*.5
      assert.ok(Math.hypot(p.x-x,p.z-z)<.000066)
    }
  }
  joints.sort((a,b)=>a-b)
  assert.equal(joints.length,14)
  assert.ok(spans.flatMap(b=>[b.start,b.end]).every((s,i)=>Math.abs(s-joints[i])<1e-6))
  assert.equal(strips.size,3288)
  assert.deepEqual(bridges,new Set(spans.map(b=>b.name)))
})

test('FV64 · exact driving plane under a banked lane stays aligned across every rebase',()=>{
  const frame=origin(starts.vevang),index=indexFor(frame)
  let count=0
  for(let s=0;s<8220;s+=1.875){
    const axis=new CoastFrame(frame)
    const pt=axis.position(s),shoulder=axis.position(s,.34*pt.width)
    const hit=index.query(pt.x,pt.z,1).sort((a,b)=>a.distance-b.distance)[0]
    assert.ok(hit.distance<.000051,s+' → '+hit.distance)
    const lane=axis.near(shoulder.x,shoulder.z)
    assert.ok(Math.abs(lane.y-shoulder.y)<.00081)
    if(frame.rebaseIfNeeded(shoulder.x,shoulder.z)){
      const next=new CoastFrame(frame).position(s,.34*pt.width)
      assert.ok(Math.hypot(next.x,next.z)<.000001)
      count++
    }
  }
  assert.ok(count>=3)
  index.dispose()
})

test('FV64 · the two end-to-end stages and the westbound crest use only public links',()=>{
  for(const [code,length,n] of [['vevang',8107.76,15],['karvag',8105.29,15],['atlantic',3958.14,7]]){
    const start=departure('?city='+code).city,frame=origin(start)
    assert.equal(start.id,'atlantic')
    assert.equal(start.driveSide,-1)
    const t=frame.tileAt(0,0)
    const index=indexFor(frame,cells.filter(({tile})=>Math.abs(tile.x-t.x)<=1&&Math.abs(tile.y-t.y)<=1))
    const hit=index.nearest(0,0)
    assert.ok(hit&&hit.distance<.025)
    const stage=stageAt(frame,hit),roads=[...index.segments()]
    extendStage(stage,frame,index,roads)
    const drive=rallyRoute(new RoadGraph(roads,hit,start.heading),stage,roads)
    assert.ok(Math.abs(drive.length-length)<4,code+' '+drive.length)
    assert.equal(drive.controls.length,n)
    index.dispose()
  }
})

test('FV64 · island mosaics, a continuous shelf and small settlements have bounded, separate payloads',()=>{
  const buf=array('hustadvika')
  assert.throws(()=>islands(buf.slice(0,-4)))
  const {g,shore}=islands(buf)
  assert.equal(shore.length,2048*1024*2)
  assert.equal(g.attributes.position.count,164291)
  assert.ok(g.index.count>350000&&g.index.count<328522*3)
  g.computeBoundingBox()
  assert.ok(g.boundingBox.max.y>1100)
  g.dispose()
  const groups=heathRows(array('heath'))
  assert.equal(groups.length,6)
  assert.equal(groups[0].length/5,6424)
  assert.equal(groups[1].length/5,4554)
  assert.equal(JSON.parse(data('cottages')).length,982)
  const sheets=nauticalSheets(JSON.parse(data('soundings')),JSON.parse(data('villages')))
  const pins=[]
  for(const tile of sheets.values()){
    pins.push(...tile.places)
    for(let i=0;i<tile.plan.length;){
      const n=Math.abs(tile.plan[i])
      assert.ok(n>=3)
      i+=2+2*n
      assert.ok(i<=tile.plan.length)
    }
  }
  assert.equal(pins.filter(p=>p.kind==='culture').length,7)
  assert.equal(pins.filter(p=>p.kind==='parking').length,7)
  const first=trails()[0].at(0)
  const t=origin(starts.atlantic).tileAt(first.x,first.z)
  const here=sheets.get(t.x+'/'+t.y).places.find(p=>p.kind==='park')
  const nw=roadChart(t)
  assert.ok(Math.hypot(nw.x+here.x*nw.scale-first.x,nw.z+here.z*nw.scale-first.z)<.025)
  assert.equal(nauticalSheets({'1/1':[[0,-1],[]]},{'3/1':[47,5]}).size,0)
})

test('A 695 m island loop, a second lookout, continuous eye position and bounded walking steps',()=>{
  const [loop,spur]=trails()
  assert.ok(Math.abs(loop.length-695.8)<.29 && Math.abs(spur.length-189)<3)
  assert.ok(loop.loop&&!spur.loop)
  for(const trail of [loop,spur]){
    for(const p of trail.nodes){
      assert.ok(p.y>p.low)
      assert.ok(Math.abs(Math.hypot(p.tx,p.tz)-1)<1e-6)
    }
  }
  const a=loop.at(-.01),b=loop.at(.01)
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z,a.y-b.y)<.021)
  const w=new IslandWalk(new CoastWatch())
  w.update(90,0,1,true)
  assert.ok(w.distance>0 && w.distance<=.31)
  const phase=w.stride
  for(let i=1;i<=20;i++)w.update(.05,i*.05,1,true)
  assert.ok(w.stride-phase<3.9&&w.stride-phase>2.64)
  w.turnBy(641,100)
  for(let i=0;i<12;i++)w.update(.05,1+i*.05)
  assert.ok(w.eye.pitch<Math.PI/2&&Math.abs(w.eye.heading)<=Math.PI)
})

test('Coast watch · stop, acquire three distinct subjects, earn the paint once, resume or merge across tabs',()=>{
  const db=new Map(),store={getItem:k=>db.get(k),setItem:(k,v)=>db.set(k,v)}
  const passport=new Passport(store),w=new IslandWalk(passport.coast)
  assert.ok(!passport.canUse('aurora'))
  let t=0
  const tick=()=>w.update(.05,t+=.05)
  let seen=0
  for(const [i,{s}] of lookouts.entries()){
    w.toggleAuto()
    for(let j=0;j<2680&&w.auto;j++)tick()
    assert.ok(!w.auto&&Math.abs(w.distance-s)<.00001)
    assert.equal(w.book.count,i)
    assert.equal(w.at,i)
    w.binoculars()
    for(let j=0;j<73;j++){
      const q=w.target(i,t+.05),p=w.eye
      const dx=q.x-p.x,dz=q.z-p.z
      w.turnBy(difference(Math.atan2(dx,-dz),p.heading)*.54,
        (Math.atan2(q.y-p.y,Math.hypot(dx,dz))-p.pitch)*.54)
      const n=tick()
      if(n!==undefined){assert.equal(n,i);seen++}
    }
    assert.equal(w.book.count,i+1)
    assert.ok(!w.book.record(i))
    assert.ok(w.eye.fov<21.002)
    w.binoculars()
  }
  assert.equal(seen,3)
  assert.ok(passport.canUse('aurora'))
  assert.ok(new Passport(store).coast.complete)
  w.toggleAuto()
  for(let i=0;i<1500&&w.auto;i++)tick()
  assert.equal(w.distance,0)
  const p=w.target(2,t)
  assert.equal(p.x,parking[0])
  assert.equal(p.z,parking[1])
  db.clear()
  const x=new CoastWatch(store),y=new CoastWatch(store)
  x.record(0);y.record(2);x.record(1)
  assert.ok(x.complete)
  for(const n of [NaN,-1,1.4,32])assert.ok(!x.record(n))
  const off=new CoastWatch({getItem(){throw Error()},setItem(){throw Error()}})
  off.record(0)
  assert.equal(off.count,1)
})

test('On a folded or looping route the radar clips remote points, preserves both passages and draws a lap once',()=>{
  const lines=[],moves=[]
  const paint={save(){},restore(){},beginPath(){},moveTo(x,z){moves.push([x,z])},
    lineTo(x,z){lines.push([x,z])},stroke(){}}
  const path=Array.from({length:16201},(_,i)=>{
    const s=i*2
    return {s,x:Math.abs(s%16200-8100)-3960,z:0}
  })
  drawRoute(paint,{path,lap:{length:16200}},.38,'#fff',0,1,{x:0,z:0})
  assert.equal(moves.length,2)
  assert.ok(lines.length>524&&lines.length<563)
  assert.ok(lines.every(([x,z])=>Math.abs(x)<=272&&!z))
  assert.ok(moves[0][0]>260&&moves[1][0]<-260)
})

test('Seabird flock · a single moving instance draw owns all plumage and retires all three disposable objects',()=>{
  const root=new Group(),rig=rookery(root)
  assert.equal(root.children.length,1)
  const birds=root.children[0]
  const released=[]
  for(const obj of [birds,birds.geometry,birds.material])obj.addEventListener('dispose',()=>released.push(obj))
  rig.step(72,0,0,true,0)
  assert.equal(birds.count,19)
  const wing=birds.geometry.getAttribute('aBeat'),before=wing.array.slice()
  assert.ok(birds.geometry.getAttribute('position').count>450)
  rig.step(72.09,0,0,true,0)
  assert.notDeepEqual(wing.array,before)
  assert.ok(wing.array.every(n=>Number.isFinite(n)&&Math.abs(n)<1.56))
  rig.step(72.09,0,0,false,1)
  assert.equal(birds.count,4)
  rig.step(72.09,1520,0,true,0)
  assert.ok(!birds.visible)
  rig.dispose()
  assert.equal(released.length,3)
  assert.equal(root.children.length,0)
})

test('Procedural steel-deck footfall and two-part cry have bounded waveforms on several device rates',()=>{
  for(const sampleRate of [24000,44100,48000,96000]){
    const ctx={sampleRate,createBuffer(_,n){
      const data=new Float32Array(n)
      return {getChannelData:()=>data}
    }}
    for(const sound of [foot,seabird]){
      const data=sound(ctx).getChannelData(0)
      assert.ok(data.every(x=>Number.isFinite(x)&&Math.abs(x)<.97))
      assert.ok(data.some(x=>Math.abs(x)>.3))
      assert.ok(data.slice(-128).every(x=>Math.abs(x)<.01))
    }
  }
})

test('Island walk · L3 is edge-triggered, optical pan/tilt stay independent and RT waits for neutral only on entry/exit',async()=>{
  const {GamepadInput}=await load('vehicle/gamepad')
  const controller=new GamepadInput(),commands=[]
  const buttons=Array.from({length:16},()=>({value:0,pressed:false}))
  const pad={connected:true,index:0,buttons,axes:[0,0,.63,-.95],mapping:'standard'}
  let allowed=false
  const poll=()=>controller.sample([pad],true,c=>{
    commands.push(c)
    if(c==='walk'&&allowed)controller.releasePedals()
  })
  buttons[7].value=1
  buttons[10].pressed=true
  assert.equal(poll().pedal,1)
  assert.equal(poll().steering,0)
  assert.ok(poll().tilt>.9&&poll().pan>.54&&poll().pan<.6)
  assert.deepEqual(commands,['walk'])
  allowed=true
  buttons[10].pressed=false
  poll()
  buttons[10].pressed=true
  assert.equal(poll().pedal,0)
  assert.equal(poll().pedal,0)
  assert.deepEqual(commands,['walk','walk'])
  buttons[7].value=0;poll()
  buttons[7].value=1
  assert.equal(poll().pedal,1)
  controller.releasePedals()
  assert.equal(poll().pedal,0)
  pad.axes[2]=.108;pad.axes[3]=-.081
  assert.ok(!poll().pan&&!poll().tilt)
})

test('FV64 · rolled shoulders meet the wearing course without gravel on the seven bridge decks',async()=>{
  const {Sheets}=await load('visuals/harbour/fabric')
  const {shoulders}=await load('visuals/atlantic/barriers')
  const dst=new Sheets()
  shoulders(dst)
  const g=dst.geometry()
  const {position,stock}=g.attributes
  const bands=new Set(),stones=new Set()
  for(let i=0;i<position.count;i++){
    const kind=stock.getZ(i)
    if(kind===19){stones.add(i);continue}
    assert.equal(kind,18)
    if(stock.getW(i)!==0||stock.getY(i)>.331)continue
    const s=stock.getX(i),a=road.at(s)
    const dx=position.getX(i)-a.x,dz=position.getZ(i)-a.z
    const across=dz*a.tx-dx*a.tz
    assert.ok(Math.abs(Math.abs(across)-a.width*.5-.307)<.00019)
    assert.ok(Math.abs(position.getY(i)-a.y-across*a.bank+.014)<.000018)
    assert.ok(!spans.some(b=>s>b.start+2.5&&s<b.end-2.5))
    bands.add(s)
  }
  assert.ok(bands.size>2630)
  assert.ok(stones.size%5===0&&stones.size>31800)
  assert.ok(g.index.array.every(i=>i<position.count))
  g.dispose()
})
