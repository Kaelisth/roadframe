import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { BufferGeometry, Group, PerspectiveCamera, Scene, Vector3 } from 'three'
import { createServer } from 'vite'

const server = await createServer({server:{middlewareMode:true, hmr:false, ws:false}, appType:'custom'})
after(() => server.close())
const load = module => server.ssrLoadModule('/src/' + module + '.ts')
const { partitionMesh } = await load('workers/blocks')
const { BlockWindow, StreetView } = await load('map/visibility')
const { TileBuilder } = await load('workers/geometry')
const { clearRuns } = await load('workers/markings')
const { CameraRig } = await load('core/cameraRig')
const { pixelRatio, ResolutionBudget } = await load('visuals/quality')
const { StreetMirror } = await load('visuals/streetMirror')
const { Sightline } = await load('visuals/sightline')
const { initialLanguage, translate } = await load('ui/language')

test('street blocks preserve whole triangles and their true extents across buffered tile cuts', () => {
  const mesh = {
    positions:Float32Array.of(-90,0,-1, -92,0,-2, -90,0,-4, 200,0,321, 240,3,330, 245,9,332, 1100,1,1090),
    indices:Uint32Array.from(Array.from({length:155},()=>[3,4,5, 6,5,3, 0,1,2]).flat()),
  }
  const original = mesh.indices.slice()
  const triples = a => Array.from({length:a.length/3},(_,i)=>a.slice(i*3,i*3+3).join(',')).sort()
  partitionMesh(mesh, 850)
  assert.deepEqual(triples(mesh.indices),triples(original))
  let n = 0
  for (let i=0;i<mesh.blocks.length;i+=6) {
    const [x,z,X,Z,start,count] = mesh.blocks.subarray(i,i+6)
    assert.equal(start,n)
    assert.equal(count%3,0)
    for (const index of mesh.indices.subarray(start,start+count)) {
      assert.ok(mesh.positions[index*3] >= x && mesh.positions[index*3] <= X)
      assert.ok(mesh.positions[index*3+2] >= z && mesh.positions[index*3+2] <= Z)
    }
    n += count
  }
  assert.equal(n,original.length)
})

test('visibility reuses the GPU index buffer, has stable rebase coordinates and no stale culled triangles', () => {
  const geometry = new BufferGeometry()
  const raw = Uint32Array.of(1,2,3, 4,5,6, 7,8,9)
  const blocks = new BlockWindow(geometry, raw, Float32Array.of(
    4,-150,6,-148,0,3, 2,540,8,545,3,3, 1,162,7,165,6,3,
  ))
  const view = new StreetView(), root = new Group(), camera = new PerspectiveCamera(55,1,.1,1400)
  camera.position.set(100,3,200)
  camera.lookAt(100,3,0)
  root.position.set(100,0,200)
  root.scale.setScalar(1.002)
  const refresh = () => {
    view.update(camera,.006)
    view.inTile(root)
    blocks.update(view)
    return Array.from(geometry.index.array.subarray(0, geometry.drawRange.count))
  }
  assert.deepEqual(refresh(),[1,2,3])
  const { index } = geometry
  const revision = index.version
  root.position.x -= 2011
  camera.position.x -= 2011
  assert.deepEqual(refresh(),[1,2,3])
  assert.equal(index.version, revision)
  camera.lookAt(camera.position.x,3,500)
  assert.deepEqual(refresh(),[7,8,9])
  assert.ok(view.includes(0,-47,5,Infinity,true)) // Nearby casters still shadow the road.
  assert.equal(view.includes(0,-47,5,Infinity,false),false)
  camera.position.z = 1720
  assert.deepEqual(refresh(),[])
  camera.position.y = 4000
  assert.deepEqual(refresh(),Array.from(raw))
  assert.equal(geometry.index,index)
  geometry.dispose()
})

test('crossings need a same-height junction with sufficient unobstructed space on both sides', () => {
  assert.deepEqual(clearRuns([[0,.3],[.5,1]],[[.2,.4],[.7,.9]]),[[.2,.3],[.7,.9]])
  function block(layer) {
    const builder = new TileBuilder(260)
    const road = {class:'primary',width:13,lanes:4}
    builder.road([{x:0,z:130},{x:260,z:130}],road)
    builder.road([{x:130,z:0},{x:130,z:260}],{...road,layer,bridge:layer!==0})
    return builder.finish({z:15,x:4,y:1},'live')
  }
  const flat = block(0), raised = block(1)
  assert.ok(flat.furniture.crossings.length >= 8)
  assert.equal(raised.furniture.crossings.length,0)
  assert.ok(flat.meshes.roads.roadInfo.some((v,i)=>i%3===2 && v===1))
  assert.deepEqual(block(0).furniture,flat.furniture)
  assert.equal(flat.centerlines.length,2)
})

test('adaptive quality ignores hitches, steps down on sustained load, then restores the parked view', () => {
  const budget = new ResolutionBudget()
  const feed = (frames,ms,moving=true) => { for(let i=0;i<frames;i++) budget.track(ms/1000,moving) }
  feed(180,16)
  feed(1,300)
  feed(1,2000)
  feed(180,16)
  assert.equal(budget.scale,1)
  budget.reset()
  feed(30,46)
  assert.equal(budget.scale,.86)
  feed(12,46)
  assert.equal(budget.scale,.86)
  feed(200,47)
  assert.equal(budget.scale,.62)
  feed(360,15)
  assert.ok(budget.scale>.62 && budget.scale<1)
  feed(140,16,false)
  assert.equal(budget.scale,1)
  assert.equal(pixelRatio('high',390,844,3,1,8192),1.5)
  assert.equal(pixelRatio('fast',390,844,3,1,8192),1.25)
  assert.equal(pixelRatio('fast',320,480,1,.62,8192),1)
  for(const mode of ['high','fast']){
    const floor=pixelRatio(mode,390,844,2,.62,8192)
    assert.ok(floor<=1 && Math.abs(floor*floor*390*844-327680)<1)
    assert.ok(pixelRatio(mode,390,844,2,.62,512)<=512/844)
  }
  for (const mode of ['fast','high']) {
    const r = pixelRatio(mode,5120,2880,3,1,4096)
    assert.ok(r*5120<=4096 && r*r*5120*2880<=(mode==='high'?4194304:1638400)+.001)
  }
})

test('portrait orbit fits both mirrors and camera-relative spring stays locked through a live spawn correction', () => {
  const camera = new PerspectiveCamera(56,390/844,.1,500)
  const rig = new CameraRig(camera), car = new Vector3(0,.34,0)
  rig.follow(car,0,0,true)
  rig.orbit(Math.PI/2,0)
  for(let i=0;i<60;i++) rig.follow(car,0,.02)
  camera.updateMatrixWorld()
  for (const end of [-2.42,2.42]) {
    const screen = new Vector3(.97,1.18,end).project(camera)
    assert.ok(Math.abs(screen.x)<.98 && Math.abs(screen.y)<.97)
  }
  car.set(35,.34,-31)
  rig.follow(car,1.5,.01)
  camera.updateMatrixWorld()
  assert.ok(car.clone().project(camera).lengthSq()<1.2)
  rig.follow(car,1.5,.04,false,8)
  assert.equal(rig.canOrbit,false)
  const before = camera.position.clone()
  rig.orbit(4,2)
  rig.follow(car,1.5,0,false,8)
  assert.ok(camera.position.distanceTo(before)<1e-8)
})

test('sightline protects only the follow rig and stays in the same place on camera rebases', () => {
  const camera = new PerspectiveCamera(56,1,.1,1000)
  const rig = new CameraRig(camera), car = new Vector3(2048,.36,99)
  const cut = new Sightline()
  for (const [mode,enabled] of [['chase',1],['cockpit',0],['tiltshift',2]]) {
    rig.setMode(mode)
    rig.follow(car,.8,0,true)
    cut.update(camera,car.x,car.y,car.z)
    assert.equal(cut.target.value.w, enabled)
    const old = cut.target.value.clone()
    const rear = camera.clone()
    rear.layers.set(1)
    cut.prepareView(rear)
    assert.equal(cut.target.value.w,0)
    cut.prepareView(camera)
    assert.equal(cut.target.value.w,enabled)
    rear.layers.set(0)
    rear.position.z+=.3
    cut.prepareView(rear)
    assert.equal(cut.target.value.w,0)
    cut.update(camera,car.x,car.y,car.z,true)
    cut.prepareView(camera)
    assert.equal(cut.target.value.w,0)
    rig.shift(-2040,78)
    car.x-=2040
    car.z+=78
    cut.update(camera,car.x,car.y,car.z)
    assert.ok(cut.target.value.clone().sub(old).length()<1e-8)
  }
})

test('wet road mirror reuses its target, has a true reflected pose and restores GL state even on failure', () => {
  const mirror = new StreetMirror(true)
  const main = new PerspectiveCamera(60,1.5,.1,1500)
  main.position.set(3,3.2,-5)
  main.lookAt(2,1,0)
  const world = new Scene()
  const old = {}
  let active = old, draws = 0, freed = 0, fail = false
  const gl = {domElement:{width:3200,height:1800},autoClear:false,
    getRenderTarget:()=>active, setRenderTarget:target=>{active=target},
    render(scene,reflected) {
      draws++
      assert.equal(scene,world)
      assert.notEqual(active,old)
      assert.ok(active.width<=800 && active.height<=364)
      assert.equal(reflected.position.y,-2.5)
      assert.equal(reflected.layers.mask,2)
      if(fail) throw Error('interrupted')
    },
  }
  const draw = () => mirror.render(gl,world,main,.35,1,true)
  const texture = draw()
  texture.renderTarget.addEventListener('dispose',()=>freed++)
  assert.equal(draw(),texture)
  assert.equal(draws,1)
  main.position.x+=2
  assert.equal(draw(),texture)
  assert.equal(draws,2)
  mirror.invalidate()
  fail=true
  assert.throws(draw,/interrupted/)
  assert.equal(active,old)
  assert.equal(gl.autoClear,false)
  mirror.dispose()
  mirror.dispose()
  assert.equal(freed,1)
})

test('language preference and bilingual city names keep provider values untouched', () => {
  assert.equal(initialLanguage('zh-Hans-CN'), 'zh')
  assert.equal(initialLanguage('en','zh'), 'zh')
  assert.equal(initialLanguage('zh-HK','en'), 'en')
  assert.equal(initialLanguage('fr-FR','unknown'), 'en')
  assert.equal(translate('zh','Tokyo · Shibuya'),'东京 · 涩谷')
  assert.equal(translate('zh','Radio name'),'Radio name')
  assert.equal(translate('en','Clear key'),'Clear')
})

test('a vector-only city uses the same public geometry, clipped footprints and courtyard holes', async () => {
  const build = planOnly => {
    const b=new TileBuilder(500,undefined,planOnly)
    const rect = (x,z,a) => [{x,z},{x:x+a,z},{x:x+a,z:z+a},{x,z:z+a}]
    b.building([rect(-20,40,140),rect(50,90,24).reverse()],48)
    b.area('park',[rect(10,290,80)])
    b.area('water',[rect(110,410,105)])
    b.road([{x:130,z:-8},{x:230,z:510}],{class:'primary',width:12,oneWay:-1})
    return b.finish({z:15,x:5,y:6},'live')
  }
  const normal=build(false), flat=build(true)
  assert.deepEqual(flat.centerlines,normal.centerlines)
  assert.deepEqual(flat.plan,normal.plan)
  assert.deepEqual(flat.meshes,{})
  const kinds=[]
  for(let i=0;i<flat.plan.length;) {
    const count=flat.plan[i++],kind=flat.plan[i++]
    if(kind===48 && kinds.length) assert.ok(count<0)
    kinds.push(kind)
    for(let j=0;j<Math.abs(count)*2;j++) {
      const value=flat.plan[i++]/8
      assert.ok(value>=0 && value<=500)
    }
  }
  assert.deepEqual(kinds,[48,48,-2,-1])
})

test('map point picking round-trips on wide and tall screens and formats real distance', async () => {
  const { screenPoint, mapPoint, distanceLabel } = await load('ui/atlas')
  for(const scale of [.12,.6,1,5]) {
    const view={x:-2060,z:170,scale,bearing:0}
    for(const [w,h] of [[320,480],[910,270],[1050,810]]) {
      const p={x:view.x-43.5,z:view.z+17.5}
      const q=screenPoint(p,view,w,h), result=mapPoint(q.x,q.y,view,w,h)
      assert.ok(Math.hypot(result.x-p.x,result.z-p.z)<1e-8)
    }
  }
  assert.equal(distanceLabel(142),'142 m')
  assert.equal(distanceLabel(1437),'1.44 km')
})

test('packed worker meshes preserve UVs, shading and topology with a single transferable per array', async () => {
  const { tileBuffers } = await load('map/tileMemory')
  function tile(compact) {
    const builder = new TileBuilder(256,undefined,false,compact)
    builder.building([[{x:13,z:65},{x:58,z:57},{x:66,z:81},{x:21,z:89}]],52)
    builder.road([{x:11,z:118},{x:240,z:139}],{class:'primary',width:9.3,lanes:3})
    builder.area('park',[[{x:11,z:153},{x:140,z:153},{x:111,z:212}]])
    return builder.finish({z:15,x:2,y:3},'live')
  }
  const a=tile(false), b=tile(true)
  const count=data=>tileBuffers(data).reduce((total,x)=>total+x.byteLength,0)
  assert.ok(count(b)<count(a)*.78)
  for (const [key,batch] of Object.entries(b.meshes)) {
    const raw=a.meshes[key]
    assert.deepEqual(batch.positions,raw.positions)
    assert.deepEqual(batch.uvs,raw.uvs)
    assert.deepEqual(batch.indices,raw.indices)
    assert.deepEqual(batch.roadInfo,raw.roadInfo)
    assert.ok(batch.normals instanceof Int8Array)
    assert.ok(batch.colors instanceof Uint8Array)
    assert.ok(batch.normals.every((n,i)=>Math.abs(n/127-raw.normals[i])<.004))
    assert.ok(batch.colors.every((c,i)=>Math.abs(c/255-raw.colors[i])<.002))
  }
  const buffers=tileBuffers(b)
  assert.equal(buffers.length,new Set(buffers).size)
  const received=structuredClone(b,{transfer:buffers})
  assert.equal(count(b),0)
  assert.deepEqual(a.centerlines,received.centerlines)
  assert.deepEqual(a.plan,received.plan)
})

test('warm CPU rim evicts old dense tiles first, never the visible window or the forecast', async () => {
  const { limitRim } = await load('map/tileMemory')
  const cell=(lastUse,size)=>({lastUse,data:{plan:new Int16Array(size),meshes:{},centerlines:[]}})
  const cells=new Map([['behind',cell(12,5)],['city',cell(2,100)],['old',cell(5,4)],
    ['ahead',cell(3,30)],['small',cell(3,2)],['new',cell(13,5)]])
  const wanted=new Set(['city','ahead'])
  assert.equal(limitRim(cells,wanted,24),24)
  assert.deepEqual([...cells.keys()],['behind','city','ahead','small','new'])
  assert.equal(limitRim(cells,wanted,0),0)
  assert.deepEqual([...cells.keys()],['city','ahead'])
})

test('standard controller handles deadzones, analog pedals, edge commands and focus loss', async () => {
  const { GamepadInput } = await load('vehicle/gamepad')
  const input = new GamepadInput()
  const pad = {connected:true,index:1,buttons:Array.from({length:16},()=>({value:0,pressed:false})),axes:[.13],mapping:''}
  const commands=[]
  const sample=(active=true)=>input.sample([null,pad],active,name=>commands.push(name))
  assert.equal(sample(),undefined)
  pad.mapping='standard'
  assert.equal(sample().steering,0)
  pad.buttons[7].value=.52
  pad.axes[0]=-.6
  assert.ok(Math.abs(sample().pedal-.5)<.01)
  assert.ok(sample().steering<-.35 && sample().steering>-.5)
  pad.buttons[3].pressed=pad.buttons[2].pressed=pad.buttons[0].pressed=true
  assert.ok(sample().handbrake && sample().boost)
  assert.deepEqual(commands,['camera'])
  pad.buttons[9].pressed=true
  assert.equal(sample(false),undefined)
  assert.equal(sample().pedal,0)
  assert.deepEqual(commands,['camera'])
  pad.buttons[7].value=0
  pad.buttons[9].pressed=false
  sample()
  pad.buttons[6].value=1
  pad.buttons[9].pressed=true
  assert.equal(sample().pedal,-1)
  pad.buttons[1].pressed=true
  sample()
  assert.deepEqual(commands,['camera','pause','recenter'])
  pad.connected=false
  assert.equal(sample(),undefined)
})

test('wheel mist is bounded, follows rebases, settles and releases its point batch', async () => {
  const { TireSpray } = await load('visuals/spray')
  const scene=new Scene(), trail=new TireSpray(scene), p=new Vector3(2010,.35,2200)
  const { geometry,material } = trail.points
  const {position,variation} = geometry.attributes
  const bytes=position.array.byteLength
  trail.update(.03,p,0,0,0,false)
  assert.ok(!trail.points.visible)
  for(let i=0;i<200;i++) {
    p.z-=1
    trail.update(1/30,p,0,30,.7,false)
  }
  assert.ok(trail.points.visible)
  assert.equal(position.array.byteLength,bytes)
  assert.ok(position.array.every(Number.isFinite))
  let count=0
  for (let i=0;i<position.count;i++) if (variation.getY(i)>0) count++
  assert.ok(count>65 && count<=position.count)
  const old=position.array.slice()
  trail.shift(-p.x,-p.z)
  for(let i=0;i<position.count;i++) if(variation.getY(i)>0) {
    assert.ok(Math.abs(old[3*i]-p.x-position.getX(i))<.0005)
    assert.ok(Math.abs(old[3*i+2]-p.z-position.getZ(i))<.0005)
  }
  p.set(0,.35,0)
  for(let i=0;i<14;i++)trail.update(.05,p,0,0,1,true)
  assert.ok(!trail.points.visible)
  const released=[]
  for (const item of [geometry,material]) item.addEventListener('dispose',()=>released.push(item))
  trail.dispose()
  assert.equal(released.length,2)
  assert.equal(scene.children.length,0)
})

test('glass reflections use the closest real walls across azimuth wrap, rebase and detach', async () => {
  const { CityStrip } = await load('visuals/cityStrip')
  const strip = new CityStrip()
  const root=new Group()
  const plan=Int16Array.of(4,50,80,-80,96,-80,96,80,80,80, // east wall at 10 m
    4,16,48,-40,53,-40,53,40,48,40, // nearer at 6 m
    4,24,-160,-80,-144,-80,-144,80,-160,80, // west at 18 m
    4,-1,-80,24,80,24,80,56,-80,56) // water
  const cells=[{root,data:{plan}}]
  const position=new Vector3()
  strip.update(true,position,5,cells)
  const image=strip.texture.image
  const data=image.data, width=image.width
  assert.equal(data[0],6)
  assert.equal(data[1],16)
  assert.ok(Math.abs(data[4*(width-1)]-6)<.01)
  assert.equal(data[width*2],18)
  assert.equal(data[width],0)
  const before=strip.texture.version
  position.x=.4
  strip.update(true,position,5,cells)
  assert.equal(strip.texture.version,before)
  root.position.set(-2010,0,22)
  position.copy(root.position)
  strip.update(true,position,5,cells)
  assert.equal(data[0],6)
  strip.update(true,position,6,[])
  assert.ok(data.every(n=>n===0))
  strip.update(false,position,7,cells)
  assert.ok(data.every(n=>n===0))
  strip.update(true,position,7,cells)
  assert.equal(data[1],16)
  let released=false
  strip.texture.addEventListener('dispose',()=>released=true)
  strip.dispose()
  assert.ok(released)
})

test('AI signals match orientation and deck, release on green and rebuild on a tile shift', async () => {
  const { Crossings }=await load('map/crossings')
  const roads = new Crossings(), root = new Group()
  root.position.set(100,0,-120)
  root.scale.set(1.01,1,1.01)
  const cells=[{root,data:{furniture:{crossings:Float32Array.of(
    10,-6,0,.35, // eastbound, positive local Z is the street
    6,10,-Math.PI/2,.35, // southbound
  )}}}]
  const east=()=>roads.stop(root.position.x,root.position.z,1,0,.35,12,8)
  const south=()=>roads.stop(root.position.x,root.position.z,0,1,.35,12,8)
  roads.advance(0,cells)
  assert.equal(east(),Infinity)
  assert.ok(Math.abs(south()-6.23)<.001)
  assert.equal(roads.stop(100,-120,0,1,.40,12,8),Infinity)
  assert.equal(roads.stop(100,-120,0,-1,.35,12,8),Infinity)
  assert.equal(roads.stop(115,-120,0,1,.35,12,8),Infinity)
  for(let i=0;i<122;i++) roads.advance(.1,cells)
  assert.ok(Number.isFinite(east()))
  assert.equal(roads.stop(104,-120,1,0,.35,12,10),Infinity) // too close to stop on amber
  for(let i=0;i<45;i++) roads.advance(.1,cells)
  assert.equal(south(),Infinity)
  assert.ok(Math.abs(east()-6.23)<.001)
  roads.invalidate()
  root.position.x-=2050
  roads.advance(0,cells)
  assert.ok(Math.abs(east()-6.23)<.001)
  roads.invalidate()
  roads.advance(0,[])
  assert.equal(east(),Infinity)
})

test('shared pedestrian draw includes umbrella panels only while raining', async () => {
  const { pedestrians }=await load('visuals/pedestrians')
  const people=pedestrians()
  const dry=people.geometry.drawRange.count
  assert.ok(dry>0 && dry<people.geometry.attributes.position.count)
  people.setRain(true)
  assert.equal(people.geometry.drawRange.count,Infinity)
  assert.ok(people.geometry.attributes.joint.array.slice(dry).every(id=>id===8))
  people.setRain(false)
  assert.equal(people.geometry.drawRange.count,dry)
  people.geometry.dispose()
  people.material.dispose()
})

test('a sparse pair of parks in opposite corners gets separate visible ranges', () => {
  const mesh = {
    positions: Float32Array.of(10,0,5, 22,0,5, 17,0,18, 860,0,830, 842,0,810, 844,0,823),
    indices: Uint32Array.of(0,1,2, 3,4,5),
  }
  partitionMesh(mesh, 920)
  assert.equal(mesh.blocks.length,12)
  const g = new BufferGeometry()
  try {
    const batch = new BlockWindow(g,mesh.indices,mesh.blocks,false)
    const v = new StreetView(), camera = new PerspectiveCamera(60,1,.3,2000)
    camera.position.set(10,3,30)
    camera.lookAt(10,0,0)
    v.update(camera,.005)
    v.inTile(new Group())
    batch.update(v)
    assert.equal(g.drawRange.count,3)
    assert.deepEqual([...g.index.array.slice(0,3)],[0,1,2])
  } finally { g.dispose() }
})

test('two body batches retain unique surface IDs per triangle, independent lamps and clear glass', async () => {
  const { Coupe, finishes } = await load('vehicle/coupe')
  const { Color, ShaderLib } = await import('three')
  const coupe = new Coupe()
  const parts = coupe.body.children.filter(m=>m.isMesh)
  assert.equal(parts.length,2)
  const retired = new Set()
  for (const component of [...parts, coupe.wheels.children.find(m=>m.isInstancedMesh)]) {
    for (const resource of [component.geometry, component.material]) {
      resource.addEventListener('dispose',()=>retired.add(resource))
    }
  }
  try {
    const programs = parts.map(({geometry,material},i) => {
      const ids = geometry.getAttribute('surfaceId').array, idx = geometry.index.array
      assert.equal(new Set(ids).size,i===0?2:4)
      for (let k=0;k<idx.length;k+=3) {
        assert.equal(ids[idx[k]],ids[idx[k+1]])
        assert.equal(ids[idx[k]],ids[idx[k+2]])
      }
      const program = {...ShaderLib[i ? 'standard' : 'physical'], uniforms:{}}
      material.onBeforeCompile(program)
      return program
    })
    const [lacquer, trim] = programs
    assert.match(lacquer.fragmentShader,/mix\(clearcoatRoughness,.045,vGlass\)/)
    assert.match(trim.fragmentShader,/vPart < 2.5 \? uHead : uTail/)
    const glass = lacquer.uniforms.uGlazing.value.clone()
    coupe.setFinish('riviera')
    assert.ok(parts[0].material.color.equals(new Color(finishes.riviera)))
    assert.ok(lacquer.uniforms.uGlazing.value.equals(glass))
    const { uHead, uTail } = trim.uniforms
    const head = uHead.value.clone(), tail = uTail.value.clone()
    coupe.setBraking(true)
    assert.ok(uTail.value.r > tail.r*2 && uHead.value.equals(head))
    coupe.setBraking(false)
    assert.ok(uTail.value.equals(tail))
    coupe.setNightFactor(0)
    assert.ok(uHead.value.r < head.r)
  } finally { coupe.dispose() }
  assert.equal(retired.size,6)
})

test('traffic frustum compaction keeps headlight footprints, both views and every map driver', async () => {
  const { Traffic } = await load('vehicle/traffic')
  const scene=new Scene(), traffic=new Traffic(scene,{})
  try {
    const places=[[0,-70],[0,80],[0,10],[80,-30]]
    places.forEach(([x,z],i)=>Object.assign(traffic.drivers[i],{x,z,y:.35,presence:1}))
    const camera=new PerspectiveCamera(55,1,.1,500)
    function visible(y, z) {
      camera.position.set(0,y,0)
      camera.lookAt(0,y,z)
      camera.updateMatrixWorld()
      traffic.prepareView(camera)
      return scene.children.map(m=>m.count)
    }
    assert.deepEqual(visible(2,-1),[2,2,2])
    assert.deepEqual(visible(-2,-1),[1,1,1])
    assert.deepEqual(visible(2,1),[2,2,2])
    assert.deepEqual(visible(2,-1),[2,2,2])
    const shown=[]
    traffic.visitDrivers((x,z)=>shown.push([x,z]))
    assert.deepEqual(shown,places)
    traffic.prepareView()
    assert.deepEqual(scene.children.map(m=>m.count),[4,4,4])
  } finally { traffic.dispose() }
})

test('a street crossing a seam shares one instance buffer and retains tile scale, colors and shadows through rebase', async () => {
  const { StreetBatches } = await load('map/streetBatches')
  const { InstancedMesh, MeshBasicMaterial, Matrix4, Color } = await import('three')
  const geometry = new BufferGeometry(), material = new MeshBasicMaterial(), scene = new Scene()
  const batches = new StreetBatches(), left = new Group(), right = new Group()
  const local = new Matrix4().makeRotationY(.84).setPosition(12,3,4)
  let retired=0, prototypes=0
  for (const proto of [geometry,material]) proto.addEventListener('dispose',()=>prototypes++)
  const plant = (tile,x,scale,color,count=1) => {
    tile.position.set(x,0,128)
    tile.scale.set(scale,1,scale)
    tile.updateMatrixWorld()
    const mesh = new InstancedMesh(geometry,material,count)
    mesh.name = 'Street trees'
    for(let i=0;i<count;i++) {
      mesh.setMatrixAt(i,local)
      mesh.setColorAt(i,new Color(color))
    }
    tile.add(mesh)
    return mesh
  }
  const a=plant(left,-121,.993,'red'), b=plant(right,748,1.006,'green')
  const update=()=>{
    for (const tile of [left,right]) {
      for (const item of tile.children) item.layers.mask=3
      batches.collect(tile)
    }
    batches.flush(scene)
    return scene.getObjectByName('Shared · Street trees')
  }
  b.castShadow=true
  let out = update()
  out.addEventListener('dispose',()=>retired++)
  assert.equal(out.count,2)
  assert.ok(out.castShadow)
  assert.equal(a.layers.mask | b.layers.mask,0)
  const verify = () => {
    for (const [i,src] of [a,b].entries()) {
      const matrix = new Matrix4()
      out.getMatrixAt(i,matrix)
      const ideal = new Matrix4().multiplyMatrices(src.parent.matrixWorld,local)
      matrix.elements.forEach((n,j)=>assert.ok(Math.abs(ideal.elements[j]-n)<.00015))
      const color = new Color(), original = new Color()
      out.getColorAt(i,color)
      src.getColorAt(0,original)
      assert.ok(color.equals(original))
    }
  }
  verify()
  const version=out.instanceMatrix.version
  assert.equal(update(),out)
  assert.equal(out.instanceMatrix.version,version)
  for (const tile of [left,right]) {
    tile.position.x-=2020
    tile.position.z+=23
    tile.updateMatrixWorld()
  }
  update()
  assert.equal(out.instanceMatrix.version,version+1)
  verify()
  b.visible=false
  update()
  assert.ok(!out.visible && a.layers.mask===3)
  b.visible=true
  const large=plant(right,748,1.006,'white',88)
  out=update()
  assert.equal(retired,1)
  assert.equal(out.count,90)
  out.addEventListener('dispose',()=>retired++)
  batches.dispose()
  assert.equal(retired,2)
  assert.equal(scene.children.length,0)
  assert.equal(prototypes,0)
  for (const mesh of [a,b,large]) mesh.dispose()
  geometry.dispose()
  material.dispose()
  assert.equal(prototypes,2)
})

test('whole-metre storefronts keep one artwork ID across clipped triangles and overzoom seams', async () => {
  const { finishFacades } = await load('visuals/facades')
  const { ShaderLib } = await import('three')
  const shader = {...ShaderLib.standard}
  finishFacades(shader)
  // The style tuple is constant per face. Interpolating a 14 m width
  // between vertices can round to 13.999999 before floor() in the hash.
  assert.match(shader.vertexShader, /flat varying vec3 vWallStyle;/)
  assert.match(shader.fragmentShader, /flat varying vec3 vWallStyle;/)
  const edge = []
  for (const origin of [0, 50]) {
    const builder = new TileBuilder(50)
    builder.building([[{x:43-origin,z:6},{x:57-origin,z:6},{x:57-origin,z:20},{x:43-origin,z:20}]],14,0,0xbbbbaa,28)
    const { facade, normals, positions, indices } = builder.finish({z:15,x:origin/50,y:0},'live').meshes.buildings
    const samples = new Set()
    for (let i=0; i<indices.length; i+=3) {
      const tri = indices.subarray(i,i+3)
      if (!tri.every(k=>normals[3*k+2]===-1 && positions[3*k+2]===6 && facade[4*k+1])) continue
      for (const k of tri) {
        const [u,width,height,seed] = facade.subarray(k*4,k*4+4)
        assert.deepEqual([width,height,seed],[14*32,14*32,10])
        samples.add(u/32)
      }
    }
    edge.push([...samples].sort((a,b)=>a-b))
  }
  assert.deepEqual(edge,[[0,7],[7,14]])
})

test('local paint probe publishes only complete panoramas, keeps scale and restores renderer state on failure',async()=>{
  const { CoachMirror }=await load('visuals/coachMirror')
  const probe=new CoachMirror(),body=new Group(),scene=new Scene(),position=new Vector3(4,.35,-7)
  const original={},faces=[],owned=new Set(),retired=new Set()
  let current=original,side=3,mip=2,fail=false
  const renderer={
    autoClear:false,shadowMap:{needsUpdate:true},
    getRenderTarget:()=>current,getActiveCubeFace:()=>side,getActiveMipmapLevel:()=>mip,
    setRenderTarget(t,f=0,level=0){current=t;side=f;mip=level},
    render(s,cam){
      assert.equal(s,scene)
      assert.equal(body.visible,false)
      assert.equal(cam.layers.mask,6)
      assert.equal(this.autoClear,true)
      assert.equal(this.shadowMap.needsUpdate,false)
      assert.equal(current.isWebGLCubeRenderTarget,true)
      assert.equal(current.width,128)
      assert.equal(current.texture.generateMipmaps,side===5)
      assert.notEqual(current.texture,probe.texture.value)
      if(!owned.has(current)){
        const rt=current
        owned.add(rt)
        rt.addEventListener('dispose',()=>{assert.ok(!retired.has(rt));retired.add(rt)})
      }
      if(fail)throw Error('lost graphics')
      const v=cam.getWorldDirection(new Vector3()).toArray()
      const target=[0,0,0]
      target[side>>1]=side%2?-1:1
      assert.ok(v.every((f,i)=>Math.abs(f-target[i])<1e-6))
      assert.ok(cam.up.equals(new Vector3(...[[0,-1,0],[0,-1,0],[0,0,1],[0,0,-1],[0,-1,0],[0,-1,0]][side])))
      faces.push(side)
    },
  }
  const draw=(photo=false,print=false,speed=0)=>probe.update(renderer,scene,body,position,4,true,.016,speed,photo,print,1)
  function state(){
    assert.equal(current,original)
    assert.equal(side,3)
    assert.equal(mip,2)
    assert.equal(renderer.autoClear,false)
    assert.equal(renderer.shadowMap.needsUpdate,true)
    assert.equal(body.visible,true)
  }
  for(let i=0;i<10;i++){
    draw()
    state()
    assert.equal(probe.texture.value,null)
  }
  draw()
  assert.deepEqual(faces,[0,1,2,3,4,5])
  const originalMap=probe.texture.value
  assert.ok(originalMap && probe.allocated)
  for(let i=0;i<120;i++)draw()
  assert.equal(faces.length,6)
  position.x+=6
  for(let i=0;i<7;i++)draw(false,false,7)
  assert.equal(probe.texture.value,originalMap)
  draw(true,true)
  assert.equal(faces.length,12)
  assert.notEqual(probe.texture.value,originalMap)
  assert.equal(probe.eye.x,10)
  draw(false,false,31)
  assert.equal(probe.mix.value,0)
  assert.equal(faces.length,12)
  position.x-=2060
  probe.invalidate()
  fail=true
  assert.throws(()=>draw(true),/lost graphics/)
  state()
  fail=false
  draw(true,true)
  assert.equal(probe.eye.x,-2050)
  assert.equal(owned.size,2)
  probe.dispose()
  probe.dispose()
  assert.deepEqual(retired,owned)
  assert.equal(probe.allocated,false)
  assert.equal(probe.texture.value,null)
})
