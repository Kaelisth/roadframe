import { Group,Mesh,Vector3,type BufferGeometry,type PerspectiveCamera,type Scene } from 'three'
import type { DrivingSeat } from '../drivingSeat'
import { steeringWheel,glove,sleeve } from './grip'
import { upholstery } from './trim'
import { fascia } from './fascia'
import { instruments } from './instruments'
import { wiperPair } from './wiper'
import { formula } from './formula'
import { rearView } from './rearView'

/** Driver-space geometry faces the same way as the world camera. The main
 * depth, exposure, fog-independent local lights and SMAA process it with
 * the scene. No overlaid picture of a wheel, extra canvas or cockpit pass. */
export function binnacle(scene:Scene,model:DrivingSeat['model'],side:1|-1){
  if(model==='f6')return formula(scene,side)
  const root=new Group(),column=new Group()
  root.name='Driver · cockpit'
  const trim=upholstery()
  const thread=model==='vx'?0xe3aa6f:model==='r4'?0x4fc8bc:model==='s72'?0xdfb77d:model==='spyder'?0xe6ad71:model==='apex'?0xd7fb36:0xff6818
  const gauge=instruments(model,side),mirror=rearView(trim.material)
  const armsOnGlass=wiperPair(trim.material)
  const geometry:BufferGeometry[]=[]
  const make=(g:BufferGeometry,name:string,group:Group=root)=>{
    geometry.push(g)
    const part=new Mesh(g,trim.material)
    part.name='Driver · '+name
    group.add(part)
    return part
  }
  const cockpit=new Group()
  root.add(cockpit,mirror.mount,armsOnGlass.mount)
  cockpit.add(column,gauge.mesh)
  make(fascia(model,side,thread),'console',cockpit)
  column.position.set(0,-.381,-.609)
  column.rotation.x=-.208
  const wheel=make(steeringWheel(model,thread),'steering wheel',column)
  const arms=([-1,1] as const).map(sign=>{
    const hand=make(glove(sign,model,thread),sign>0?'right glove':'left glove',column)
    const arm=make(sleeve(sign),'gauntlet',column)
    return {sign,hand,arm}
  })
  scene.add(root)
  const offset=new Vector3()
  let pitch=0,roll=0,beforeSpeed=0,sway=0
  function update(camera:PerspectiveCamera,drive:DrivingSeat) {
    const {dt,speed,steering,throttle,braking,preset,cruise}=drive
    trim.ambient.value=preset==='day'?1.13:preset==='dusk'?.828:.365
    trim.glow.value=preset==='day'?.3:.74
    const t=Math.min(.05,dt)
    const force=dt>0?Math.max(-1,Math.min(1,(speed-beforeSpeed)/(t*15))):0
    const yaw=steering*Math.min(1,Math.abs(speed)*.12)
    pitch+=(force*.026-pitch)*(1-Math.exp(-9*t))
    roll+=(-yaw*.031-roll)*(1-Math.exp(-6*t))
    sway+=(-yaw*.023-sway)*(1-Math.exp(-9*t))
    beforeSpeed=speed
    root.position.copy(camera.position)
    root.quaternion.copy(camera.quaternion)
    // Lock the projective size against FOV expansion. Portrait keeps a
    // smaller, complete wheel and leaves the pedals accessible underneath.
    const factor=Math.tan(camera.fov*Math.PI/360)/Math.tan(35*Math.PI/180)
    root.scale.set(factor,factor,1)
    const narrow=Math.max(0,Math.min(1,(.99-camera.aspect)*1.8))
    column.position.y=-.381+.015*narrow
    cockpit.scale.set(1,.999,1+narrow*.41)
    cockpit.position.set(sway,-.109*narrow,pitch)
    cockpit.rotation.set(pitch*.35,0,roll)
    const spin=-steering*(model==='apex'?1.118:1.35)
    wheel.rotation.z=spin
    for(const {hand,arm,sign} of arms){
      const angle=spin*.82
      hand.rotation.z=angle
      arm.position.copy(offset.set(.24*sign,-.082,.03).applyQuaternion(hand.quaternion))
      arm.rotation.z=angle*.59
    }
    armsOnGlass.place(drive.wipe,side,camera.aspect)
    gauge.update(dt,speed,throttle,braking,cruise,drive.tach,drive.onboard,camera.aspect<1.5,drive.wingAngle)
    mirror.fit(camera.aspect,side,window.innerHeight<470)
    root.updateMatrixWorld()
  }
  return {
    model,side,root,update,render:mirror.render,
    dispose(){
      root.removeFromParent()
      mirror.dispose()
      armsOnGlass.dispose()
      gauge.dispose()
      for(const g of geometry)g.dispose()
      trim.material.dispose()
    },
  }
}
