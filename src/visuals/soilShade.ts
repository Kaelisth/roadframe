import {
  DataTexture, LinearFilter, RedFormat, Vector3,
  type Camera,type Group,type InstancedMesh,type InstancedBufferAttribute,
} from 'three'

type Footprint={radius:number;strength:number;growth?:InstancedBufferAttribute}
const shapes=new WeakMap<InstancedMesh,Footprint>()
const size=512,span=124,scale=size/span

/** Instances may change LOD without changing the surface of the soil.
 * Register only geometry that is planted or buried. No extra draw. */
export function plant(mesh:InstancedMesh,radius:number,strength:number,growth?:InstancedBufferAttribute) {
  shapes.set(mesh,{radius,strength,growth})
}

export class SoilShade {
  readonly map={value:null as DataTexture|null}
  readonly frame={value:new Vector3()}
  private sx=0
  private sz=0
  private alpha=0
  private x=Infinity
  private z=Infinity
  private dx=0
  private dz=0
  private source?:Group
  private lighting=''

  setSun(direction:Vector3,lighting:string,weight:number) {
    if(lighting===this.lighting)return
    this.lighting=lighting
    const k=-1/Math.max(.37,direction.y)
    this.sx=direction.x*k
    this.sz=direction.z*k
    this.alpha=weight
    this.x=Infinity
  }

  private create(){
    const map=new DataTexture(new Uint8Array(size*size),size,size,RedFormat)
    map.name='Ground · soft contact at roots'
    map.minFilter=map.magFilter=LinearFilter
    return map
  }
  private print(a:Uint8Array,x:number,z:number,r:number,coefficient:number) {
    const left=Math.max(0,Math.ceil(x-r)),right=Math.min(size-1,Math.floor(x+r))
    const top=Math.max(0,Math.ceil(z-r)),bottom=Math.min(size-1,Math.floor(z+r))
    const k=1/(r*r)
    for(let j=top;j<=bottom;j++){
      const w=1-(z-j)**2*k
      for(let i=left;i<=right;i++){
        const u=w-(x-i)**2*k
        if(u<=0)continue
        const p=j*size+i
        // The same crown may be drawn by a stem and a cluster. A max
        // union keeps dense stands from turning into a black cut-out.
        a[p]=Math.max(a[p],coefficient*u*u*(3-2*u))
      }
    }
  }
  receive(camera:Camera,root?:Group) {
    if(camera.layers.isEnabled(2))return
    if(!root){this.release();return}
    const v=camera.matrixWorld.elements
    const x=(v[12]-root.position.x)/root.scale.x,z=(v[14]-root.position.z)/root.scale.x
    if(this.source===root && (this.x-x)**2+(this.z-z)**2<3.8**2 && (this.dx+v[8])**2+(this.dz+v[10])**2<.013)return
    this.x=x;this.z=z;this.dx=-v[8];this.dz=-v[10]
    this.source=root
    let bytes:Uint8Array|undefined
    // Forward bias uses part of the field beyond the bonnet. Keep the
    // chart snapped to texels so a moving camera never slides a shadow.
    const ox=Math.round((x+this.dx*24)*scale),oz=Math.round((z+this.dz*24)*scale)
    for(const node of root.children){
      const mesh=node as InstancedMesh,mark=shapes.get(mesh)
      if(!mark || !mesh.visible || !mesh.count)continue
      if(!bytes){
        const texture=this.map.value??=this.create()
        bytes=texture.image.data as Uint8Array
        bytes.fill(0)
      }
      const matrix=mesh.instanceMatrix.array
      for(let j=0;j<mesh.count;j++){
        const i=j*16,u=matrix[i+12]*scale-ox+255.5,w=matrix[i+14]*scale-oz+255.5
        if(u< -22||u>534||w< -22||w>534)continue
        const r=mark.growth?mark.growth.getX(j):Math.sqrt(matrix[i]**2+matrix[i+2]**2)
        const height=mark.growth?0:matrix[i+5]*scale
        const radius=Math.max(1.58,Math.min(24,r*mark.radius*scale))
        this.print(bytes,u,w,radius,mark.strength)
        if(this.alpha>0 && height>.9){
          const d=height*.34,sx=this.sx*d,sz=this.sz*d
          this.print(bytes,u+sx,w+sz,radius*.89,this.alpha*mark.strength*.85)
          if(sx*sx+sz*sz>3)this.print(bytes,u+1.83*sx,w+1.83*sz,radius*.72,this.alpha*mark.strength*.74)
        }
      }
    }
    if(bytes){
      this.frame.value.set(ox/scale,oz/scale,1/span)
      this.map.value!.needsUpdate=true
    }else this.frame.value.z=0
  }

  release(){
    this.map.value?.dispose()
    this.map.value=null
    this.source=undefined
    this.frame.value.z=0
    this.x=Infinity
  }
}
