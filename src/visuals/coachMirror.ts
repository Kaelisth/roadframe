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

function smooth(lo:number,hi:number,x:number) {
  const f=Math.min(1,Math.max(0,(x-lo)/(hi-lo)))
  return f*f*(3-2*f)
}

/** Six faces do not represent the same instant if the car moves during
 * capture. Use the local cube for parked/creeping detail and photographs,
 * and the continuous, world-anchored facade survey while driving. The
 * two existing captures double as a cross-fade pair during tile updates. */
export class CoachMirror {
  readonly texture={value:null as Texture|null}
  readonly eye=new Vector3()
  readonly previous={value:null as Texture|null}
  readonly previousEye=new Vector3()
  readonly transition={value:1}
  readonly mix={value:0}
  private readonly next=new Vector3()
  private readonly camera=new PerspectiveCamera(90,1,.31,244)
  private front?:WebGLCubeRenderTarget
  private back?:WebGLCubeRenderTarget
  private cursor=0
  private version=-1
  private exposure=0
  private progress=1
  private frame=0
  private matches=false

  constructor(){
    this.camera.name='Clear coat · local surroundings'
    this.camera.layers.set(1)
    this.camera.layers.enable(2)
  }
  get allocated(){return !!(this.front||this.back)}
  invalidate(){
    this.cursor=this.exposure=this.frame=0
    this.progress=this.transition.value=1
    this.previous.value=null
    this.texture.value=null
    this.mix.value=0
    this.matches=false
  }
  update(renderer:WebGLRenderer,scene:Scene,body:Object3D,car:Vector3,revision:number,
    hdr:boolean,dt:number,speed:number,photo:boolean,print:boolean,scale:number) {
    const velocity=Math.abs(speed)
    if(!body.visible){ this.invalidate(); return }
    // Parallax is reliable only near the captured position. Fade the probe
    // with both displacement and speed. Never display rolling cube swaps.
    const delta=this.texture.value?Math.hypot(this.eye.x-car.x,this.eye.y-car.y-.982,this.eye.z-car.z):Infinity
    const instant=print||photo
    const still=instant||velocity<.28
    const blend=instant?1:(1-smooth(.45,4.4,velocity))*(1-smooth(.085,1.35,delta))
    this.exposure=this.texture.value?Math.min(blend,this.exposure+Math.min(.12,dt*2.1)):0
    this.mix.value=this.exposure
    this.progress=instant?1:Math.min(1,this.progress+Math.min(.12,dt*2.2))
    this.transition.value=smooth(0,1,this.progress)
    if(this.progress===1)this.previous.value=null
    if(!still){
      this.frame=this.cursor=0
      // A different location needs a new *complete* cube at the next stop.
      if(delta>.12)this.matches=false
      return
    }
    if(this.version!==revision)this.matches=false
    if(this.cursor && (this.version!==revision || Math.hypot(this.next.x-car.x,this.next.z-car.z)>.12))this.cursor=0
    if(this.progress<1 || (!this.cursor && this.matches && delta<.12)) {
      if(instant && this.texture.value)this.mix.value=this.exposure=1
      return
    }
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
      if(!instant && this.texture.value && this.exposure>0){
        this.previous.value=this.texture.value
        this.previousEye.copy(this.eye)
        this.progress=this.transition.value=0
      } else if(instant) this.mix.value=this.exposure=1
      this.front=this.back
      this.back=prior
      this.eye.copy(this.next)
      this.texture.value=this.front.texture
      this.cursor=0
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
