import { Color,InstancedBufferAttribute,InstancedMesh,Object3D,Vector3,type Camera,type Group } from 'three'
import { bodyGeometry,fleetPaint } from '../../vehicle/fleet'
import { bays } from '../../map/eldhusoya'
import { shadowFor } from '../caster'
import type { Lighting } from './skerries'

const models=[1,0,4,1,2,4,1,0,2,0,1]
const colors=[0x335873,0xe5e3dd,0x645448,0x577173,0x833636,0xefefec,0x26313f,0x627598,0xbeb9b2,0x212833,0x48585a]

export function parked(root:Group,light:Lighting){
  const g=bodyGeometry(),mat=fleetPaint(light.uniforms.night)
  const mesh=new InstancedMesh(g,mat,models.length)
  const motion=new InstancedBufferAttribute(new Float32Array(models.length*3),3)
  const pose=new Object3D(),color=new Color()
  g.setAttribute('aDrive',motion)
  mesh.name='Eldhusøya · parked vehicles'
  const slots=[0,1,2,4,6,7,10,11,13,15,17]
  for(const [j,id] of slots.entries()){
    const [x,z,y,yaw,rise,bank]=bays[id]
    const sign=j===2||j===4||j===9?-1:1
    pose.rotation.set(Math.atan(sign*rise),yaw+(sign<0?Math.PI:0)+(j%3-1)*.038,Math.atan(sign*bank),'YXZ')
    pose.position.set(x,y+.007,z)
    pose.updateMatrix()
    mesh.setMatrixAt(j,pose.matrix)
    mesh.setColorAt(j,color.setHex(colors[j]))
    motion.setXYZ(j,models[j],0,j===4?.276:0)
  }
  mesh.receiveShadow=mesh.castShadow=true
  mesh.customDepthMaterial=shadowFor(mat)
  mesh.computeBoundingSphere()
  root.add(mesh)
  const eye=new Vector3(),centre=new Vector3(224,7,-64)
  return {
    prepareView(camera:Camera,high:boolean){
      eye.setFromMatrixPosition(camera.matrixWorld)
      eye.sub(root.position)
      mesh.visible=camera.layers.isEnabled(0)&&eye.distanceTo(centre)<(high?427:216)
    },
    dispose(){root.remove(mesh);g.dispose();mesh.dispose();mat.dispose()},
  }
}
