import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { Group, Scene, PerspectiveCamera, Vector3 } from 'three'

const server=await createServer({server:{middlewareMode:true,ws:false,hmr:false},appType:'custom'})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {LocalFrame,SPAWN}=await load('core/geo')
const {planCrowd,stepPedestrian}=await load('map/footsteps')
const {Crossings}=await load('map/crossings')
const {rhythm,zebraPaths,plazaTile,locateSquare,plazaStop}=await load('map/square')
const {Commuters}=await load('visuals/commuters')

test('both directions on five measured crossings clear before the next signal, with no jump at the wrap',()=>{
  const list=planCrowd()
  assert.equal(list.length,64)
  assert.equal(new Set(list.map(p=>p.crossing)).size,zebraPaths.length)
  const positions=list.map(()=>({}))
  let min=Infinity
  for(let i=0;i<rhythm.period*20;i++) {
    const clock=i/10
    for(const [j,p] of list.entries()) {
      const a=positions[j], x=a.x,z=a.z
      stepPedestrian(p,clock,a)
      if (i) assert.ok(Math.hypot(a.x-x,a.z-z)<.205)
      if(clock%rhythm.period<rhythm.start || clock%rhythm.period>=rhythm.end) {
        assert.equal(a.gait,0)
        assert.ok(a.height>.5)
      }
      for(let k=0;k<j;k++) {
        const b=positions[k]
        min=Math.min(min,(a.x-b.x)**2+(a.z-b.z)**2)
      }
    }
  }
  assert.ok(min>.92**2)
  for(const [j,p] of list.entries()) {
    const a=stepPedestrian(p,0,{}), b=positions[j]
    assert.ok(Math.hypot(a.x-b.x,a.z-b.z)<1e-7 && Math.cos(a.yaw-b.yaw)>.999)
  }
})

test('signal coordination survives pauses, removal, mock replacement and a change of metre frame',()=>{
  const frame=new LocalFrame(),signals=new Crossings(frame)
  const cell={root:new Group(),data:{id:plazaTile,source:'archive',furniture:{}}}
  signals.advance(0,[cell])
  const initial=signals.square.time
  assert.ok(initial>rhythm.start)
  signals.advance(0,[cell])
  assert.equal(signals.square.time,initial)
  assert.ok(signals.reserved(-35,0))
  const gap=signals.stop(-45,-7,.989,.147,.35,13,5)
  assert.ok(gap>9 && gap<12)
  assert.equal(signals.stop(-45,-7,.989,.147,.45,13,5),Infinity)
  assert.equal(plazaStop(4,-45,-7,.989,.147,5),Infinity)
  assert.ok(plazaStop(4,23,-34,-.26,.965,4)<10)
  assert.equal(plazaStop(24,23,-34,-.26,.965,4),Infinity)
  assert.ok(plazaStop(24,-45,-7,.989,.147,5)<12)
  frame.reset(SPAWN.lon,SPAWN.lat+.021)
  signals.invalidate()
  signals.advance(0,[cell])
  const pose=locateSquare(frame,initial)
  assert.ok(Math.abs(pose.z)>2000)
  const shifted=signals.stop(pose.x-45*pose.scale,pose.z-7*pose.scale,.989,.147,.35,13,5)
  assert.ok(Math.abs(shifted-gap*pose.scale)<1e-6)
  signals.invalidate()
  signals.advance(.1,[])
  assert.equal(signals.square,undefined)
  cell.data.source='mock'
  signals.invalidate()
  signals.advance(.1,[cell])
  assert.equal(signals.square,undefined)
})

test('commuters flow outside the player envelope, compact to the lens, and release their single moving batch',()=>{
  const scene=new Scene(),crowd=new Commuters(scene),mesh=crowd.mesh
  const plaza={x:0,z:0,time:0,scale:1},car={x:-21.78,z:-2.6}
  const camera=new PerspectiveCamera(60,1.6,.1,350)
  camera.position.set(-6,3.1,-2)
  camera.lookAt(new Vector3(-12,1,-3))
  camera.updateMatrixWorld()
  for(let i=0;i<180;i++) {
    plaza.time=rhythm.start+i*.16
    const yaw=i*.01,c=Math.cos(yaw),s=Math.sin(yaw)
    crowd.update(plaza,car,yaw,i%2===0)
    for(const p of crowd.poses) {
      const x=p.x-car.x,z=p.z-car.z
      assert.ok(Math.abs(x*c+z*s)>1.43 || Math.abs(x*s-z*c)>2.75)
    }
  }
  assert.equal(scene.children.length,1)
  assert.ok(mesh.count>50)
  const total=mesh.count
  crowd.prepareView(camera)
  assert.ok(mesh.count>0 && mesh.count<total)
  assert.equal(mesh.instanceColor.count,total)
  assert.ok(mesh.geometry.getAttribute('walkFrame').isInstancedBufferAttribute)
  let disposed=0
  for(const item of [mesh,mesh.geometry,mesh.material]) item.addEventListener('dispose',()=>disposed++)
  crowd.dispose()
  assert.equal(disposed,3)
  assert.equal(scene.children.length,0)
})

test('the close crowd uses continuous indexed clothing, feet, accessories and a separate wet draw range',async()=>{
  const {tailoredWalker}=await load('visuals/tailor')
  const {geometry:g,dryCount}=tailoredWalker()
  const {normal,position,joint}=g.attributes
  assert.equal(normal.count,position.count)
  assert.ok(position.array.every(Number.isFinite))
  assert.ok(normal.array.every(Number.isFinite))
  assert.ok([...new Set(joint.array)].length>=19)
  const indices=g.index.array
  assert.ok(indices.slice(0,dryCount).every(i=>joint.getX(i)!==8))
  assert.ok(indices.slice(dryCount).every(i=>joint.getX(i)===8))
  assert.ok(dryCount>0&&dryCount<indices.length)
  assert.ok(indices.length/3<3650&&position.count<2200)
  for(let i=0;i<indices.length;i+=3) {
    const a=indices[i],b=indices[i+1],c=indices[i+2]
    assert.ok(Math.max(a,b,c)<position.count)
    assert.ok(a!==b&&a!==c&&b!==c)
    assert.equal(joint.getX(a),joint.getX(b))
    assert.equal(joint.getX(a),joint.getX(c))
  }
  g.dispose()
})

test('rear view and distant lenses switch to the small crowd without losing gait, rain or disposing shared attributes early',async()=>{
  const {WalkerBatch}=await load('visuals/walkerBatch')
  const batch=new WalkerBatch([{height:.4,x:0,z:-3,yaw:0,metres:78,gait:.94}],[{seed:.12}])
  const eye=new PerspectiveCamera(60,1.3,.2,400)
  eye.updateMatrixWorld()
  batch.prepareView(eye)
  const detailed=batch.mesh.geometry
  assert.ok(detailed.index)
  eye.layers.set(1)
  batch.prepareView(eye)
  const small=batch.mesh.geometry
  assert.equal(small.attributes.walkFrame,detailed.attributes.walkFrame)
  assert.equal(small.attributes.walkFrame.getX(0),78)
  assert.ok(small.drawRange.count<detailed.drawRange.count/4)
  eye.layers.set(0)
  eye.position.z=85
  eye.updateMatrixWorld()
  batch.model.setRain(true)
  batch.prepareView(eye)
  assert.equal(batch.mesh.geometry,small)
  assert.equal(small.drawRange.count,Infinity)
  eye.position.z=0
  eye.updateMatrixWorld()
  batch.prepareView(eye)
  assert.equal(batch.mesh.geometry,detailed)
  assert.equal(detailed.drawRange.count,Infinity)
  let released=0
  for(const g of [detailed,small])g.addEventListener('dispose',()=>released++)
  batch.dispose()
  assert.equal(released,2)
})
