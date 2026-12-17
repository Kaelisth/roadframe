import { Matrix4,PerspectiveCamera,WebGLRenderTarget,type Scene,type WebGLRenderer } from 'three'

/** An auxiliary low-resolution view. Layer 1 has the geometry used in wet
 * reflections. Layer 2 adds the drivable surface. Neither draws UI, spray
 * or a second copy of any live mirror. Reuse the main shadow map. */
export class Auxiliary {
  readonly eye:PerspectiveCamera
  readonly projection=new Matrix4()
  private target?:WebGLRenderTarget
  constructor(readonly name:string,private width:number,private height:number,fov:number,far=176) {
    this.eye=new PerspectiveCamera(fov,width/height,.16,far)
    this.eye.name=name
    this.eye.layers.set(1)
    this.eye.layers.enable(2)
  }
  get image(){return this.target?.texture}
  capture(renderer:WebGLRenderer,scene:Scene) {
    const eye=this.eye
    eye.updateMatrixWorld()
    this.projection.multiplyMatrices(eye.projectionMatrix,eye.matrixWorldInverse)
    const save=renderer.getRenderTarget(),auto=renderer.autoClear,dirty=renderer.shadowMap.needsUpdate
    if(!this.target){
      this.target=new WebGLRenderTarget(this.width,this.height)
      this.target.texture.name=this.name
    }
    try{
      renderer.shadowMap.needsUpdate=false
      renderer.autoClear=true
      renderer.setRenderTarget(this.target)
      renderer.render(scene,eye)
      return this.target.texture
    } finally {
      renderer.autoClear=auto
      renderer.shadowMap.needsUpdate=dirty
      renderer.setRenderTarget(save)
    }
  }
  dispose(){
    this.target?.dispose()
    this.target=undefined
  }
}

export type AuxRender=(renderer:WebGLRenderer,scene:Scene,camera:PerspectiveCamera,high:boolean)=>void
