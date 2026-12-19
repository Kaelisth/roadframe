import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {RoadIndex}=await load('map/roadIndex')
const {RoadConstraint}=await load('vehicle/roadConstraint')
const close=(a,b,e=.001)=>assert.ok(Math.abs(a-b)<=e,`${a} should be within ${e} of ${b}`)

test('the western Route 3 seam keeps both carriageway widths and the tunnel below', async t => {
  const {unpackDistrict}=await load('map/archive')
  const {buildLive}=await load('workers/decode')
  const frame=new LocalFrame(),tile=frame.tileAt(-820,685)
  const entries=unpackDistrict(Uint8Array.from(gunzipSync(readFileSync('src/data/atlas/tokyo.bin'))).buffer)
  const seam=frame.tilePosition(tile).x
  const roads=new RoadIndex({onCenterlines(emit){
    for(const id of [tile,{...tile,x:tile.x-1}]){
      const sourceId={x:id.x>>1,y:id.y>>1,z:14}
      const bytes=entries.get((sourceId.y<<14)+sourceId.x).slice().buffer
      const {centerlines}=buildLive({id,sourceId,source:'archive',size:frame.tileGroundSize(id),
        valley:true,planOnly:true,bytes})
      emit({type:'load',tile:id,source:'archive',lines:centerlines})
    }
    return ()=>{}
  }},frame)
  t.after(()=>roads.dispose())
  for(const [z,layer,width] of [[681.295,0,7.2],[685.059,-1,7.2],[692.464,3,7.52]]){
    const adjacent=roads.query(seam,z,.045).filter(h=>h.distance<.045&&h.line.layer===layer)
    assert.equal(adjacent.length,2)
    for(const h of adjacent)close(h.width,width,.002)
    assert.equal(adjacent[0].crossing?.shuto,adjacent[1].crossing?.shuto)
  }
})

async function archivePair(t,city,x,z,horizontal){
  const {departureByName}=await load('core/cities')
  const {unpackDistrict}=await load('map/archive')
  const {buildLive}=await load('workers/decode')
  const place=departureByName(city)
  const frame=new LocalFrame(place.lon,place.lat)
  const entries=unpackDistrict(Uint8Array.from(gunzipSync(readFileSync('src/data/atlas/'+city+'.bin'))).buffer)
  let emit
  const index=new RoadIndex({onCenterlines(fn){emit=fn;return ()=>{}}},frame)
  t.after(()=>index.dispose())
  const events=[]
  for(const side of [-1,1]){
    const id=frame.tileAt(x+(horizontal?0:side),z+(horizontal?side:0))
    const sourceId={x:id.x>>1,y:id.y>>1,z:14}
    const bytes=entries.get((sourceId.y<<14)+sourceId.x).slice().buffer
    const {centerlines}=buildLive({id,sourceId,source:'archive',size:frame.tileGroundSize(id),
      valley:city==='tokyo',planOnly:true,bytes})
    events.push({type:'load',tile:id,source:'archive',lines:centerlines})
  }
  const loadPair=(reverse=false)=>{for(const e of reverse?[...events].reverse():events)emit(e)}
  return {frame,index,events,emit,loadPair}
}

function passCut(index,h,sign=1,offset=0){
  const heading=Math.atan2(sign*h.tx,-sign*h.tz),speed=25
  const dx=h.tx*sign,dz=h.tz*sign
  const x=(sign===1?h.bx:h.ax)-dx*5-dz*offset,z=(sign===1?h.bz:h.az)-dz*5+dx*offset
  const wall=new RoadConstraint(index,1.12)
  assert.notEqual(wall.restore({x,z,heading,key:h.key,layer:h.line.layer,source:h.source}),undefined)
  let p={x,z,heading,vx:dx*speed,vz:dz*speed}
  for(let j=0;j<50;j++){
    const q=wall.step(p,.01)
    close(Math.hypot(q.x-p.x,q.z-p.z),.25,.001)
    close(Math.hypot(q.vx,q.vz),speed,.01)
    assert.equal(q.sliding,false)
    p=q
  }
  return wall.road
}

test('Tamagawa-dori • an original tunnel exit exactly at the native cut works in both directions',async t=>{
  const {index,loadPair}=await archivePair(t,'tokyo',158.14,189.52,false)
  loadPair()
  const exits=index.query(158.14,189.52,.04).filter(h=>h.line.roadClass==='trunk')
  const west=exits.find(h=>h.line.brunnel==='tunnel'),east=exits.find(h=>!h.line.layer)
  assert.ok(west.endNode&&east.startNode)
  for(const offset of [-1.2,0,1.2]){
    assert.equal(passCut(index,west,1,offset).key,east.key)
    assert.equal(passCut(index,east,-1,offset).key,west.key)
  }
})

test('native tile cuts need an exact buffered witness and an unambiguous portal',async()=>{
  const {NativeJoints}=await load('workers/nativeJoints')
  for(const mode of ['lone','across','same side','neighbour','flow','unrelated','ambiguous','witness']){
    const joints=new NativeJoints()
    const road={class:'trunk',layer:-1,oneWay:1,tunnel:true}
    const continuation={class:mode==='unrelated'?'minor':'trunk',layer:0,oneWay:mode==='flow'?-1:1}
    joints.observe(road,[{x:780,y:540},{x:1024,y:540}],1024)
    if(mode!=='lone')joints.observe(continuation,[{x:1024,y:mode==='neighbour'?541:540},
      {x:mode==='same side'?900:1036,y:mode==='across'?516:540}],1024)
    if(mode==='ambiguous')joints.observe({...continuation},[{x:1024,y:540},{x:1040,y:543}],1024)
    joints.resolve()
    assert.equal(road.endNode,mode==='witness',mode)
  }
})

test('East Broadway • resolve 1.36 m grazing clip along the original tangent; unload, reload, rebase',async t=>{
  const {frame,index,events,emit,loadPair}=await archivePair(t,'brooklyn',143,-1193.42,true)
  const find=x=>index.query(x,-1193.42,2).filter(s=>s.line.name==='East Broadway')
  const [north,south]=events
  emit(south)
  const raw=find(143)[0]
  const points=raw.line.points.slice()
  for(const reverse of [true,false]){
    loadPair(reverse)
    const pair=find(143),left=pair.find(h=>h.tile.y===south.tile.y),right=pair.find(h=>h.tile.y===north.tile.y)
    assert.equal(pair.length,2)
    assert.equal(left.tx,raw.tx)
    assert.equal(left.tz,raw.tz)
    assert.ok(Math.hypot(left.bx-right.ax,left.bz-right.az)<.2)
    assert.deepEqual(left.line.points,points)
    for(const offset of [-2.5,0,2.5]){
      assert.equal(passCut(index,left,1,offset).key,right.key)
      assert.equal(passCut(index,right,-1,offset).key,left.key)
    }
    emit({type:'unload',tile:north.tile})
    close(find(143)[0].bx,raw.bx,.00001)
    emit({type:'unload',tile:south.tile})
  }
  loadPair()
  const shift=frame.rebaseIfNeeded(2500,0)
  const shifted=find(143+shift.x)
  const left=shifted.find(h=>h.tile.y===south.tile.y)
  assert.equal(passCut(index,left).tile.y,north.tile.y)
})

test('straight lane stays selected where the Yamanote-dori fork meets a tile cut',async t=>{
  const {index,loadPair}=await archivePair(t,'tokyo',158.14,2075.15,false)
  loadPair()
  const near=index.query(158.14,2075.15,.04).filter(h=>h.line.roadClass==='primary')
  const [east,west]=[near.find(h=>h.t>.95),near.find(h=>h.t<.05)]
  for(const offset of [-3,0,3]){
    assert.equal(passCut(index,east,1,offset).key,west.key)
    assert.equal(passCut(index,west,-1,offset).key,east.key)
  }
})

test('the next native tile to the west of the survey retains Route 3 divided width',async t=>{
  const {index,loadPair}=await archivePair(t,'tokyo',-1829.2,1228.1,false)
  loadPair()
  const roads=index.query(-1829.2,1228.1,.5).filter(h=>h.line.roadClass==='motorway'&&h.line.layer===3)
  assert.equal(roads.length,2)
  for(const road of roads)close(road.width,7.52,.003)
})

test('paired clip adjustment rejects ambiguous exits, non-collinear lanes, different levels and opposing flow',async()=>{
  const {EdgeCuts}=await load('map/edgeCuts')
  const axis=(start,x,dx,layer=0,flow=1)=>({
    startVertex:!start,endVertex:start,ax:start?x:x-10*dx,az:start?0:99,
    bx:start?x+10*dx:x,bz:start?1:100,tx:dx,tz:.1,length:10,
    line:{startNode:!start,endNode:start,oneWay:flow,layer,width:9,roadClass:'primary',brunnel:''},
  })
  const tx=Math.sqrt(.99)
  for(const reason of ['valid','ambiguous','across','layer','flow','distance']){
    const top=new EdgeCuts(100),bottom=new EdgeCuts(100)
    const a=axis(false,40,tx),b=axis(true,reason==='distance'?42:41.5,reason==='across'?-tx:tx,
      reason==='layer'?1:0,reason==='flow'?-1:1)
    top.add(a,false)
    bottom.add(b,true)
    if(reason==='ambiguous')bottom.add(axis(true,41.4,tx),true)
    top.connect({x:2,y:2,z:15},t=>t.y===3?bottom:undefined)
    if(reason==='valid')assert.ok(a.bx>40.7&&b.ax<40.8)
    else{assert.equal(a.bx,40);assert.equal(b.ax,reason==='distance'?42:41.5)}
  }
})
