import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { Group, Object3D, Vector3 } from 'three'
const server=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false}})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {Grade}=await load('map/grade')
const {LocalFrame}=await load('core/geo')
const {departureByName}=await load('core/cities')
const {rides,services,period,cablePose}=await load('map/cableTimetable')
const {inCableDistrict,railAt,stops}=await load('map/california')
const {cableTransform,CableCars}=await load('visuals/cableCars')

const frame=new LocalFrame(-122.4014,37.7913)
const grade=Grade.at(frame)

test('the scenic street departure uses the financial district chart and leaves room for both tracks',()=>{
  const site=departureByName('nob-hill')
  const p=frame.toLocal(site.lon,site.lat)
  const rails=[railAt(0,p.x),railAt(1,p.x)]
  assert.equal(site.id,'san-francisco')
  assert.ok(Math.abs(p.x+635)<.2)
  assert.ok(Math.abs(rails[0].z-rails[1].z)>2.85)
  assert.ok(Math.abs(rails[0].heading-site.heading)<.01)
  assert.ok(grade.elevation(p.x,p.z)>63)
  const id=frame.tileAt(p.x,p.z)
  const corridor=inCableDistrict(id,frame.tileGroundSize(id))
  const along=(x)=>({x:corridor.x+scale(x),z:corridor.z+scale((railAt(0,x).z+railAt(1,x).z)*.5)})
  function scale(x){return corridor.scale*x}
  const a=along(-675),b=along(-582)
  assert.ok(corridor.serves(a,b))
  assert.ok(!corridor.serves(a,{x:a.x+.01,z:b.z+32}))
  assert.ok(!corridor.serves({x:a.x,z:a.z+12},{x:b.x,z:b.z+12}))
})

test('directional California Street timetable coasts, brakes, dwells and runs backwards on the other track',()=>{
  assert.equal(stops.length,35)
  for(let i=0;i<2;i++){
    const offset=i*rides[0].time
    assert.equal(rides[i].legs.length,17)
    for(const leg of rides[i].legs){
      const a=cablePose(offset+leg.start+.5),b=cablePose(offset+leg.departure-.25)
      assert.ok(a.waiting>4&&a.speed===0&&b.braking)
      assert.equal(a.way,i)
      assert.equal(a.x,b.x)
      assert.equal(a.stop,leg.name)
      const h=cablePose(offset+leg.departure+5)
      assert.ok(Math.sin(h.heading)*(1-2*i)>.95)
      assert.ok((h.x-a.x)*(1-2*i)>5 && h.speed>4)
      const c=cablePose(offset+leg.end-.001)
      assert.ok(c.speed<.002 && c.braking && Math.abs(c.x-leg.x-leg.dx)<.001)
      assert.ok(Math.abs(c.x-cablePose(offset+leg.end-.001+period).x)<1e-5)
    }
  }
})

test('trucks contact sloped rail heads and the fleet leaves safe gaps over a full cycle',()=>{
  const out=new Object3D()
  for(let t=0;t<period;t+=1.5){
    const poses=services.map(start=>cablePose(t+start))
    for(const p of poses) {
      for(const q of poses)if(p!==q && p.way===q.way)assert.ok(Math.abs(p.x-q.x)>12)
      cableTransform(out,grade,p)
      const axle=new Vector3(0,0,-2.677).applyMatrix4(out.matrix)
      assert.ok(Math.abs(axle.y-.377-grade.elevation(axle.x,axle.z))<.062)
      assert.ok(Math.abs(axle.z-railAt(p.way,axle.x).z)<.055)
    }
  }
})

test('one instanced cable car draw releases geometry, instance buffer, enamel and route board',t=>{
  const prev=globalThis.document
  globalThis.document={createElement:()=>({getContext:()=>({fillRect(){},fillText(){}})})}
  t.after(()=>{if(prev)globalThis.document=prev;else delete globalThis.document})
  const root=new Group(),fleet=new CableCars(root)
  fleet.update(0,1,true,-635,-93)
  assert.equal(root.children.length,2)
  const shadow=root.children[1]
  assert.equal(shadow.instanceMatrix,root.children[0].instanceMatrix)
  const batch=root.children[0]
  assert.equal(batch.count,2)
  assert.ok(batch.geometry.index.count<30000)
  const markers=new Set(batch.geometry.attributes.enamel.array)
  for(let i=0;i<=5;i++)assert.ok(markers.has(i))
  fleet.update(1,0,false,830,45)
  assert.equal(batch.count,0)
  const freed=[]
  for(const item of [batch,batch.geometry,batch.material,fleet.paint.map,shadow,shadow.geometry,shadow.material]) item.addEventListener('dispose',()=>freed.push(item))
  fleet.dispose()
  assert.equal(root.children.length,0)
  assert.equal(new Set(freed).size,7)
})
