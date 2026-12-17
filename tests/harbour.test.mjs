import { probe } from './visibility.mjs'
import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'
import { Group,PerspectiveCamera,Vector3,Mesh,MeshLambertMaterial,Scene } from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=path=>server.ssrLoadModule('/src/'+path+'.ts')
const {circuit,overlook,chart,marina,tunnelEntry,tunnelExit,datum}=await load('map/harbour')
const {departureByName}=await load('core/cities')
const {Grade}=await load('map/grade')
const {LocalFrame}=await load('core/geo')
const {CameraRig}=await load('core/cameraRig')
const {bayTerrain}=await load('visuals/bayBasin')
const {temporaryWorks}=await load('visuals/harbour/course')
const {blocksIn,buildTown}=await load('visuals/harbour/blocks')
const {treesIn,vegetation}=await load('visuals/harbour/garden')
const {waterlines,fleet}=await load('visuals/harbour/flotilla')
const {pageMesh,pageFittings}=await load('visuals/pages')
const {circuitTile}=await load('workers/circuit')
const {RoadIndex}=await load('map/roadIndex')
const {qualifying,stint,lapReadout}=await load('game/laps')
const {gates}=await load('game/itinerary')
const {unpackDistrict,atlasRadius,firstRow,lastColumn}=await load('map/archive')
const bytes=file=>Uint8Array.from(gunzipSync(readFileSync('src/data/atlas/'+file+'.bin'))).buffer
const read=file=>bytes('harbour/'+file)
const origin=()=>new LocalFrame(marina.lon,marina.lat)
const close=(x,y,e=.01)=>assert.ok(Math.abs(x-y)<=e,`${x} != ${y}`)

test('Monaco · the open street departure remains independent of race-day closures',()=>{
  const town=departureByName('monte-carlo')
  assert.equal(departureByName('monaco').circuit,'monaco')
  assert.equal(town.countryCode,'MC')
  assert.ok(!town.circuit)
  assert.equal(unpackDistrict(bytes('monaco')).size,4)
  const reference=circuit()
  assert.equal(reference.rows.length,2048)
  close(reference.length,3308.413,.005)
  const frame=origin()
  const start=reference.at(0),centre=reference.at(reference.length*3)
  close(start.x,0);close(centre.z,0)
  let emit
  const index=new RoadIndex({onCenterlines(fn){emit=fn;return ()=>{}}},frame)
  const tile=frame.tileAt(0,0)
  const street=new LocalFrame(town.lon,town.lat).tileAt(0,0)
  for(const start of [tile,street]){
    assert.ok(start.x-1>=tile.x-atlasRadius('monaco')&&start.x+1<=tile.x+lastColumn('monaco'))
    assert.ok(start.y-1>=tile.y+firstRow('monaco')&&start.y+1<=tile.y+atlasRadius('monaco'))
  }
  const tiles=[]
  for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
    const id={x:tile.x+i,y:tile.y+j,z:15},size=frame.tileGroundSize(id)
    const t=circuitTile({id,size,requestId:0})
    const line=circuitTile({id,size,planOnly:true,requestId:1})
    assert.deepEqual(t.centerlines,line.centerlines)
    assert.deepEqual(line.meshes,{})
    for(const road of t.centerlines){
      assert.equal(road.oneWay,1)
      assert.ok(road.width>8&&road.width<13)
      assert.match(road.id,/^MC\/\d+$/)
    }
    if(t.centerlines.length)tiles.push(t)
  }
  const add=t=>emit({type:'load',tile:t.id,lines:t.centerlines,source:'archive'})
  tiles.slice(1).reverse().forEach(add)
  assert.equal(qualifying(index.query(0,0,1800)),undefined)
  add(tiles[0])
  const round=qualifying(index.query(0,0,1800))
  assert.ok(round)
  close(round.length,reference.length,.073)
  for(const n of [1,3,5]){
    const trip=stint(round,n)
    const route=trip.legs[0].route
    assert.equal(route.lap.count,n)
    assert.equal(gates(route).length,16*n)
    assert.equal(route.controls.length,16*n-1)
    assert.ok(route.path.every((p,i,a)=>!i||p.s>a[i-1].s))
    close(trip.length,n*round.length)
  }
  emit({type:'unload',tile:tiles[0].id})
  assert.equal(qualifying(index.query(0,0,1800)),undefined)
  index.dispose()
})

test('Monaco · every car camera fits under the hotel without a bridge chart',()=>{
  const camera=new PerspectiveCamera(49,1.4,.35,2600),rig=new CameraRig(camera),frame=origin()
  rig.grade=Grade.circuit(frame)
  for(const mode of ['chase','tiltshift','cockpit']){
    rig.setMode(mode)
    for(const s of [1490,tunnelEntry,1539,1650,1704,1784,1840,tunnelExit,1891]){
      const at=circuit().at(s,3.5)
      const car=new Vector3(at.x,at.y,at.z)
      for(let i=0;i<3;i++){
        rig.follow(car,Math.atan2(at.tx,-at.tz),.05,i===0,0,-1,at.width)
        if(i===0)rig.orbit(1.24,.77)
        if(s>1500&&s<1870){
          const gap=camera.position.y-car.y
          assert.ok(gap>.37&&gap<5,mode+' '+gap+' at '+s)
          if(mode!=='cockpit')assert.ok(rig.grade.lap.near(camera.position.x,camera.position.z).distance<5.83)
        }
      }
      const shelter=rig.grade.lap.exposure(car).shelter
      if(s>1535&&s<1845)assert.equal(shelter,1)
      if(s<1500||s>1875)assert.equal(shelter,0)
    }
  }
  const moved=new LocalFrame(marina.lon+.019,marina.lat-.024)
  const g=Grade.circuit(moved),c=chart(moved)
  for(const s of [0,184,924,1252,1513,1687,2939,3286]){
    const a=circuit().at(s,2.23)
    close(g.elevation(c.x+c.scale*a.x,c.z+c.scale*a.z)+datum,a.y,.013)
  }
})

function checkGeometry(g){
  const position=g.getAttribute('position')
  assert.ok(position.count>128)
  assert.equal(g.index.count%3,0)
  for(const a of Object.values(g.attributes)){
    assert.equal(a.count,position.count)
    assert.ok(a.array.every(Number.isFinite))
  }
  assert.ok(g.index.array.every(i=>i<position.count))
}

test('Monaco · port, stands, street fabric and garden batches use complete metric survey records',()=>{
  const plots=read('blocks')
  const houses=[...blocksIn(plots)]
  assert.ok(houses.length>=3900)
  assert.ok(houses.some(p=>p.holes.length>=4))
  assert.ok(houses.filter(p=>p.extension).length>=30)
  for(let k=1;k<=8;k++)assert.ok(houses.some(p=>p.place===k))
  const {city,detail}=buildTown(plots)
  const garden=treesIn(read('jardins'))
  assert.ok(garden.length>=1900&&garden.filter(p=>p.family===0).length>110)
  assert.ok(garden.every(t=>t.distance>8.4))
  const berths=waterlines(read('berths'))
  assert.equal(berths.piers.length,25)
  assert.equal(berths.berths.length,196)
  assert.ok(berths.berths.every(t=>t.length>4&&t.length>t.beam&&t.beam>0))
  const {b,fences,crowd}=temporaryWorks()
  assert.ok(crowd.population>3800)
  let total=0
  const trees=vegetation(garden),works=b.geometry(),barriers=fences.geometry()
  for(const g of [city,detail,works,barriers,trees,fleet(berths)]){
    if([city,detail,works,barriers,trees].includes(g))testClearance(g,g===city||g===detail)
    checkGeometry(g)
    total+=g.index.count/3
    g.dispose()
  }
  assert.ok(total<535000)
  assert.throws(()=>waterlines(read('berths').slice(0,-2)))
  assert.throws(()=>[...blocksIn(plots.slice(0,-1))])
  const root=new Group()
  crowd.join(root,{value:1},{value:0})
  crowd.update('night','clear',true)
  const mesh=root.children[0]
  let clean=0
  for(const o of [mesh.geometry,mesh.material])o.addEventListener('dispose',()=>clean++)
  crowd.prepareView(new PerspectiveCamera(58,1.41,.27,2200))
  assert.ok(mesh.geometry.instanceCount>0&&mesh.geometry.instanceCount<=1664)
  crowd.dispose()
  assert.equal(clean,2)
  assert.equal(root.children.length,0)
})

test('Monaco · clipped triangle pages follow the active camera and reuse a single GPU index',()=>{
  const g=bayTerrain(read('coast'))
  testClearance(g,true)
  checkGeometry(g)
  const material=new MeshLambertMaterial(),mesh=new Mesh(g,material),scene=new Scene()
  scene.add(mesh)
  pageMesh(mesh,113,Infinity,Infinity,true)
  const camera=new PerspectiveCamera(48,1.47,.35,2600)
  const index=g.index,seen=[]
  for(const x of [100,-100,100]){
    camera.position.set(371,41,25)
    camera.lookAt(371+x,9,-67)
    camera.updateMatrixWorld()
    mesh.onBeforeRender(null,scene,camera)
    assert.ok(g.drawRange.count<g.index.count*.9&&g.drawRange.count>850)
    assert.equal(index,g.index)
    seen.push(g.drawRange.count)
  }
  assert.equal(seen[0],seen[2])
  assert.notEqual(seen[0],seen[1])
  g.dispose();material.dispose()
})

function testClearance(geometry,sky=false){
  const ray=probe(geometry)
  const track=circuit()
  for(const row of track.rows){
    const {s,width}=row
    const look=sky&&(s<1474||s>1895)?overlook(s):null
    for(const side of [-1,-.68,-.32,0,.32,.68,1]){
      const p=track.at(s,(width*.5-.08)*side)
      if(ray(p.x,p.y+.018,p.z,0,4.12,0))assert.fail(`Track intruder at ${s} / ${side}`)
      if(!look)continue
      const q=track.at(s,(width*.5-.86)*side)
      if(ray(q.x,q.y+.72,q.z,look.dx,look.h-.72,look.dz))assert.fail(`Miniature obscured at ${s} / ${side}`)
    }
  }
}

test('Monaco · worker output transfers once and material pages stay aligned across views',async()=>{
  const {make,buffers,unpack}=await load('visuals/harbour/fabrication')
  const {Structure}=await load('visuals/structure')
  const {Crowd}=await load('visuals/harbour/spectators')
  for(const part of ['stands','blocks','coast','marina','trees']){
    const name={blocks:'blocks',coast:'coast',marina:'berths',trees:'jardins'}[part]
    const packet=make({part,bytes:name?read(name):undefined})
    const transfer=buffers(packet)
    const assembly=unpack(structuredClone(packet,{transfer}))
    assert.ok(transfer.every(a=>!a.byteLength))
    for(const g of assembly.meshes){
      const count=g.index.count
      assert.ok(count>3000)
      assert.ok(g.index.array.every(i=>i<g.attributes.position.count))
      g.dispose()
    }
    if(part!=='stands')continue
    assert.ok(Crowd.seats(assembly.seats).population>3800)
    const group=new Group(),steel=Structure.components(assembly.components).join(group,true)
    const camera=new PerspectiveCamera(53,1.62,.31,1500)
    assert.equal(steel.batches.length,2)
    for(const mesh of steel.batches){
      const count=mesh.count,cut=pageFittings(mesh)
      const sizes=[],first=[]
      for(const [direction,fine] of [[-1,true],[1,false],[-1,true]]){
        camera.position.set(2,4,0)
        camera.lookAt(0,4,direction*22)
        camera.updateMatrixWorld()
        cut(camera,fine)
        assert.ok(mesh.count>=0&&mesh.count<count)
        sizes.push(mesh.count)
        const xyz=Array.from(mesh.instanceMatrix.array.slice(12,15))
        first.push([...xyz,...mesh.instanceColor.array.slice(0,3),...mesh.geometry.attributes.lampAndStone.array.slice(0,2)])
      }
      assert.equal(sizes[0],sizes[2])
      assert.deepEqual(first[0],first[2])
    }
    steel.dispose()
    assert.equal(group.children.length,0)
  }
})

test('Monaco · lap seconds are differences of full timing lines and reset over the line',()=>{
  const stage={leg:{route:{lap:{gates:16,length:3308.413,count:3}}},
    guide:{cursor:2213},splits:[],elapsed:94}
  assert.equal(lapReadout(stage).sector,3)
  stage.guide.cursor=3308.5
  stage.splits=Array.from({length:16},(_,i)=>9*(i+1))
  stage.elapsed=144.1
  const next=lapReadout(stage)
  close(next.seconds,.1)
  assert.equal(next.best,144)
  assert.equal(next.num,2)
  assert.equal(next.sector,1)
  stage.elapsed=424
  stage.guide.cursor=9925.239
  stage.splits.push(...Array.from({length:16},(_,i)=>144+8*(i+1)),...Array.from({length:16},(_,i)=>272+9.5*(i+1)))
  stage.result={seconds:424}
  const done=lapReadout(stage)
  assert.deepEqual(done.times,[144,128,152])
  assert.equal(done.best,128)
  assert.equal(done.num,3)
  assert.equal(done.seconds,152)
})
