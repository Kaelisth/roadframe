import {
  ACESFilmicToneMapping, Color, DirectionalLight, FogExp2, HalfFloatType, HemisphereLight, Mesh,
  MeshLambertMaterial, PerspectiveCamera, PlaneGeometry, Scene, UnsignedByteType, Vector2, Vector3,
  WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { atmospheres, makeReflectionMap, type LightingPreset } from '../visuals/atmosphere'
import type { Quality } from '../visuals/quality'

/** HDR city rendering and a damped chase camera in the current local metre frame. */
export class DrivingScene {
  readonly scene = new Scene()
  readonly renderer: WebGLRenderer
  readonly camera = new PerspectiveCamera(56,1,.35,2600)
  readonly composer: EffectComposer
  private readonly bloom = new UnrealBloomPass(new Vector2(1, 1), atmospheres.night.bloomStrength, 0.38, 1.0)
  private readonly sky = new HemisphereLight()
  private readonly sun = new DirectionalLight()
  private readonly background = new Color()
  private readonly fog = new FogExp2(atmospheres.night.background, atmospheres.night.fogDensity)
  private readonly hdr: boolean
  private readonly reflections = new Map<LightingPreset, WebGLRenderTarget>()
  private quality: Quality = 'high'
  private readonly ground = new Mesh(
    new PlaneGeometry(7000,7000).rotateX(-Math.PI/2),
    new MeshLambertMaterial(),
  )
  private readonly aim = new Vector3()
  private readonly nextAim = new Vector3()
  private readonly nextCamera = new Vector3()
  private readonly resizeObserver: ResizeObserver
  private initialized = false
  private closeFraming = 0

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, powerPreference: 'high-performance' })
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.renderer.info.autoReset = false
    this.hdr = this.renderer.extensions.has('EXT_color_buffer_float') ||
      this.renderer.extensions.has('EXT_color_buffer_half_float')
    this.scene.background = this.background
    this.scene.fog = this.fog
    this.ground.position.y = -.065
    this.scene.add(this.ground, this.sky, this.sun)

    // Older WebGL2 devices can still display the city through an LDR color target.
    const target = new WebGLRenderTarget(1, 1, { type: this.hdr ? HalfFloatType : UnsignedByteType })
    this.composer = new EffectComposer(this.renderer, target)
    this.bloom.enabled = this.hdr
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    // UnrealBloomPass extracts highlights at half resolution and blurs smaller mips.
    // These fullscreen passes never depth-test scene geometry.
    this.bloom.renderTargetBright.depthBuffer = false
    for (const target of [...this.bloom.renderTargetsHorizontal, ...this.bloom.renderTargetsVertical]) {
      target.depthBuffer = false
    }
    this.composer.addPass(this.bloom)
    this.composer.addPass(new OutputPass())
    this.setPreset('night')
    this.resizeObserver = new ResizeObserver(this.resize)
    this.resizeObserver.observe(canvas)
    this.resize()
  }
  setPreset(preset: LightingPreset) {
    const p = atmospheres[preset]
    if (this.hdr) {
      let reflection = this.reflections.get(preset)
      if (!reflection) {
        reflection = makeReflectionMap(this.renderer, preset)
        this.reflections.set(preset, reflection)
      }
      this.scene.environment = reflection.texture
    }
    this.background.setHex(p.background)
    this.fog.color.copy(this.background)
    this.fog.density = p.fogDensity
    this.sky.color.setHex(p.sky)
    this.sky.groundColor.setHex(p.bounce)
    this.sky.intensity = p.skyIntensity
    this.sun.color.setHex(p.sun)
    this.sun.intensity = p.sunIntensity
    this.sun.position.fromArray(p.sunPosition)
    this.ground.material.color.setHex(p.ground)
    this.scene.environmentIntensity = p.environmentIntensity
    this.renderer.toneMappingExposure = p.exposure
    this.bloom.strength = p.bloomStrength
  }

  setQuality(quality: Quality) {
    if (quality === this.quality) return
    this.quality = quality
    this.bloom.enabled = this.hdr && quality === 'high'
    if (!this.bloom.enabled) {
      // Release the previous full-size blur pyramid even at DPR 1, where the
      // quality change would otherwise keep its attachments allocated.
      this.bloom.renderTargetBright.dispose()
      for (const target of [...this.bloom.renderTargetsHorizontal, ...this.bloom.renderTargetsVertical]) target.dispose()
    }
    this.resize()
  }

  private readonly resize = () => {
    const width = Math.max(1,this.canvas.clientWidth)
    const height = Math.max(1,this.canvas.clientHeight)
    const ratio = Math.min(window.devicePixelRatio || 1, this.quality === 'high' ? 1.5 : 1.25)
    if (this.renderer.getPixelRatio() !== ratio) this.composer.setPixelRatio(ratio)
    this.renderer.setDrawingBufferSize(width, height, ratio)
    this.composer.setSize(width, height)
    this.camera.aspect = width/height
    this.camera.updateProjectionMatrix()
  }

  follow(car: Vector3, heading: number, dt: number, snap = false, speed = 0) {
    const s = Math.sin(heading), c = Math.cos(heading)
    // The stationary three-quarter view shows the coupe against the street.
    // Ease behind its rear axle as it accelerates, without switching cameras.
    const driving = Math.min(1, Math.abs(speed) / 8)
    this.closeFraming = snap ? driving : this.closeFraming +
      (driving - this.closeFraming) * (1 - Math.exp(-1.3 * dt))
    const targetFov = 56 + 9 * Math.min(1, Math.abs(speed) / (120 / 3.6))
    const fov = snap ? targetFov : this.camera.fov +
      (targetFov - this.camera.fov) * (1 - Math.exp(-3.2 * dt))
    if (Math.abs(fov - this.camera.fov) > 0.0001) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
    const back = 13.5 - 5 * this.closeFraming
    const side = -5.5 + 5.1 * this.closeFraming
    const height = 7 - 3.6 * this.closeFraming
    const lead = 5.5 - 1.2 * this.closeFraming
    const eye = 2.4 - 1.0 * this.closeFraming
    this.nextAim.set(car.x + s * lead, car.y + eye, car.z - c * lead)
    this.nextCamera.set(car.x - s * back + c * side, car.y + height, car.z + c * back + s * side)
    const weight = snap || !this.initialized ? 1 : 1 - Math.exp(-6.8*dt)
    this.camera.position.lerp(this.nextCamera,weight)
    this.aim.lerp(this.nextAim,weight)
    this.camera.lookAt(this.aim)
    this.ground.position.x = car.x
    this.ground.position.z = car.z
    this.initialized = true
  }

  /** Translate every persistent chase state in the same frame as the car/tiles. */
  shift(dx: number, dz: number) {
    for (const point of [this.camera.position,this.aim,this.nextAim,this.nextCamera,this.ground.position]) {
      point.x += dx
      point.z += dz
    }
  }
  render() {
    this.renderer.info.reset()
    this.composer.render()
  }
  dispose(releaseContext = true) {
    this.resizeObserver.disconnect()
    this.scene.environment = null
    for (const reflection of this.reflections.values()) reflection.dispose()
    this.reflections.clear()
    // r180 disposes the blur/composite materials in UnrealBloomPass.dispose(),
    // but leaves the extraction shader to its owner.
    this.bloom.materialHighPassFilter.dispose()
    for (const pass of this.composer.passes) pass.dispose()
    this.composer.dispose()
    this.ground.geometry.dispose()
    this.ground.material.dispose()
    this.scene.clear()
    this.renderer.dispose()
    if (releaseContext) this.renderer.forceContextLoss()
  }
}
