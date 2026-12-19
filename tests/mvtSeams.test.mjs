import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import Pbf from 'pbf'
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

// Tiny native z14 tile. Deliberately no feature ids and no labels. Both
// children receive exactly the same bytes, including the opposite road.
function streets(specs) {
  const tile=new Pbf()
  tile.writeMessage(3,(_,layer)=>{
    layer.writeVarintField(15,2)
    layer.writeStringField(1,'transportation')
    layer.writeVarintField(5,200)
    const zig=n=>(n<<1)^(n>>31)
    let i=0
    for(const [props,coords] of specs){
      const tags=[]
      for(const [name,value] of Object.entries(props)){
        layer.writeStringField(3,name)
        layer.writeMessage(4,(_,val)=>typeof value==='number'?val.writeSVarintField(6,value):
          val.writeStringField(1,value))
        tags.push(i,i)
        i++
      }
      layer.writeMessage(2,(_,f)=>{
        f.writePackedVarint(2,tags)
        f.writeVarintField(3,2)
        const [[x,z],...rest]=coords
        let u=x,v=z
        const commands=[9,zig(x),zig(z),8*rest.length+2]
        for(const [a,b] of rest){commands.push(zig(a-u),zig(b-v));u=a;v=b}
        f.writePackedVarint(4,commands)
      })
    }
  })
  return tile.finish().slice().buffer
}

const sideJob=(bytes,x=0)=>({id:{x:2000+x,y:2000,z:15},sourceId:{x:1000,y:1000,z:14},source:'live',size:100,bytes})

test('the ramp flag narrows unmeasured one-way links only and matches the rendered guardrails',async()=>{
  const {buildLive}=await load('workers/decode')
  const ramp={class:'motorway',oneway:1,ramp:1}
  const cases=[
    [ramp,4.36],[{...ramp,oneway:-1},4.36],
    [{class:'motorway',subclass:'motorway_link',oneway:'yes'},4.36],
    [{class:'motorway',highway:'motorway_link',oneway:'reverse'},4.36],
    [{...ramp,width:'5.8 m'},5.8],[{...ramp,width:13},13],[{...ramp,lanes:2},7.25],
    [{...ramp,lanes:2,width:8},8],[{...ramp,oneway:0},13],[{...ramp,ramp:0},13],
  ]
  for(const [props,width] of cases){
    const job=sideJob(streets([[props,[[8,40],[192,40]]]]))
    const plan=buildLive({...job,planOnly:true})
    const tile=buildLive(job)
    assert.equal(plan.centerlines.length,1)
    assert.equal(plan.centerlines[0].width,width)
    assert.equal(tile.centerlines[0].width,width)
    const {roadInfo,positions}=tile.meshes.roads
    let rail=0
    for(let i=0;i<roadInfo.length;i+=3){
      close(roadInfo[i],width,.001)
      if(roadInfo[i+2]!==3)continue
      if(width===4.36)assert.equal(roadInfo[i+1],1)
      assert.ok(Math.abs(positions[i+2]-40)>=width/2-.005)
      rail++
    }
    assert.ok(rail)
  }
})

test('a divided street has two independent painted carriageways on both sides of a z15 seam',async()=>{
  const {buildLive}=await load('workers/decode')
  const street={class:'primary',oneway:1}
  const pair=[[street,[[8,40],[192,40]]],[{...street,oneway:-1},[[8,49],[192,49]]]]
  for (const order of [pair,[...pair].reverse()])for (const side of [0,1]) {
    const job=sideJob(streets(order),side)
    const tile=buildLive(job)
    assert.deepEqual(tile.centerlines.map(l=>l.width),[7.25,7.25])
    assert.deepEqual(buildLive({...job,planOnly:true}).centerlines,tile.centerlines)
    const {roadInfo,positions}=tile.meshes.roads
    for (const z of [40,49]){
      let dashes=0
      for(let i=0;i<positions.length;i+=3)if(roadInfo[i+2]===1&&Math.abs(positions[i+2]-z)<.12){
        close(roadInfo[i],7.25)
        assert.equal(roadInfo[i+1],2)
        dashes++
      }
      assert.ok(dashes>=6,'missing internal lane guide at '+z)
    }
  }
})

test('width estimates leave a Y, a short turn pocket, same-flow lanes, links and overpasses intact',async()=>{
  const {buildLive}=await load('workers/decode')
  const street={class:'primary',oneway:1}, inbound={...street,oneway:-1}
  const link=[[8,49],[192,49]]
  for(const side of [[inbound,[[8,40],[192,51]]],[inbound,[[8,49],[43,49]]],
      [street,link],[{...inbound,brunnel:'bridge',layer:1},link],[{...inbound,ramp:1},link],
      [{...inbound,lanes:3},link],[{...inbound,width:'7.5'},link],
      [{...inbound,class:'secondary'},link],[{...inbound,name:'East Road'},link]]){
    const bytes=streets([[{...street,name:'West Road'},[[8,40],[192,40]]],side])
    const result=buildLive({...sideJob(bytes),planOnly:true})
    assert.equal(result.centerlines[0].width,13,JSON.stringify(side))
  }
})

test('the offline atlas retains Ikejiri ramp tags and distinct opposing lanes on Meiji-dori',async t=>{
  const entrance=await archivePair(t,'tokyo',-1537.61,1053.16,false)
  entrance.loadPair()
  const ramp=entrance.index.query(-1537.61,1053.16,.35).find(h=>h.line.name==='池尻入口')
  assert.ok(ramp)
  close(ramp.width,4.36,.003)
  assert.equal(ramp.line.layer,3)
  assert.equal(ramp.line.oneWay,1)

  const {departureByName}=await load('core/cities')
  const start=departureByName('meiji')
  const geo=new LocalFrame(start.lon,start.lat).toGeo(760,1206)
  const {x,z}=new LocalFrame().toLocal(geo.lon,geo.lat)
  const area=await archivePair(t,'tokyo',x,z,false)
  area.loadPair()
  const pair=area.index.query(x,z,12).filter(h=>h.line.name==='明治通り'&&h.line.layer===0)
  assert.equal(pair.length,2)
  const [a,b]=pair
  assert.ok(a.directionX*b.directionX+a.directionZ*b.directionZ<-.99)
  for(const h of pair)close(h.width,7.25,.003)
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>(a.width+b.width)/2+.7)
})

test('both native parents agree on a divided street even when their buffered traces differ in length',async()=>{
  const {buildLive}=await load('workers/decode')
  const street={class:'primary',oneway:1}
  for(const side of [0,1])for(const z of [14,58]){
    const bytes=streets([
      [street,side?[[8,z],[224,z]]:[[-24,z],[175,z]]],
      [street,side?[[221,z+10],[95,z+10]]:[[180,z+10],[-24,z+10]]],
    ])
    const job=sideJob(bytes,side)
    if(!side){job.id.x+=2;job.sourceId.x++}
    const {centerlines}=buildLive({...job,planOnly:true})
    // At a corner a third native parent could be hiding the companion.
    const width=z<40?13:7.25
    assert.deepEqual(centerlines.map(l=>l.width),[width,width])
  }
})
