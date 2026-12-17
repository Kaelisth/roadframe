import {
  HalfFloatType, LinearMipmapLinearFilter, PerspectiveCamera, UnsignedByteType, Vector3, WebGLCubeRenderTarget,
  type Object3D, type Scene, type Texture, type WebGLRenderer,
} from 'three'

// The GLES cubemap convention maps +X to (-z,-y). Using a positive field
// of view plus a rolled camera also gives the street culler a valid cone.
const faceAxes=[
  [1,0,0,0,-1,0],[-1,0,0,0,-1,0],[0,1,0,0,0,1],
  [0,-1,0,0,0,-1],[0,0,1,0,-1,0],[0,0,-1,0,-1,0],
] as const

/** Local colour probe. Publish only a complete six-sided exposure. While
 * cruising slowly the new one is built in a second, bounded target. A
 * shutter press finishes missing faces before the offscreen print. */
export class CoachMirror {
  readonly texture={value:null as Texture|null}
  readonly eye=new Vector3()
  readonly mix={value:0}
  private readonly next=new Vector3()
  private readonly camera=new PerspectiveCamera(90,1,.31,244)
  private front?:WebGLCubeRenderTarget
  private back?:WebGLCubeRenderTarget
  private cursor=0
  private version=-1
  private idle=0
  private frame=0
  private matches=false

  constructor(){
    this.camera.name='Clear coat · local surroundings'
    this.camera.layers.set(1)
    this.camera.layers.enable(2)
  }
  get allocated(){return !!(this.front||this.back)}
  invalidate(){
    this.cursor=this.idle=this.frame=0
    this.texture.value=null
    this.mix.value=0
    this.matches=false
  }
  update(renderer:WebGLRenderer,scene:Scene,body:Object3D,car:Vector3,revision:number,
    hdr:boolean,dt:number,speed:number,photo:boolean,print:boolean,scale:number) {
    const velocity=Math.abs(speed)
    const blend=photo?1:Math.max(0,Math.min(1,(17-velocity)/7))
    this.mix.value=0
    if(!blend || !body.visible){
      if(this.cursor || this.texture.value)this.invalidate()
      return
    }
    if(this.texture.value)this.mix.value=blend
    this.idle+=dt
    // A static view gets a slow refresh for moving vehicles and video
    // signs. A still photograph freezes the environment between changes.
    if(this.version!==revision)this.matches=false
    const delta=(this.eye.x-car.x)**2+(this.eye.z-car.z)**2
    const moving=velocity>.4 && !photo
    if(this.cursor===0 && this.matches && delta<(moving?1.96:.0625) &&
      (photo || this.idle<4.5))return
    if(!print && this.frame>0){this.frame--;return}
    if(this.cursor===0) {
      this.next.copy(car)
      this.next.y+=.982
      this.version=revision
    }
    const high=scale>=.84
    if(!this.back) {
      // A 128² RGBA16F cube with a full mip chain is 1 MiB. Both
      // allocations have the same size even across resolution changes.
      this.back=new WebGLCubeRenderTarget(128,{
        type:hdr?HalfFloatType:UnsignedByteType,generateMipmaps:false,minFilter:LinearMipmapLinearFilter,
        depthBuffer:true,stencilBuffer:false,
      })
      this.back.texture.name='Bodywork · city and terrain'
    }
    const current=renderer.getRenderTarget(),face=renderer.getActiveCubeFace(),mip=renderer.getActiveMipmapLevel()
    const auto=renderer.autoClear,dirty=renderer.shadowMap.needsUpdate,visible=body.visible
    const cam=this.camera
    try {
      renderer.shadowMap.needsUpdate=false
      renderer.autoClear=true
      body.visible=false
      do {
        const [x,y,z,a,b,c]=faceAxes[this.cursor]
        cam.up.set(a,b,c)
        cam.position.copy(this.next)
        cam.lookAt(this.next.x+x,this.next.y+y,this.next.z+z)
        cam.updateMatrixWorld()
        this.back.texture.generateMipmaps=this.cursor===5
        renderer.setRenderTarget(this.back,this.cursor)
        renderer.render(scene,cam)
        this.cursor++
      } while(print && this.cursor<6)
    } finally {
      body.visible=visible
      renderer.shadowMap.needsUpdate=dirty
      renderer.autoClear=auto
      renderer.setRenderTarget(current,face,mip)
    }
    if(this.cursor===6) {
      const prior=this.front
      this.front=this.back
      this.back=prior
      this.eye.copy(this.next)
      this.texture.value=this.front.texture
      this.mix.value=blend
      this.idle=this.cursor=0
      this.matches=this.version===revision
    }
    // At most one extra low-resolution view in a driving frame.
    this.frame=photo?0:this.texture.value?(high?2:4):(high?1:2)
  }
  dispose(){
    this.invalidate()
    this.front?.dispose()
    this.back?.dispose()
    this.front=this.back=undefined
  }
}
