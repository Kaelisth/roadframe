import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createServer} from 'vite'
import {PerspectiveCamera,Scene} from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {LocalFrame,SPAWN}=await load('core/geo')
const {locateSquare}=await load('map/square')
const {railX,coachAt,carsPerSet,StationLine}=await load('visuals/railway')
const map=JSON.parse(readFileSync('src/data/atlas/rail.json','utf8'))

test('the four rail curves agree with every map vertex and leave clearance for 3.15 m coach bodies',()=>{
  assert.equal(map.tracks.length,4)
  for(const [i,path] of map.tracks.entries()) for(const [x,z] of path) {
    assert.ok(Math.abs(railX(i,z*.1)-x*.1)<1e-6)
  }
  for(let i=0;i<3;i++) for(let k=-4100;k<580;k++) {
    const z=k/10
    assert.ok(railX(i+1,z)-railX(i,z)>3.15)
  }
  assert.deepEqual(map.hachiko,[208,488])
})

test('both directions stay on track, retain coupler spacing and never jump the visible part of their route',()=>{
  for(let track=0;track<2;track++) {
    const old=[]
    let visible=0
    for(let i=0;i<=1440;i++) {
      let last
      for(let j=0;j<carsPerSet;j++) {
        const out={}
        if(!coachAt(track,j,i*.1,out)) {old[j]=last=undefined; continue}
        visible++
        const {x,z,yaw}=out
        assert.ok(Math.abs(x-railX(track,z))<.4)
        assert.ok((track?1:-1)*Math.cos(yaw)>.968)
        if(old[j]) assert.ok(Math.hypot(old[j].x-x,old[j].z-z)<2.01)
        if(last) {
          const d=Math.hypot(last.x-x,last.z-z)
          assert.ok(d>=20.19 && d<20.89)
        }
        old[j]=last=out
      }
    }
    assert.ok(visible>3200)
  }
})

test('station line and sculpture follow the metre chart, hide behind the lens and retire shared GPU objects once',()=>{
  const scene=new Scene(),view=new PerspectiveCamera(55,1.52,.2,510)
  const lines=new StationLine(scene),local=new LocalFrame()
  const pose=locateSquare(local,42)
  lines.update(pose,.8)
  view.position.set(15,2.61,3)
  view.lookAt(70,6,3)
  view.updateMatrixWorld()
  lines.prepareView(view)
  const train=scene.getObjectByName('Shibuya · electric commuter trains')
  assert.ok(train.count>0)
  const old=new Float32Array(train.instanceMatrix.array)
  lines.update(pose,.8)
  lines.prepareView(view)
  assert.deepEqual(train.instanceMatrix.array,old)
  view.lookAt(-75,4,4)
  view.updateMatrixWorld()
  lines.prepareView(view)
  assert.equal(lines.root.visible,false)
  local.reset(SPAWN.lon+.024,SPAWN.lat+.009)
  const next=locateSquare(local,42)
  lines.update(next,.1)
  const statue=scene.getObjectByName('Hachikō · station square')
  assert.ok(Math.abs(statue.position.x-next.x-20.8*next.scale)<1e-7)
  assert.ok(Math.abs(statue.position.z-next.z-48.8*next.scale)<1e-7)
  const resources=new Map()
  scene.traverse(o=>{
    for(const item of [o.isInstancedMesh && o,o.geometry,o.material,o.customDepthMaterial]) {
      if(!item || resources.has(item)) continue
      resources.set(item,0)
      item.addEventListener('dispose',()=>resources.set(item,resources.get(item)+1))
    }
  })
  assert.ok(resources.size>8)
  lines.dispose()
  assert.ok([...resources.values()].every(n=>n===1))
  assert.equal(scene.children.length,0)
})
