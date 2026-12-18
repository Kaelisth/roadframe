import {
  HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Matrix4, PerspectiveCamera, type Scene, type Texture, UnsignedByteType,
  Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three'

/** Only above-ground scenery participates. The road never samples an attachment
 * it is drawing into, and the single target is freed when it cannot be seen. */
export class StreetMirror {
  readonly projection = new Matrix4()
  private readonly eye = new PerspectiveCamera()
  private readonly aim = new Vector3()
  private buffer?: WebGLRenderTarget
  private lastFrame = -Infinity
  private readonly position = new Vector3()
  private readonly direction = new Vector3()
  private revision = -1
  private deck = NaN

  constructor(private readonly hdr: boolean, private readonly water=false) {
    this.eye.layers.set(1)
    this.eye.name = water?'Water reflection':'Street reflection'
  }

  invalidate() { this.lastFrame = -Infinity }

  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera, deck: number, revision: number, paused = false,normal?:Vector3,contact?:Vector3): Texture {
    const scale=this.water?.28:.46
    const height = Math.round(Math.min(this.water?240:364, renderer.domElement.height*scale))
    const width = Math.round(Math.min(this.water?480:800, renderer.domElement.width*scale))
    if (!this.buffer) {
      this.buffer = new WebGLRenderTarget(Math.max(1,width), Math.max(1,height), {
        type: this.hdr ? HalfFloatType : UnsignedByteType,
        generateMipmaps:this.water,
        minFilter:this.water?LinearMipmapLinearFilter:LinearFilter,
      })
      this.buffer.texture.name = this.water?'Water · reflected skyline':'Wet street · projected city'
    }
    const target = this.buffer
    if (target.width !== width || target.height !== height) {
      target.setSize(Math.max(1,width), Math.max(1,height))
      this.invalidate()
    }
    const now = performance.now()
    const forward = camera.getWorldDirection(this.aim)
    // Reproject the previous capture between movement samples. The shorter
    // interval while moving avoids lead/lag along the sides of the road.
    const displacement=this.position.distanceToSquared(camera.position)
    const heading=this.direction.dot(forward)
    const stationary=displacement<.006 && heading>.99998
    // At 330 km/h even a short timer can hide five metres of travel.
    // Limit spatial and angular drift as well as elapsed wall time.
    const aligned=!this.water || displacement<1.45**2 && heading>.99978
    const cacheable = revision === this.revision && Number.isFinite(this.lastFrame) &&
      Math.abs(deck-this.deck) < .025 && camera.aspect === this.eye.aspect &&
      Math.abs(Math.min(133,camera.fov*1.13)-this.eye.fov) < .3
    if (cacheable && aligned && (paused ? stationary : now-this.lastFrame < (this.water ? (stationary ? 230 : 63) : stationary ? 74 : 15))) return target.texture
    this.deck = deck

    this.lastFrame = now
    this.revision = revision
    this.position.copy(camera.position)
    this.direction.copy(forward)
    const eye = this.eye
    eye.position.copy(camera.position)
    if(normal&&contact){
      eye.position.addScaledVector(normal,2*(contact.dot(normal)-eye.position.dot(normal)))
      forward.reflect(normal)
      eye.up.copy(normal)
    }else{
      eye.position.y = deck*2-camera.position.y
      forward.y *= -1
      eye.up.set(0,1,0)
    }
    eye.lookAt(forward.add(eye.position))
    eye.aspect = camera.aspect
    eye.fov = Math.min(133,camera.fov*1.13)
    eye.near = .20
    eye.far = 2000
    eye.updateProjectionMatrix()
    eye.updateMatrixWorld()
    this.projection.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse)

    const old = renderer.getRenderTarget()
    const oldAutoClear = renderer.autoClear
    try {
      renderer.setRenderTarget(target)
      renderer.autoClear = true
      renderer.render(scene, eye)
    } finally {
      renderer.setRenderTarget(old)
      renderer.autoClear = oldAutoClear
    }
    return target.texture
  }

  dispose() {
    this.buffer?.dispose()
    this.buffer = undefined
    this.invalidate()
  }
}
