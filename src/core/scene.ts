import {
  ACESFilmicToneMapping, Color, DirectionalLight, FogExp2, HalfFloatType, HemisphereLight, Mesh,
  MeshLambertMaterial, PerspectiveCamera, PlaneGeometry, Scene, UnsignedByteType, Vector2, Vector3,
  WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { atmospheres, composeAtmosphere, makeReflectionMap, type LightingPreset, type WeatherKind } from '../visuals/atmosphere'
import { RainField } from '../visuals/weather'
import { CinematicPost } from '../visuals/cinematicPass'
import type { Quality } from '../visuals/quality'
import { CameraRig, type CameraMode } from './cameraRig'
export type { CameraMode } from './cameraRig'

/** City rendering, weather and camera modes share the current local metre frame. */
export class DrivingScene {
  readonly scene = new Scene()
  readonly renderer: WebGLRenderer
  readonly camera = new PerspectiveCamera(56,1,.35,2600)
  readonly composer: EffectComposer
  private readonly cinematic: CinematicPost
  private cinematicEnabled = true
  private readonly bloom = new UnrealBloomPass(new Vector2(1, 1), atmospheres.night.bloomStrength, 0.38, 1.0)
  private readonly sky = new HemisphereLight()
  private readonly sun = new DirectionalLight()
  private readonly background = new Color()
  private readonly fog = new FogExp2(atmospheres.night.background, atmospheres.night.fogDensity)
  private readonly hdr: boolean
  private readonly reflections = new Map<LightingPreset, WebGLRenderTarget>()
  private readonly rain = new RainField(this.scene)
  private preset: LightingPreset = 'night'
  private weather: WeatherKind = 'clear'
  private quality: Quality = 'high'
  private readonly ground = new Mesh(
    new PlaneGeometry(7000,7000).rotateX(-Math.PI/2),
    new MeshLambertMaterial(),
  )
  private readonly rig = new CameraRig(this.camera)
  private readonly resizeObserver: ResizeObserver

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
    const output = new OutputPass()
    this.composer.addPass(output)
    this.cinematic = new CinematicPost(this.composer, output)
    this.cinematic.setActive(true)
    this.setPreset('night')
    this.resizeObserver = new ResizeObserver(this.resize)
    this.resizeObserver.observe(canvas)
    this.resize()
  }
  setPreset(preset: LightingPreset) {
    this.preset = preset
    if (this.hdr) {
      let reflection = this.reflections.get(preset)
      if (!reflection) {
        reflection = makeReflectionMap(this.renderer, preset)
        this.reflections.set(preset, reflection)
      }
      this.scene.environment = reflection.texture
    }
    this.applyAtmosphere()
  }

  setWeather(weather: WeatherKind) {
    this.weather = weather
    this.rain.setEnabled(weather === 'rain')
    this.applyAtmosphere()
  }

  updateWeather(dt: number) {
    this.rain.update(dt, this.camera.position)
  }

  private applyAtmosphere() {
    const p = composeAtmosphere(this.preset, this.weather)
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

  setCinematic(enabled: boolean) {
    this.cinematicEnabled = enabled
    this.cinematic.setActive(enabled && this.quality === 'high')
  }

  setQuality(quality: Quality) {
    if (quality === this.quality) return
    this.quality = quality
    this.cinematic.setActive(quality === 'high' && this.cinematicEnabled)
    this.rain.setQuality(quality)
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

  setCameraMode(mode: CameraMode) { this.rig.setMode(mode) }

  follow(car: Vector3, heading: number, dt: number, snap = false, speed = 0, driveSide: 1 | -1 = 1) {
    this.rig.follow(car, heading, dt, snap, speed, driveSide)
    this.cinematic.setSpeed(speed)
    this.ground.position.x = car.x
    this.ground.position.z = car.z
  }

  shift(dx: number, dz: number) {
    this.rig.shift(dx, dz)
    this.rain.shift(dx, dz)
    this.ground.position.x += dx
    this.ground.position.z += dz
  }
  render() {
    this.renderer.info.reset()
    this.composer.render()
  }
  dispose(releaseContext = true) {
    this.resizeObserver.disconnect()
    this.cinematic.dispose()
    this.rain.dispose()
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
