import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { PerspectiveCamera } from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {LocalFrame}=await load('core/geo')
const {departureByName}=await load('core/cities')
const {blocksOf,districtOf}=await load('map/manhattan')
const {bayBuildings}=await load('workers/bayBlocks')
const {unpackDistrict}=await load('map/archive')
const {assemble}=await load('workers/assemble')
const {reuseVertices}=await load('workers/vertexReuse')
const {skylineMesh}=await load('visuals/horizon')
const {buildBorough}=await load('visuals/borough')
const {Grade}=await load('map/grade')
const read=file=>Uint8Array.from(gunzipSync(readFileSync('src/data/'+file+'.bin'))).buffer
const store=blocksOf(read('city/downtown-sf'))
const atlas=unpackDistrict(read('atlas/san-francisco'))
const survey=new LocalFrame(-122.4014,37.7913)
function chart(id) {
  const sourceId={z:14,x:id.x>>1,y:id.y>>1}
  return {id,sourceId,size:survey.tileGroundSize(id),source:'archive',
    bytes:atlas.get((sourceId.y<<14)+sourceId.x)?.slice().buffer,
    buildings:store.get(id.y*32768+id.x)?.slice().buffer}
}

test('Bay survey preserves returns, multi-wing terraces, common roof levels and exact ownership across cuts',()=>{
  const parcels=new Map()
  let duplicates=0,monuments=0
  for(const [key,packet] of store){
    const id={x:key%32768,y:key>>15,z:15}
    assert.equal(districtOf(id),'bay')
    const t=survey.tileTransform(id)
    for(const b of bayBuildings(packet.slice().buffer,survey.tileGroundSize(id))){
      assert.ok(b.levels.length&&b.levels[0].bottom===0)
      for(const level of b.levels){
        assert.ok(level.top>level.bottom&&level.top<=b.height)
        for(const loop of level.rings)assert.ok(loop.length>=3)
      }
      const p=b.levels[0].rings[0][0]
      const x=t.x+p.x*t.scale,z=t.z+p.z*t.scale
      const old=parcels.get(b.id)
      if(old){
        duplicates++
        assert.ok(Math.hypot(old.x-x,old.z-z)<.05)
        assert.equal(b.height+b.datum,old.height+old.datum)
      }else{
        if(b.style&32)monuments++
        parcels.set(b.id,{x,z,...b})
      }
    }
  }
  assert.ok(duplicates>100)
  assert.equal(parcels.size,7329)
  assert.equal(monuments,5)
  const lots=[...parcels.values()]
  assert.equal(lots.filter(b=>b.levels.length>1).length,2050)
  assert.equal(lots.filter(b=>b.storeys>0).length,5362)
  const tower=parcels.get(200506)
  assert.equal(tower.storeys,61)
  assert.ok(Math.abs(tower.height-326.14)<.1)
  assert.equal(tower.year,2017)
  assert.equal(parcels.get(200585).year,1898)
  assert.equal(parcels.get(200281).year,0) // 555 California lacks an inventory year.
  assert.throws(()=>Array.from(bayBuildings(new Uint16Array([1,2]).buffer,900)))
})

test('USGS ground and the expanded archive cover all nine cells at each Bay departure',()=>{
  const ground=Grade.at(survey)
  assert.equal(ground.step,20)
  assert.ok(Math.abs(ground.elevation(0,0)-7.4375)<1e-8)
  assert.ok(ground.elevation(-780,-67)>81)
  for(const key of ['san-francisco','nob-hill','hyde','embarcadero']){
    const {lon,lat}=departureByName(key),f=new LocalFrame(lon,lat),tile=f.tileAt(0,0)
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const p=chart({x:tile.x+i,y:tile.y+j,z:15})
      assert.ok(p.bytes?.byteLength,key+' '+i+','+j)
    }
    const local=survey.toLocal(lon,lat)
    assert.ok(Math.abs(ground.elevation(local.x,local.z)-Grade.at(f).elevation(0,0))<1e-6)
  }
})

test('the surveyed financial district keeps the same public roads as the unmodified OSM tile',()=>{
  const job=chart(survey.tileAt(0,0))
  const good=assemble(job)
  const recovered=assemble({...job,buildings:job.buildings.slice(0,-4)})
  assert.ok(good.surveyCount>900)
  assert.ok(!recovered.surveyCount)
  assert.deepEqual(good.centerlines,recovered.centerlines)
  const m=good.meshes.buildings
  assert.ok(m.wallStarts.length===m.footings.length)
  assert.ok(m.wallStarts.some(j=>m.uvs[2*j]<-8192))
  for(const j of m.wallStarts){
    assert.equal(m.positions[j*3],m.positions[j*3+3])
    assert.ok(m.positions[j*3+4]>m.positions[j*3+1])
    assert.equal(m.facade[j*4+3],m.facade[j*4+15])
  }
  for(const o of Object.values(good.meshes)){
    assert.ok(o.positions.every(Number.isFinite))
    assert.ok(o.indices.every(i=>i*3<o.positions.length))
  }
})

test('welding preserves every normal, colour, texture, profile seam and protected wall run',()=>{
  const n=600,geo={positions:new Float32Array(n*3),facade:new Uint16Array(n*4),
    normals:new Int8Array(n*3),colors:new Uint8Array(n*3),uvs:new Float32Array(n*2),
    wallStarts:Uint32Array.of(30,34),indices:Uint32Array.from({length:n},(_,i)=>i)}
  for(let i=0;i<n;i++){
    geo.positions[i*3]=i%7
    geo.uvs[i*2]=i%5
    geo.facade[i*4]=i%3
    geo.colors[3*i]=i===1||i===17?127:170
    geo.normals[i*3+1]=i===11?-127:127
  }
  const clone=structuredClone(geo)
  reuseVertices(geo)
  assert.ok(geo.positions.length<clone.positions.length/3)
  for(const [field,len] of [['positions',3],['facade',4],['normals',3],['colors',3],['uvs',2]]){
    for(let i=0;i<n;i++)for(let k=0;k<len;k++){
      assert.equal(geo[field][geo.indices[i]*len+k],clone[field][len*i+k])
    }
  }
  for(const [i,start] of geo.wallStarts.entries())for(let n=0;n<4;n++)
    assert.equal(geo.indices[clone.wallStarts[i]+n],start+n)
})

test('millimetre road packing leaves signed crosswalk tags intact and rejects overflow',()=>{
  for(let kind=-2;kind<=4;kind++)for(const lane of [-2,0,1,7,15]){
    const m={positions:new Float32Array(3),roadInfo:Float32Array.of(13.8243,lane,kind)}
    reuseVertices(m)
    assert.ok(m.roadInfo instanceof Uint16Array)
    const [width,tag]=m.roadInfo
    assert.equal(width,13824)
    assert.equal(tag%64-8,lane)
    assert.equal(Math.floor(tag/64)-4,kind)
  }
  const wide={positions:new Float32Array(3),roadInfo:Float32Array.of(91,0,-1)}
  reuseVertices(wide)
  assert.ok(wide.roadInfo instanceof Float32Array)
})

test('one cancellable Bay skyline uses the same measured towers and releases its buffers',async()=>{
  const original=skylineMesh('san-francisco')
  const u=original.material.uniforms,ctrl=new AbortController()
  const city=await buildBorough(survey,store,u,ctrl.signal,true)
  assert.ok(city.covers(395.8,168.3,326))
  assert.ok(city.covers(702,-472,74))
  assert.equal(city.blocks.length,681)
  let released=0
  for(const o of [city.mesh.geometry,city.mesh.material])o.addEventListener('dispose',()=>released++)
  const c=new PerspectiveCamera(44,1.4,.1,2000)
  c.position.set(603,32,-102)
  c.lookAt(-100,80,-201)
  c.updateMatrixWorld()
  city.prepare(c)
  const geo=city.mesh.geometry
  assert.ok(geo.drawRange.count>0&&geo.drawRange.count<geo.index.count)
  assert.ok(geo.index.array.every(i=>i<geo.attributes.position.count))
  ctrl.abort()
  assert.equal(await buildBorough(survey,store,u,ctrl.signal,true),undefined)
  city.dispose()
  assert.equal(released,2)
  original.geometry.dispose()
  original.material.dispose()
  original.dispose()
})
