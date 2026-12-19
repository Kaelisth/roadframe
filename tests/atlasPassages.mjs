/** Drive the two former shopfront obstructions near Shibuya station.
 * Use the shipped steering, drivetrain and contact solver. No rendering.
 * Run with node tests/atlasPassages.mjs from the project root. */
import assert from 'node:assert/strict'
import {RoadConstraint, RoadIndex, displayTiles, server} from './atlasWindows.mjs'

const {TestCar}=await server.ssrLoadModule('/src/vehicle/testCar.ts')
globalThis.window=new EventTarget()
globalThis.document=Object.assign(new EventTarget(),{createElement:()=>({getContext:()=>({
  createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},
})})})

function traverse(index,car,x,z,name){
  const h=index.nearest(x,z)
  assert.ok(h && h.distance<1)
  assert.equal(h.line.name,name)
  assert.equal(h.line.layer,0)
  const wall=new RoadConstraint(index,1.12)
  let passes=0,steps=0
  // A slip or interruption could start and end within a 50 ms frame.
  // Inspect every contact substep without changing the requested motion.
  const probe={
    get road(){return wall.road},
    step(m,dt){
      const p=wall.step(m,dt)
      assert.equal(wall.currentLayer,0)
      assert.equal(wall.road?.line.name,name)
      assert.ok(!p.sliding && !p.braking && !wall.recovering)
      const delta=Math.hypot(p.x-m.x,p.z-m.z)
      assert.ok(Math.abs(delta-Math.hypot(m.vx,m.vz)*dt)<.00002)
      steps++
      return p
    }
  }
  for(const direction of [-1,1])for(const hz of [20,60]){
    const tx=h.tx*direction,tz=h.tz*direction,heading=Math.atan2(tx,-tz)
    for(const speed of [30,60,120])for(const offset of [-1.35,0,1.35]){
      const start={x:h.x-9*tx-offset*tz,z:h.z-9*tz+offset*tx,heading,key:h.key,source:'archive',layer:0}
      assert.ok(wall.restore(start)!==undefined)
      car.reset(heading)
      car.position.x=start.x
      car.position.z=start.z
      car.speed=speed/3.6
      car.vx=car.speed*tx
      car.vz=car.speed*tz
      car.setInput('forward',true)
      let along=-9,closest=Infinity
      for(let i=0;i<4*hz && along<9;i++){
        const before=car.speed
        car.update(1/hz,probe)
        assert.ok(car.speed>=before-.001)
        const u=car.position.x-h.x,v=car.position.z-h.z
        closest=Math.min(closest,Math.hypot(u,v))
        const next=u*tx+v*tz
        assert.ok(next>along)
        along=next
      }
      assert.ok(along>=9 && closest<2,JSON.stringify({name,direction,hz,speed,offset,along,closest}))
      passes++
    }
  }
  console.log(JSON.stringify({name,passes,steps}))
}

let car,index
try {
  const {map,frame}=displayTiles('tokyo')
  index=new RoadIndex({onCenterlines(emit){
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++)emit(map.get(i+','+j))
    return ()=>{}
  }},frame)
  car=new TestCar()
  traverse(index,car,-18,70,'神宮通り')
  traverse(index,car,0,-110,'井ノ頭通り')
} finally {
  car?.dispose()
  index?.dispose()
  await server.close()
}
