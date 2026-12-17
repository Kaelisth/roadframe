import {
  type Camera, Color, Frustum, Matrix4, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh,
  Object3D, Sphere, Vector3,
} from 'three'
import type { WalkPose } from '../map/footsteps'
import type { Sightline } from './sightline'
import { distantFigure,pedestrians } from './pedestrians'

const jackets=[0xf3ce76,0x51909a,0xbd4139,0xe9e4d4,0x526179,0x27716c,0x866b7c,0x233054,
  0xf39576,0x6897cc,0xebcbcc,0x24242d,0x979495,0xd59439,0x3d5972,0x454938]

/** One articulated draw. Mirrors and the driving lens see different subsets,
 * so write only the visible prefix with its matching gait and accessory seed. */
export class WalkerBatch {
  readonly model:ReturnType<typeof pedestrians>
  private readonly pose=new Object3D()
  private readonly frustum=new Frustum()
  private readonly projection=new Matrix4()
  private readonly bounds=new Sphere(new Vector3(),1.83)
  private readonly palette=jackets.map(n=>new Color(n))
  private readonly frame:InstancedBufferAttribute
  private readonly simple?:ReturnType<typeof distantFigure>
  readonly mesh:InstancedMesh
  constructor(private poses:WalkPose[],private seeds:readonly {seed:number}[],sightline?:Sightline,compact=false) {
    const model=this.model=pedestrians(true,compact)
    if (sightline) {
      const base=model.material.onBeforeCompile.bind(model.material)
      model.material.customProgramCacheKey=()=>'commuters-sight'
      model.material.onBeforeCompile=(s,r)=>{base(s,r);sightline.apply(s)}
    }
    const mesh=this.mesh=new InstancedMesh(model.geometry,model.material,poses.length)
    this.frame=new InstancedBufferAttribute(new Float32Array(poses.length*4),4).setUsage(DynamicDrawUsage)
    mesh.layers.enable(1)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.geometry.setAttribute('walkFrame',this.frame)
    if(!compact){
      // The mirror and overhead cameras see figures only a few pixels
      // high. Keep one draw with the very same instances, pose and dye.
      this.simple=distantFigure()
      this.simple.geometry.setAttribute('walkFrame',this.frame)
    }
    mesh.frustumCulled=false
    mesh.setColorAt(0,this.palette[0])
    mesh.instanceColor!.setUsage(DynamicDrawUsage)
  }

  castShadows(field:import('./travellingShade').TravellingShade,origin:Object3D=this.mesh){
    const {x,z}=origin.position
    for(let i=0;i<this.poses.length;i++)field.person(this.poses[i],this.seeds[i].seed,x,z,origin.scale.x)
  }

  prepareView(camera:Camera,range=Infinity,min=0) {
    const {mesh,poses}=this,o=this.pose
    mesh.updateWorldMatrix(true,false)
    this.frustum.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    let n=0,nearestSquared=Infinity
    for(let i=0;i<poses.length;i++) {
      const p=poses[i]
      const center=this.bounds.center.set(p.x,p.height+1,p.z).applyMatrix4(mesh.matrixWorld)
      const d2=center.distanceToSquared(camera.position)
      if(d2>=range*range||d2<min*min || !this.frustum.intersectsSphere(this.bounds)) continue
      nearestSquared=Math.min(nearestSquared,d2)
      this.frame.setXYZW(n,p.metres,p.gait,this.seeds[i].seed,i)
      mesh.setColorAt(n,this.palette[(i*7)%jackets.length])
      o.position.set(p.x,p.height,p.z)
      o.rotation.y=p.yaw
      o.updateMatrix()
      mesh.setMatrixAt(n++,o.matrix)
    }
    mesh.count=n
    if(!n) return
    if(this.simple) {
      const detail=camera.layers.isEnabled(0)&&nearestSquared<43*43
      const {geometry,dryCount}=this.simple
      geometry.setDrawRange(0,Number.isFinite(this.model.geometry.drawRange.count)?dryCount:Infinity)
      mesh.geometry=detail?this.model.geometry:geometry
    }
    for(const attr of [mesh.instanceMatrix,mesh.instanceColor!,this.frame]) {
      attr.clearUpdateRanges();attr.addUpdateRange(0,n*attr.itemSize);attr.needsUpdate=true
    }
  }
  dispose() {
    this.mesh.removeFromParent()
    this.mesh.dispose()
    this.simple?.geometry.dispose()
    this.model.geometry.dispose()
    this.model.material.dispose()
  }
}
