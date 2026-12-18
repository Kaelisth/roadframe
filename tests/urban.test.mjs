import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'
import { Scene } from 'three'

const server = await createServer({ server:{ middlewareMode:true,hmr:false,ws:false },appType:'custom' })
after(() => server.close())
const load = name => server.ssrLoadModule('/src/'+name+'.ts')
const { LocalFrame } = await load('core/geo')
const { TileBuilder } = await load('workers/geometry')
const { readProfiles, shibuyaSurvey } = await load('workers/shibuya')
const { Scramble } = await load('workers/scramble')
const { portalFor } = await load('workers/transit')
const { label, readPlaces, StreetNames } = await load('workers/locality')
const { facingWalls } = await load('visuals/district')
const { tileBuffers } = await load('map/tileMemory')
const frame = new LocalFrame()
const id = frame.tileAt(0,0)
const size = frame.tileGroundSize(id)
const at = (x,z) => ({x,z})

test('surveyed Shibuya sections keep metres, ordered tiers, inner rings and a bounded footprint', () => {
  const models = readProfiles()
  assert.equal(models.length,643)
  assert.equal(models.reduce((n,m)=>n+m.levels.length,0),1276)
  for (const {levels} of models) {
    let y = 0
    for (const section of levels) {
      assert.ok(section.top > y && section.top <= 310)
      y = section.top
      assert.ok(section.polygons.length)
      for (const ring of section.polygons.flat()) {
        assert.ok(ring.length>=3)
        for (const p of ring) assert.ok(Math.hypot(p.x,p.z)<550)
      }
    }
  }
})

test('survey replacement is local, leaves unmapped gaps alone and shares the map plan', () => {
  const builder = new TileBuilder(size,id,true)
  const survey = shibuyaSurvey(id,size,builder)
  const pos = frame.tileTransform(id)
  const near = (x,z) => at((x-pos.x)/pos.scale,(z-pos.z)/pos.scale)
  const square = (x,z) => [[near(x-1,z-1),near(x+1,z-1),near(x+1,z+1),near(x-1,z+1)]]
  assert.equal(survey.replaces(square(0,0)),false)
  assert.equal(survey.replaces(square(-42,28)),true)
  assert.equal(survey.replaces(square(-633,-633)),false)
  assert.ok(survey.count>430)
  const data = builder.finish(id,'live')
  assert.ok(data.plan.length>7100)
  assert.deepEqual(data.meshes,{})
  const other = new LocalFrame(-122.4014,37.7913)
  assert.equal(shibuyaSurvey(other.tileAt(0,0),size,builder),undefined)
})

test('the five scramble walks and measured islands share asphalt, without creating new public ways', () => {
  const builder = new TileBuilder(size,id)
  const square = Scramble.forTile(id,size)
  const centre = square.at(0,0)
  square.road(builder,[square.at(-40,-6),square.at(14,1)],{class:'tertiary',width:8})
  square.road(builder,[square.at(-40,-6),square.at(14,1)],{class:'tertiary',width:8,layer:1,bridge:true})
  builder.plaza(square)
  const { meshes, centerlines } = builder.finish(id,'live')
  assert.deepEqual(Object.keys(meshes),['roads'])
  assert.equal(centerlines.length,2)
  assert.deepEqual(centerlines.map(l=>l.width),[13.4,8])
  assert.ok(centre.x>0 && centre.z>0)
  const info = meshes.roads.roadInfo
  assert.ok(info.filter((v,i)=>i%3===2 && v===1).length >= 4*100)
  assert.ok(meshes.roads.positions.every(Number.isFinite))
})

test('transportation_name uses metric parallelism and layer instead of trusting feature ids or winding', () => {
  const names = new StreetNames()
  names.add([at(26,11),at(26,79)],{class:'minor',name:'Crossing'},120)
  names.add([at(1,20),at(92,20)],{class:'minor',name:'Bridge',layer:1},120)
  names.add([at(99,20.4),at(1,20.4)],{class:'minor',name:'道玄坂',name_en:'Dogen-zaka'},120)
  const road = {points:Float32Array.of(4,20,47,20,98,20),roadClass:'minor',layer:0}
  names.assign(road)
  assert.equal(road.name,'道玄坂')
  assert.equal(road.nameEn,'Dogen-zaka')
  assert.equal(label({name:'Foo\u202e \0 bar'}).name,'Foo bar')
  const far = {...road,name:'',points:Float32Array.of(0,35,77,35)}
  names.assign(far)
  assert.equal(far.name,'')
})

test('point labels are half-open, de-duplicated and bounded per sector', () => {
  const tags = { name:'metro',subclass:'subway_entrance' }
  const points = [[2,4,tags],[4,3,tags],[99,34,tags],[100,55,tags],[7,9,{...tags,access:'private'}]]
  for(let i=0;i<60;i++) points.push([7,8,{class:'cafe',name:'Coffee '+i}])
  const layer = {length:points.length,feature(i) {
    const [x,z,properties]=points[i]
    return {type:1,properties,loadGeometry:()=>[[{x,z}]]}
  }}
  const places = readPlaces(layer,p=>p,100)
  assert.equal(places.filter(p=>p.kind==='metro').length,2)
  assert.equal(places.filter(p=>p.kind==='cafe').length,2)
})

test('an OSM entrance orients a real station shell instead of a fake retail wall', () => {
  const ring=[at(11,21),at(19,21),at(19,25),at(11,25)]
  const p=portalFor(ring,[{name:'Central Station',kind:'metro',x:19,z:23}],80)
  assert.ok(p.tx>.99 && p.width===4)
  assert.equal(portalFor(ring,[{x:40,z:20}],80),undefined)
  const builder=new TileBuilder(80)
  builder.portal(p,[ring])
  const data=builder.finish(id,'live')
  assert.ok(data.meshes.buildings.indices.length>=252)
  assert.equal(data.meshes.buildings.wallStarts,undefined)
})

test('detail frames retain the original wall origin after clipping, with no duplicated transfer buffers', () => {
  const builder=new TileBuilder(100)
  builder.building([[at(-12,20),at(40,20),at(40,55),at(-12,55)]],23,0,0xffffff,140)
  const data=builder.finish(id,'live')
  const walls=[]
  facingWalls(data.meshes.buildings,{x:11,z:15,scale:1},27,20,walls)
  const wall=walls.find(w=>w.nz<-.99)
  assert.equal(wall.length,52)
  assert.equal(wall.seed,50)
  assert.ok(Math.abs(wall.x-51)<.01)
  assert.ok(Math.abs(wall.z-35)<.01)
  const list=tileBuffers(data)
  assert.equal(list.length,new Set(list).size)
  assert.ok(list.includes(data.meshes.buildings.wallStarts.buffer))
})

test('bounded shared frame batch releases all private GPU owners on disposal',async () => {
  const restore = globalThis.document
  globalThis.document = {createElement:()=>({getContext:()=>({})})}
  try {
    const { DetailKit } = await load('visuals/detailKit')
    const scene = new Scene()
    const k=new DetailKit(scene,{apply(){}})
    k.begin()
    k.frame(7,10,1,0)
    for(let i=0;i<4500;i++) k.box(1,4,2,1,.5,.4,0xff703a)
    k.commit()
    assert.equal(k.available,0)
    assert.deepEqual(Array.from(k.mesh.instanceMatrix.array.slice(12,16)),[9,4,9,1])
    const owners=[k.mesh,k.mesh.geometry,k.mesh.material,k.signs.texture,k.mesh.customDepthMaterial]
    let n=0
    for (const owner of owners) owner.addEventListener('dispose',()=>n++)
    k.dispose()
    assert.equal(n,owners.length)
    assert.equal(scene.children.length,0)
  } finally {
    if (restore) globalThis.document=restore
    else delete globalThis.document
  }
})

test('thirteen shop elevations retain the PLATEAU edges, floor counts and tint records without identifying unrelated buildings',async()=>{
  const { hasShowcase }=await load('map/scrambleFronts')
  const { default:fronts }=await server.ssrLoadModule('/src/data/shibuya-fronts.json')
  const sites=readProfiles().filter(b=>{
    const p=b.levels[0].polygons[0][0][0]
    return hasShowcase(b.phase,p.x,p.z)
  })
  assert.equal(sites.length,5)
  assert.equal(Object.keys(fronts).length,13)
  const same=(p,x,z)=>Math.hypot(p.x-x,p.z-z)<.01
  for(const {edge:[x,z,X,Z],height,tones} of Object.values(fronts)) {
    assert.ok([4,7,8,9].includes(tones.length))
    assert.ok(tones.every(t=>/^[a-f0-9]{6}$/.test(t)))
    assert.ok(sites.some(({levels})=>levels.some(({top,polygons})=>{
      const loop=polygons[0][0]
      return Math.abs(top-height)<.05 && loop.some((p,i)=>same(p,X,Z) && same(loop[(i+1)%loop.length],x,z))
    })),[x,z,X,Z].join(','))
  }
  assert.equal(hasShowcase(103,470,382),false)
})

test('crossing arcade batches fast and high details, rotates rigid folded wings and releases every render resource',async()=>{
  const restore=globalThis.document
  const gradient={addColorStop(){}}
  const drawing=new Proxy({createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)})},
    {get:(obj,key)=>obj[key]??(()=>gradient)})
  globalThis.document={createElement:()=>({getContext:()=>drawing})}
  try {
    const { hachikoShops }=await load('visuals/hachikoShops')
    const scene=new Scene(),block=hachikoShops(),owners=new Set()
    scene.add(block.root)
    block.update(0,0,false,true,0,0)
    assert.ok(block.field.shops.length>54)
    const meshes=[]
    block.root.traverse(o=>{
      if(!o.isMesh)return
      meshes.push(o)
      for(const v of [o.geometry,o.material,o.customDepthMaterial,o.material.map,o.isInstancedMesh?o:null])
        if(v)owners.add(v)
      for(const a of Object.values(o.geometry.attributes))assert.ok(a.array.every(Number.isFinite))
      if(o.isInstancedMesh)assert.ok(o.instanceMatrix.array.every(Number.isFinite))
    })
    // Eight arcade batches plus four tree batches, two elevated walk
    // batches and one set of highway signs. Survey tiles load separately.
    assert.equal(meshes.length,15)
    assert.ok(meshes.some(m=>m.name==='Route 3 · overhead safety boards'))
    assert.equal(meshes.filter(m=>m.material.name==='Plane, lime and cherry · measured canopy').length,4)
    assert.equal(block.root.getObjectByName('Behind the arcade windows').children.length,4)
    const interior=block.root.getObjectByName('Behind the arcade windows')
    const crane=block.root.getObjectByName('Sora · folded crane')
    assert.ok(interior.visible)
    const pts=crane.geometry.attributes.position
    const edges=()=>Array.from({length:pts.count},(_,i)=>{
      const j=i%3===2?i-2:i+1
      return Math.hypot(pts.getX(i)-pts.getX(j),pts.getY(i)-pts.getY(j),pts.getZ(i)-pts.getZ(j))
    })
    const before=edges(),initial=pts.array.slice()
    const { GroundLight }=await load('visuals/groundLight')
    const light=new GroundLight(),patina=block.field.patina
    assert.equal(light.setField(block.field),true)
    assert.equal(light.patina.value,patina)
    const chart=light.wearArea.clone()
    assert.ok(chart.z>0 && chart.w>0)
    block.root.position.set(-2125,0,53)
    block.root.scale.set(.96,1,.96)
    assert.equal(light.setField(block.field),false)
    assert.ok(Math.abs(light.wearArea.z*.96-chart.z)<1e-8)
    assert.ok(Math.abs(light.wearArea.x+2125-.96*chart.x)<1e-8)
    let released=0
    patina.addEventListener('dispose',()=>released++)
    block.update(.58,1,false,false,0,0)
    assert.equal(released,1)
    light.setField(block.field)
    assert.equal(light.patina.value,null)
    assert.equal(light.wearArea.z,0)
    light.dispose()
    assert.ok(!interior.visible)
    assert.ok(edges().every((edge,i)=>Math.abs(edge-before[i])<2e-6))
    assert.notDeepEqual(pts.array,initial)
    block.update(.5,1,false,true,247,0)
    assert.ok(!interior.visible)
    block.update(.1,.8,true,true,0,0)
    assert.notEqual(block.field.patina,patina)
    owners.add(block.field.patina)
    for(const owner of owners)owner.addEventListener('dispose',()=>assert.ok(owners.delete(owner)))
    block.dispose()
    assert.equal(owners.size,0)
    assert.equal(scene.children.length,0)
  } finally {
    if(restore)globalThis.document=restore
    else delete globalThis.document
  }
})

test('maintenance covers keep a full radius inside the plaza away from all five crossings',async()=>{
  const { covers }=await load('visuals/crossingWear')
  const { casting }=await load('visuals/ironwork')
  const { zebraPaths }=await load('map/square')
  const { Sections }=await load('workers/sections')
  const { readFileSync }=await import('node:fs')
  const bytes=readFileSync(new URL('../src/data/crossing.bin',import.meta.url))
  const ring=new Sections('data:;base64,'+bytes.toString('base64')).polygons()[0][0]
  const g=casting()
  g.computeBoundingBox()
  assert.ok(g.index.count>2000)
  assert.ok(g.boundingBox.min.y<.331 && g.boundingBox.max.y<.362)
  for(const [x,z] of covers) {
    let inside=false
    for(const [i,a] of ring.entries()){
      const b=ring[(i+1)%ring.length],u=b.x-a.x,v=b.z-a.z
      if((a.z>z)!==(b.z>z) && x<a.x+u*(z-a.z)/v)inside=!inside
      const t=Math.max(0,Math.min(1,((x-a.x)*u+(z-a.z)*v)/(u*u+v*v)))
      assert.ok(Math.hypot(x-a.x-u*t,z-a.z-v*t)>.402)
    }
    assert.ok(inside)
    for(const [a,b,c,d,w] of zebraPaths){
      const u=c-a,v=d-b
      const t=Math.max(0,Math.min(1,((x-a)*u+(z-b)*v)/(u*u+v*v)))
      assert.ok(Math.hypot(x-a-u*t,z-b-v*t)>w/2+.41,[x,z,a,b].join(','))
    }
  }
  g.dispose()
})
