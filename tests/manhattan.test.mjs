import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { PerspectiveCamera,Scene } from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {LocalFrame}=await load('core/geo')
const {DEPARTURES}=await load('core/cities')
const {blocksOf,districtOf}=await load('map/manhattan')
const {readBlocks}=await load('workers/manhattan')
const {PlotIndex}=await load('workers/plotIndex')
const {unpackDistrict}=await load('map/archive')
const {assemble}=await load('workers/assemble')
const {skylineMesh,Horizon}=await load('visuals/horizon')
const {buildBorough}=await load('visuals/borough')
const read=file=>Uint8Array.from(gunzipSync(readFileSync('src/data/'+file+'.bin'))).buffer
const surveys=['midtown','downtown'].map(id=>blocksOf(read('city/'+id)))
const frames=['new-york','brooklyn'].map(name=>{
  const {lon,lat}=DEPARTURES.find(d=>d.id===name)
  return new LocalFrame(lon,lat)
})

test('city tiles preserve elevations, eaves, stair steps, courtyards and the same corners across boundaries',()=>{
  const buildings=new Map()
  let repeats=0,roofHoles=0,walls=0
  for(const [i,blocks] of surveys.entries()){
    const frame=frames[i]
    for(const [key,bytes] of blocks){
      const id={z:15,x:key%32768,y:key>>15}
      assert.equal(districtOf(id),i?'downtown':'midtown')
      const t=frame.tileTransform(id)
      readBlocks(bytes.slice().buffer,frame.tileGroundSize(id),b=>{
        const {vertices:v,bin,top,eave,sides,plots}=b
        const a=v[0],x=t.x+a.x*t.scale,z=t.z+a.z*t.scale
        const previous=buildings.get(bin)
        if(previous){
          assert.ok(Math.hypot(x-previous.x,z-previous.z)<.045)
          assert.equal(top,previous.top)
          repeats++
          return
        }
        buildings.set(bin,{x,z,top,measured:b.measured,design:b.modelled,points:v.length,finishes:b.finishes})
        assert.ok(eave>0 && eave<=top)
        for(const plot of plots)roofHoles+=plot.length-1
        if(b.measured||b.modelled)assert.equal(Math.max(...v.map(p=>p.y)),top)
        for(let j=0;j<sides.length;j+=2){
          assert.ok(v[sides[j]].y<v[sides[j+1]].y)
          walls++
        }
      })
    }
  }
  assert.equal(buildings.size,5644)
  assert.equal([...buildings.values()].filter(b=>b.measured).length,5305)
  assert.ok(roofHoles>=5&&repeats>200&&walls>139000)
  const freedom=buildings.get(1088469)
  assert.ok(freedom.design&&Math.abs(freedom.top-541.3)<.02&&freedom.points>700)
  assert.deepEqual([...new Set(freedom.finishes)].sort(),[1,2,3,5])
  assert.equal(buildings.get(1036156).measured,true) // Chrysler
  assert.equal(buildings.get(1090825).top,427)
  assert.ok(buildings.get(1023728).points>120)
  assert.ok(!buildings.has(1015862)) // separately modelled Empire State
})

test('footprint replacement leaves the interior court and neighbouring parcels intact',()=>{
  const index=new PlotIndex(930)
  const ring=(x,z,l,w=l)=>[{x,z},{x:x+l,z},{x:x+l,z:z+w},{x,z:z+w}]
  index.add([ring(12,53,91),ring(20,70,36)])
  assert.equal(index.replaces([ring(11.23,52.4,92)]),true)
  assert.equal(index.replaces([ring(21,71,32)]),false)
  assert.equal(index.replaces([ring(101,55,20)]),false)
  index.add([ring(-34,803,40)])
  assert.equal(index.replaces([ring(0,805,6,35)]),true)
  assert.throws(()=>blocksOf(Uint8Array.of(1,1,1,1).buffer))
  assert.throws(()=>readBlocks(new Uint16Array([1,1,1,1994,3]).buffer,900,()=>{}))
})

test('the actual Times Square road graph survives a damaged optional 3D section and the good section carries all facade eras',()=>{
  const frame=frames[0],id=frame.tileAt(0,0),sourceId={z:14,x:id.x>>1,y:id.y>>1}
  const bytes=unpackDistrict(read('atlas/new-york')).get((sourceId.y<<14)+sourceId.x).slice().buffer
  const buildings=surveys[0].get(id.y*32768+id.x).slice().buffer
  const job={id,sourceId,source:'archive',size:frame.tileGroundSize(id),bytes,buildings}
  const tile=assemble(job)
  assert.ok(tile.surveyCount>900)
  const mesh=tile.meshes.buildings
  assert.ok(mesh.indices.length>200000)
  assert.ok(mesh.positions.every(Number.isFinite))
  assert.ok(mesh.indices.every(i=>i*3<mesh.positions.length))
  const ages=new Set()
  for(let i=3;i<mesh.facade.length;i+=4)ages.add(mesh.facade[i]>>>14)
  assert.equal(ages.size,4)
  const fallback=assemble({...job,buildings:buildings.slice(0,-2)})
  assert.ok(!fallback.surveyCount&&fallback.meshes.buildings.positions.length)
  assert.deepEqual(tile.centerlines,fallback.centerlines)
  // Pavement clips change with the new building outlines. The centre lines
  // and driving permissions must be identical even where a pavement narrows.
  assert.ok(fallback.meshes.roads.indices.length>10000)
  assert.equal(tile.source,'archive')
})

test('the river view shares the city download, suppresses the old WTC box, culls behind the camera and releases both buffers',async()=>{
  const old=skylineMesh('brooklyn'),frame=frames[1],abort=new AbortController()
  const tower=await buildBorough(frame,surveys[1],old.material.uniforms,abort.signal)
  const {mesh}=tower
  const pos=frame.toLocal(-74.013174,40.713009)
  assert.ok(tower.covers(pos.x,pos.z,541))
  assert.ok(!tower.covers(0,0,43))
  assert.equal(tower.blocks.length,304)
  const geometry=mesh.geometry,attr=geometry.getAttribute('position')
  assert.ok(attr.count>80000)
  assert.ok(geometry.index.array.every(i=>i<attr.count))
  const camera=new PerspectiveCamera(63,1.75,.3,2050)
  camera.position.set(0,20,0)
  camera.lookAt(pos.x,140,pos.z)
  camera.updateMatrixWorld()
  mesh.updateMatrixWorld()
  tower.prepare(camera)
  const front=geometry.drawRange.count
  assert.ok(front>130000)
  camera.lookAt(-pos.x,100,-pos.z)
  camera.updateMatrixWorld()
  tower.prepare(camera)
  assert.ok(geometry.drawRange.count<front*.02)
  let disposed=0
  for(const resource of [geometry,mesh.material])resource.addEventListener('dispose',()=>disposed++)
  tower.dispose()
  assert.equal(disposed,2)
  abort.abort()
  assert.equal(await buildBorough(frame,surveys[1],old.material.uniforms,abort.signal),undefined)
  old.dispose();old.geometry.dispose();old.material.dispose()
})

test('an asynchronous skyline cannot resurrect the previous city after teleport',async()=>{
  const scene=new Scene()
  let resolve
  const district=()=>new Promise(f=>{resolve=f})
  const horizon=new Horizon(scene,frames[1],{district})
  horizon.update('brooklyn',0,0,'night','clear')
  assert.equal(scene.children.length,1)
  const request=horizon.building
  horizon.update('',0,0,'day','clear')
  assert.ok(request.signal.aborted)
  resolve(surveys[1])
  await new Promise(r=>setTimeout(r,10))
  assert.equal(scene.children.length,0)
  horizon.dispose()
})

test('shared Brooklyn grade applies to both carriages, never to Water Street, and follows origin shifts',async()=>{
  const {RoadIndex}=await load('map/roadIndex')
  const {elevated,riseAt,crossingIn,separated}=await load('map/eastRiver')
  const {buildLive}=await load('workers/decode')
  const city=DEPARTURES.find(d=>d.id==='brooklyn')
  const frame=new LocalFrame(city.lon,city.lat)
  const home=frame.tileAt(0,0)
  const archive=unpackDistrict(read('atlas/brooklyn'))
  let update
  const index=new RoadIndex({onCenterlines(fn){update=fn;return ()=>{}}},frame)
  let lines=0
  for(let x=home.x-1;x<=home.x+1;x++)for(let y=home.y-1;y<=home.y+1;y++){
    const id={x,y,z:15},sourceId={x:x>>1,y:y>>1,z:14}
    const bytes=archive.get((sourceId.y<<14)+sourceId.x).slice().buffer
    const tile=buildLive({id,size:frame.tileGroundSize(id),bytes,source:'archive',sourceId,planOnly:true})
    for(const line of tile.centerlines)if(line.crossing){
      assert.equal(line.name,'Brooklyn Bridge')
      lines++
    }
    update({tile:id,type:'load',source:'archive',lines:tile.centerlines})
  }
  assert.ok(lines>=20)
  const hits=index.query(-11,-11,20)
  const street=hits.find(h=>h.line.name==='Water Street')
  const bridge=hits.filter(h=>h.crossing)
  assert.ok(street&&bridge.length>=2)
  for(const h of bridge){
    assert.ok(separated(h.crossing,street.crossing,h.x,h.z))
    assert.ok(elevated(h.crossing,h.x,h.z)>21)
  }
  const a=bridge[0]
  const geo=frame.toGeo(a.x,a.z)
  frame.rebaseIfNeeded(2400,-364)
  // The new reference latitude changes the metres-per-Mercator factor.
  const p=frame.toLocal(geo.lon,geo.lat)
  const b=index.resolve(a.key,p.x,p.z)
  assert.ok(Math.abs(elevated(a.crossing,a.x,a.z)-elevated(b.crossing,b.x,b.z))<.001)
  index.dispose()
  assert.equal(riseAt(-845),0)
  assert.equal(riseAt(0),29)
  assert.equal(riseAt(759),0)
  assert.ok(!crossingIn({z:15,x:10,y:11290},936))
  for(let u=-900;u<900;u++){
    assert.ok(Math.abs(riseAt(u+1)-riseAt(u))<.071)
    assert.ok(Math.abs(riseAt(u-1)+riseAt(u+1)-2*riseAt(u))<.001)
  }
})

test('time-trial tapes keep the bridge altitude and uphill pitch within the existing 12 bytes per sample',async()=>{
  const {Recorder,TapeShelf}=await load('game/shadowRun')
  const first={x:400,z:11,deck:24.2,heading:Math.PI/2,steering:0,braking:false,model:'r4'}
  const recorder=new Recorder(first)
  for(let i=1;i<=40;i++)recorder.take(i*.05,{...first,x:first.x+i,deck:first.deck+.05*i},first)
  const tape=recorder.finish('East River',[1,2])
  assert.equal(tape.data.length,25*16)
  const shelf=new TapeShelf()
  shelf.replace('East River',tape)
  const p=shelf.rival('East River',2).sample(1.55,first)
  assert.ok(Math.abs(p.y-25.75)<.002)
  assert.ok(Math.abs(Math.tan(p.pitch)-.05)<.002)
})
