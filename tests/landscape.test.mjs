import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'
import { Matrix4, Scene, Vector3, PerspectiveCamera } from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {DEPARTURES,OSM_DISTRICTS,EXCURSIONS,ROAD_TRIPS}=await load('core/cities')
const {LocalFrame}=await load('core/geo')
const {firstRow,unpackDistrict,readAtlas,hasDistrict,preferArchive}=await load('map/archive')
const {sights}=await load('map/sights')
const {RoadIndex}=await load('map/roadIndex')
const {RoadConstraint}=await load('vehicle/roadConstraint')
const {buildLive}=await load('workers/decode')
const {TileBuilder}=await load('workers/geometry')
const {Exhibit}=await load('visuals/exhibits')
const {reliefGrid}=await load('visuals/highlands')
const {skylineMesh,Horizon}=await load('visuals/horizon')
const {CameraRig}=await load('core/cameraRig')
const atlas=key=>readFileSync('src/data/atlas/'+key+'.bin')
const district=key=>{
  const raw=gunzipSync(atlas(key))
  return unpackDistrict(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.byteLength))
}
function streets(city,all=false) {
  const db=district(city.id),frame=new LocalFrame(city.lon,city.lat)
  const home=frame.tileAt(0,0)
  const stream={onCenterlines(listener) {
    const list=all?[-1,0,1]:[0]
    for(const x of list) for(let z=all?firstRow(city.id):0;z<=(all?1:0);z++) {
      const id={x:home.x+x,y:home.y+z,z:15}
      const sourceId={x:id.x>>1,y:id.y>>1,z:14}
      const bytes=db.get((sourceId.y<<14)+sourceId.x)
      assert.ok(bytes,city.id)
      const data=buildLive({id,size:frame.tileGroundSize(id),source:'archive',sourceId,
        bytes:bytes.slice().buffer,planOnly:true})
      assert.equal(data.source,'archive')
      listener({type:'load',tile:id,source:data.source,lines:data.centerlines})
    }
    return ()=>{}
  }}
  return {frame,roads:new RoadIndex(stream,frame)}
}

test('each of fourteen compressed OSM districts supplies local tiles and a drivable departure',()=>{
  assert.equal(OSM_DISTRICTS.length,14)
  assert.equal(DEPARTURES.length,15)
  assert.equal(new Set(DEPARTURES.map(d=>d.id)).size,15)
  for(const city of OSM_DISTRICTS) {
    assert.ok(hasDistrict(city.id))
    assert.equal(district(city.id).size,city.id==='monument'||city.id==='furka'?25:ROAD_TRIPS.includes(city)||city.id==='fuji'||city.id==='brooklyn'||city.id==='tokyo'?9:city.id==='san-francisco'?24:city.id==='gate'?6:4)
    assert.ok(preferArchive(city.id,'atlas'))
    assert.ok(!preferArchive(city.id,'mock'))
    const {roads}=streets(city)
    const hit=roads.nearest(0,0)
    // The Paris pin is on the monument. The public lanes are on the
    // perimeter of Place Charles de Gaulle, not underneath the arch.
    if (city.id==='paris') {
      assert.equal(hit?.line.name,'Place Charles de Gaulle')
      assert.ok(hit.distance>60 && hit.distance<70)
    } else assert.ok(hit && hit.distance<22,city.id)
    if (city.heading!==undefined) {
      assert.ok(hit.distance<3,city.id+' '+hit.distance)
      assert.ok(Math.abs(hit.tx*Math.sin(city.heading)-hit.tz*Math.cos(city.heading))>.99,city.id)
      if (EXCURSIONS.includes(city) && city.id!=='tokyo-tower') assert.equal(hit.line.brunnel,'bridge')
      if (city.id==='gate') assert.ok(Math.abs(hit.width-8.88)<.01)
    }
    roads.dispose()
  }
  assert.ok(!hasDistrict('custom'))
})

test('bounded gzip loader, corruption and cancellation never accept invalid tile data',async()=>{
  const url='data:application/octet-stream;base64,'+atlas('gate').toString('base64')
  const ctrl=new AbortController()
  const current=globalThis.fetch
  let db
  try {
    globalThis.fetch=async()=>{ throw new Error('Portable map must not use the network stack') }
    db=await readAtlas(url,ctrl.signal)
  } finally {
    globalThis.fetch=current
  }
  assert.equal(db.size,6)
  assert.deepEqual(Array.from(db.keys()),Array.from(district('gate').keys()))
  ctrl.abort()
  await assert.rejects(()=>readAtlas(url,ctrl.signal))
  assert.throws(()=>unpackDistrict(new ArrayBuffer(7)))
  assert.throws(()=>unpackDistrict(new ArrayBuffer(16)))
  const first=new Uint8Array(9)
  first[4]=1
  assert.throws(()=>unpackDistrict(Uint8Array.from([...first,...first]).buffer))
})

test('at 120 km/h both suspension bridges remain aligned across actual archive segments',()=>{
  for(const id of ['gate','brooklyn','fuji']) {
    const city=EXCURSIONS.find(d=>d.id===id),{roads,frame}=streets(city,true)
    const c=new RoadConstraint(roads,1.12)
    let state=c.step({x:0,z:0,vx:0,vz:0,heading:city.heading},0)
    const origin=state,layer=c.currentLayer
    const site=sights.find(s=>s.id===id),base=frame.toLocal(site.lon,site.lat)
    const meters=id==='gate'?1930:id==='brooklyn'?660:365
    for(let i=0;i<meters*3;i++) {
      state=c.step({...state,vx:Math.sin(origin.heading)*100/3,vz:-Math.cos(origin.heading)*100/3},.01)
      assert.equal(c.currentLayer,layer,id+' layer at '+i/3)
      const lateral=(state.x-base.x)*Math.cos(site.yaw)-(state.z-base.z)*Math.sin(site.yaw)
      const target={gate:4.47,brooklyn:8.32,fuji:0}[id]
      assert.ok(Math.abs(lateral-target)<1.15,id+' lateral '+lateral)
    }
    assert.ok(Math.hypot(state.x-origin.x,state.z-origin.z)>meters-.1,id)
    roads.dispose()
  }
})

function surfaceHeights(data,x,z) {
  const {indices,positions:p}=data.meshes.surfaces
  const found=new Set()
  for(let i=0;i<indices.length;i+=3) {
    const [a,b,c]=Array.from(indices.slice(i,i+3),j=>[p[3*j]-x,p[3*j+2]-z])
    const side=(a,b)=>Math.sign(a[0]*b[1]-a[1]*b[0])
    const signs=[side(a,b),side(b,c),side(c,a)]
    if (signs.some(Boolean) && Math.abs(signs.reduce((n,s)=>n+s,0))===signs.filter(Boolean).length)
      found.add(+p[indices[i]*3+1].toFixed(3))
  }
  return [...found]
}
test('shore subdivision preserves islands, clips park overlaps and separates water from the driving plane',()=>{
  const frame=new LocalFrame(-122.47856,37.81974),id=frame.tileAt(0,0),size=frame.tileGroundSize(id)
  const b=new TileBuilder(size,id)
  b.setBasin(id)
  const rect=(a,b,w)=>[{x:a,z:b},{x:a+w,z:b},{x:a+w,z:b+w},{x:a,z:b+w}]
  b.area('park',[rect(10,20,165)])
  b.area('water',[rect(41,14,250),rect(111,94,56).reverse()])
  b.area('water',[rect(209,207,174)])
  const data=b.finish(id,'live')
  assert.equal(data.basin,60)
  assert.deepEqual(surfaceHeights(data,127,113),[.025])
  assert.deepEqual(surfaceHeights(data,25,51),[.025])
  assert.deepEqual(surfaceHeights(data,63,59),[-60])
  assert.deepEqual(surfaceHeights(data,247,252),[-60])
  assert.deepEqual(surfaceHeights(data,405,390),[-.065])
})

test('terrain grids retain measured elevation ranges, upward normals and valid index bounds',()=>{
  for (const id of ['gate','fuji']) {
    const {n,step,geometry:g}=reliefGrid(id)
    const p=g.getAttribute('position'),normal=g.getAttribute('normal')
    assert.equal(p.count,n*n)
    assert.equal(p.getX(1)-p.getX(0),step)
    assert.ok(g.index.array.every(i=>i>=0&&i<n*n))
    g.computeBoundingBox()
    assert.ok(g.boundingBox.max.y>(id==='gate'?700:3600))
    assert.ok(g.boundingBox.min.y<(id==='gate'?1:833))
    for(let i=0;i<p.count;i++) assert.ok(normal.getY(i)>0)
    g.dispose()
  }
})

test('five structural models fit two shared batches, handle lighting changes and dispose their owned objects',()=>{
  for(const site of sights) {
    const scene=new Scene(),exhibit=new Exhibit(site)
    const frame=new LocalFrame(site.lon,site.lat)
    exhibit.rebase(frame)
    scene.add(exhibit.root)
    if (exhibit.relief) scene.add(exhibit.relief.mesh)
    assert.equal(exhibit.root.children.length,2)
    const owned=new Set()
    scene.traverse(o=>{
      if (!o.geometry) return
      owned.add(o.geometry);owned.add(o.material)
      if (o.isInstancedMesh) {
        assert.ok(o.count>0 && o.count<13000)
        assert.ok(o.instanceMatrix.array.every(Number.isFinite))
        assert.ok(o.instanceColor.array.every(Number.isFinite))
        owned.add(o);owned.add(o.customDepthMaterial)
      }
    })
    const released=[]
    for (const item of owned) item.addEventListener('dispose',()=>released.push(item))
    exhibit.update('day','rain')
    exhibit.update('dusk','fog')
    if (exhibit.relief) assert.equal(exhibit.relief.mesh.visible,false)
    exhibit.update('night','clear')
    exhibit.dispose()
    assert.equal(released.length,owned.size)
    assert.equal(new Set(released).size,owned.size)
    assert.equal(scene.children.length,0)
  }
})

test('lower Manhattan preserves its 541 m summit and the skyline shifts with the local frame',()=>{
  const mesh=skylineMesh('brooklyn')
  const matrix=new Matrix4()
  let top=0
  for(let i=0;i<mesh.count;i++) {
    mesh.getMatrixAt(i,matrix)
    top=Math.max(top,matrix.elements[13]+matrix.elements[5]/2)
  }
  assert.ok(top>535)
  mesh.geometry.dispose();mesh.material.dispose();mesh.dispose()
  const site=EXCURSIONS.find(d=>d.id==='brooklyn')
  const frame=new LocalFrame(site.lon,site.lat),scene=new Scene(),horizon=new Horizon(scene,frame)
  horizon.update('brooklyn',0,0,'day','clear')
  assert.equal(scene.children.length,1)
  frame.rebaseIfNeeded(2160,257)
  horizon.rebase()
  assert.ok(Math.abs(scene.children[0].position.x+2160)<.5)
  horizon.update('',0,0,'day','clear')
  assert.equal(scene.children.length,0)
  horizon.dispose()
})

test('scenic framing is shift-safe and relinquishes the lens at speed',()=>{
  for (const city of [...EXCURSIONS,...ROAD_TRIPS]) {
    const camera=new PerspectiveCamera(56,1.6,.3,2600),rig=new CameraRig(camera)
    const car=new Vector3(0,.42,0)
    rig.arrive(city.id)
    rig.follow(car,city.heading,.016,true)
    const eye=camera.position.clone().sub(car)
    rig.shift(-2060,-106)
    car.x-=2060;car.z-=106
    rig.follow(car,city.heading,.016)
    assert.ok(camera.position.clone().sub(car).distanceTo(eye)<.001)
    for(let i=0;i<100;i++) rig.follow(car,city.heading,.05,false,120/3.6)
    assert.ok(Math.abs(camera.fov-65)<.01)
  }
})

const {flotilla,waterways}=await load('visuals/flotilla')
test('the hulls and turning radii stay on actual water, pause in place, and release navigation geometry',()=>{
  for (const [key,{paths}] of Object.entries(waterways)) {
    const entry=DEPARTURES.find(d=>d.id===key),site=sights.find(d=>d.id===key)
    const frame=new LocalFrame(entry.lon,entry.lat),db=district(key),decoded=new Map()
    const pos=frame.toLocal(site.lon,site.lat),cx=Math.cos(site.yaw),sx=Math.sin(site.yaw)
    function waterAt(x,z) {
      const X=pos.x+x*cx+z*sx,Z=pos.z+z*cx-x*sx
      const id=frame.tileAt(X,Z),addr=id.x+','+id.y,t=frame.tileTransform(id)
      const px=8*(X-t.x)/t.scale,pz=8*(Z-t.z)/t.scale
      if (!decoded.has(addr)) {
        const sourceId={z:14,x:id.x>>1,y:id.y>>1}
        const bytes=db.get((sourceId.y<<14)+sourceId.x).slice().buffer
        const {plan}=buildLive({id,sourceId,size:frame.tileGroundSize(id),bytes,source:'archive',planOnly:true})
        const waters=[]
        for(let j=0;j<plan.length;) {
          const len=plan[j++],kind=plan[j++]
          if (kind===-1) waters.push([Math.sign(len),plan.subarray(j,j+2*Math.abs(len))])
          j+=Math.abs(len)*2
        }
        decoded.set(addr,waters)
      }
      let sum=0
      for(const [sign,ring] of decoded.get(addr)) {
        let inside=false
        for(let i=0,j=ring.length-2;i<ring.length;j=i,i+=2) {
          const a=ring[i+1],b=ring[j+1]
          if ((a>pz)!==(b>pz)&&px<ring[i]+(ring[j]-ring[i])*(pz-a)/(b-a)) inside=!inside
        }
        if (inside) sum+=sign
      }
      return sum>0
    }
    for (const [x,z,rx,rz,,,scale] of paths) for(let i=0;i<180;i++) {
      const a=Math.PI*i/90
      for (const offset of [-7,0,7]) {
        const X=x+(rx+scale*offset)*Math.cos(a),Z=z+(rz+scale*offset)*Math.sin(a)
        assert.ok(waterAt(X,Z),key+' at '+[X,Z].map(Math.round).join(','))
      }
    }
    const scene=new Scene()
    const boats=flotilla(scene,key),mesh=scene.children[0]
    boats.update(.5,.5)
    const first=mesh.instanceMatrix.array.slice()
    boats.update(0,1)
    assert.deepEqual(first,mesh.instanceMatrix.array)
    boats.update(1,1)
    assert.notDeepEqual(first,mesh.instanceMatrix.array)
    const released=new Set()
    for(const obj of [mesh,mesh.geometry,mesh.material]) obj.addEventListener('dispose',()=>released.add(obj))
    boats.dispose()
    assert.equal(released.size,3)
    assert.equal(scene.children.length,0)
  }
})

test('the summit and both wing mirrors stay in the frame on portrait, landscape and tablet departures',()=>{
  const city=EXCURSIONS.find(d=>d.id==='fuji')
  const frame=new LocalFrame(city.lon,city.lat)
  const summit=frame.toLocal(138.7274,35.3606)
  const c=Math.cos(city.heading),s=Math.sin(city.heading)
  const car=new Vector3(-1.84*c,.407,-1.84*s)
  for(const aspect of [320/888,390/844,768/1024,1,4/3,16/9,22/9]) {
    const cam=new PerspectiveCamera(56,aspect,.2,50000),rig=new CameraRig(cam)
    rig.arrive(city.id)
    rig.follow(car,city.heading,0,true)
    cam.updateMatrixWorld()
    const peak=new Vector3(summit.x,3776-842,summit.z).project(cam)
    assert.ok(Math.abs(peak.x)<.8 && Math.abs(peak.y)<.83,[aspect,peak.x,peak.y])
    for(const side of [-1,1]) {
      const mirror=new Vector3(c*1.12*side+s*.62,.96,s*1.12*side-c*.62).add(car).project(cam)
      assert.ok(Math.abs(mirror.x)<.95 && Math.abs(mirror.y)<.83)
    }
  }
})

test('Water Street traffic cannot project through Brooklyn Bridge and remains on the map while occluded',async()=>{
  const city=EXCURSIONS.find(d=>d.id==='brooklyn')
  const {roads}=streets(city,true)
  const {Traffic}=await load('vehicle/traffic')
  const scene=new Scene(),traffic=new Traffic(scene,roads)
  try {
    const h=roads.query(-11,-11,5).find(h=>h.line.name==='Water Street')
    assert.ok(h && !h.line.layer)
    const d=traffic.drivers[0]
    Object.assign(d,{presence:1,x:-11,z:-11,y:.35,retry:1,
      route:{hit:h,direction:1,t:h.t,enterT:h.t,lateralX:0,lateralZ:0,enterYaw:Math.PI/2}})
    traffic.drivers.slice(1).forEach(driver=>driver.retry=10)
    traffic.update(0,0,0,3)
    assert.equal(scene.children[0].count,0)
    let visible=0
    traffic.visitDrivers(()=>visible++)
    assert.equal(visible,1)
    traffic.update(0,0,0,0)
    assert.equal(scene.children[0].count,1)
  } finally {traffic.dispose();roads.dispose()}
})

test('auto can bootstrap each named departure from disk and launch options are whitelisted',async()=>{
  const {departure}=await load('core/departure')
  for(const d of DEPARTURES) {
    assert.ok(preferArchive(d.id,'auto'))
    assert.equal(departure('?city='+d.id).city,d)
  }
  assert.equal(preferArchive('custom','auto'),false)
  const start=departure('?city=fuji&car=spyder&paint=alpine&time=day&source=atlas&weather=rain&quality=fast')
  assert.equal(start.model,'spyder')
  assert.equal(start.finish,'alpine')
  assert.equal(start.mode,'atlas')
  assert.equal(start.preset,'day')
  assert.equal(start.wet,true)
  assert.equal(start.quality,'fast')
  const blank=departure('')
  assert.equal(blank.city.id,'tokyo')
  assert.equal(blank.mode,'auto')
  assert.equal(blank.wet,true)
  const malformed=departure('?city=__proto__&quality=b&car=constructor&audio=on&key=secret&fm=on&source=invalid')
  assert.deepEqual(malformed,blank)
})

test('Financial District selects the through street only for its curated departure',()=>{
  const {roads}=streets(DEPARTURES.find(d=>d.id==='san-francisco'))
  const r=new RoadConstraint(roads,.92)
  const at={x:0,z:0,vx:0,vz:0,heading:0}
  r.reset()
  r.step(at,0)
  assert.equal(r.road.line.name,'Treasury Place')
  r.reset(0,'san-francisco')
  const motion=r.step(at,0)
  assert.equal(r.road.line.name,'Bush Street')
  assert.ok(Math.hypot(motion.x,motion.z)<25)
  r.recenter()
  r.step(motion,0)
  assert.equal(r.road.line.name,'Bush Street')
  roads.dispose()
})

test('the curated Shibuya start stays between the diagonal and western zebra, on the correct road',()=>{
  const {roads}=streets(DEPARTURES[0])
  const r=new RoadConstraint(roads,.92)
  r.reset(0,'tokyo')
  const start=r.step({x:0,z:0,vx:0,vz:0,heading:-Math.PI/2},0)
  assert.ok(start.x< -9 && start.x> -12 && Math.abs(start.z+2)<1)
  assert.equal(r.road.line.name,'道玄坂')
  assert.ok(Math.sin(start.heading)<-.96)
  roads.dispose()
})

test('the network timer stops before inflating a survey, retries only a stalled transfer and respects a cancelled journey',async t=>{
  const {readPacked}=await load('map/archive')
  const save={fetch,setTimeout,clearTimeout,DecompressionStream}
  t.after(()=>Object.assign(globalThis,save))
  const timers=new Set()
  globalThis.setTimeout=(cb,ms,...args)=>{
    if(ms!==6700&&ms!==11500)return save.setTimeout(cb,ms,...args)
    timers.add(cb)
    return cb
  }
  globalThis.clearTimeout=id=>{if(!timers.delete(id))save.clearTimeout(id)}
  const expected=atlas('gate')
  let decodes=0
  globalThis.DecompressionStream=class extends save.DecompressionStream{
    constructor(format) {
      super(format)
      assert.equal(timers.size,0)
      decodes++
    }
  }
  const ctrl=new AbortController()
  let calls=0
  globalThis.fetch=async(url,options)=>{
    calls++
    if(calls===1){
      assert.equal(timers.size,1)
      for(const trip of timers)trip()
      assert.equal(options.signal.aborted,true)
      throw options.signal.reason
    }
    return new Response(expected)
  }
  const raw=await readPacked('district.bin',ctrl.signal)
  assert.equal(unpackDistrict(raw).size,6)
  assert.equal(calls,2)
  assert.equal(decodes,1)
  assert.equal(timers.size,0)
  globalThis.fetch=async(url,{signal})=>{
    calls++
    ctrl.abort()
    assert.ok(signal.aborted)
    throw signal.reason
  }
  await assert.rejects(()=>readPacked('city.bin',ctrl.signal))
  assert.equal(calls,3)
  assert.equal(timers.size,0)
})

test('long spans · separate deck courses share exact end points below the driving surface',async()=>{
  const {Structure}=await load('visuals/structure')
  const {goldenGate,brooklynBridge}=await load('visuals/bridges')
  for(const [fn,width,length] of [[goldenGate,18.64,2010],[goldenGate,27.3,2014],[brooklynBridge,33.48,917]]) {
    const kit=new Structure()
    fn(kit)
    const {matrix}=kit.components().prism
    const joints=[]
    for(let i=0;i<matrix.length;i+=16){
      if(Math.abs(matrix[i]-width)>.001 || matrix[i+12]!==0)continue
      assert.ok(matrix[i+10]<=32)
      const centre=matrix[i+14],half=matrix[i+10]*.5
      joints.push([centre-half,centre+half])
    }
    assert.ok(joints.length>=32)
    assert.equal(joints[0][0],-length/2)
    assert.equal(joints.at(-1)[1],length/2)
    for(let i=1;i<joints.length;i++)assert.equal(joints[i][0],joints[i-1][1])
  }
})
