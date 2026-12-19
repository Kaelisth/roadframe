import {
  ACESFilmicToneMapping, Color, DirectionalLight, FogExp2, HalfFloatType, HemisphereLight, Mesh,
  PCFSoftShadowMap, PerspectiveCamera, PlaneGeometry, Scene, UnsignedByteType, Vector2, Vector3,
  WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { ownRenderer } from './rendererOwner'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { VehiclePass } from '../visuals/vehiclePass'
import { StreetBloom } from '../visuals/bloom'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { atmospheres, composeAtmosphere, makeReflectionMap, type LightingPreset, type WeatherKind } from '../visuals/atmosphere'
import type { TileStream } from '../map/stream'
import { alignShadowGrid } from '../visuals/shadowGrid'
import { StreetMirror } from '../visuals/streetMirror'
import { GroundLight } from '../visuals/groundLight'
import { skyVector } from '../visuals/observatory'
import { CitySky, groundFinish } from '../visuals/sky'
import { Strait } from '../visuals/marin'
import { marinSurvey } from '../map/marin'
import { Landscape } from '../visuals/landscape'
import { TireSpray } from '../visuals/spray'
import { exposure, skyExposure } from '../map/bayBridge'
import { RainField } from '../visuals/weather'
import { CinematicPost, protectHighlights } from '../visuals/cinematicPass'
import { fitRoadAA } from '../visuals/roadAA'
import { pixelRatio, ResolutionBudget, type Quality } from '../visuals/quality'
import { PhotoLens, photoRatio, skyInPrint } from './photo'
import { OrbitInput } from './orbit'
import { hillside } from './hillside'
import { elevated, type Crossing } from '../map/eastRiver'
import type { Grade } from '../map/grade'
import { CameraRig, type CameraMode } from './cameraRig'
export type { CameraMode } from './cameraRig'

/** City rendering, weather and camera modes share the current local metre frame. */
export class DrivingScene {
  auxiliary?:import('../visuals/secondary').AuxRender
  lookingGlass?:import('../visuals/secondary').AuxRender
  coach?:{ body:import('three').Object3D; shell:import('three').Object3D; probe:import('../visuals/coachMirror').CoachMirror }
  private driveSpeed=0
  private driveDt=0
  private cameraMode:CameraMode='chase'
  readonly scene = new Scene()
  readonly renderer: WebGLRenderer
  readonly camera = new PerspectiveCamera(56,1,.35,2600)
  readonly composer: EffectComposer
  readonly output: OutputPass
  private readonly vehicle: VehiclePass
  private readonly cinematic: CinematicPost
  private cinematicEnabled = true
  private readonly bloom = new StreetBloom(new Vector2(1, 1), atmospheres.night.bloomStrength, 0.38, 1.0)
  private readonly sky = new HemisphereLight()
  private readonly sun = new DirectionalLight()
  private readonly background = new Color()
  private readonly fog = new FogExp2(atmospheres.night.background, atmospheres.night.fogDensity)
  private readonly hdr: boolean
  private readonly reflections = new Map<LightingPreset, WebGLRenderTarget>()
  cover=skyExposure
  private readonly rain = new RainField(this.scene)
  private spray?: TireSpray
  private land?:Landscape
  private strait?:Strait
  private lens?:PhotoLens
  private exposure=1
  private preset: LightingPreset = 'night'
  private weather: WeatherKind = 'clear'
  private quality: Quality = 'high'
  private readonly dome = new CitySky()
  readonly groundLight = new GroundLight()
  private readonly plaza = groundFinish(this.groundLight)
  private readonly mirror: StreetMirror
  private readonly waterMirror: StreetMirror
  private baseDensity:number = atmospheres.night.fogDensity
  inlet=false
  panorama=0
  private readonly budget = new ResolutionBudget()
  private departure=''
  private readonly lightDirection = new Vector3()
  private readonly shadowAnchor = new Vector3(Infinity,0,Infinity)
  private photoRevision = -1
  private shadowRevision = -1
  private deck = .35
  private readonly undercarriage=new Vector3()
  private readonly contactNormal=new Vector3(0,1,0)
  private readonly ground = new Mesh(
    new PlaneGeometry(7000,7000).rotateX(-Math.PI/2),
    this.plaza.material,
  )
  private readonly rig = new CameraRig(this.camera)
  private readonly orbit: OrbitInput
  private readonly releasePrivate:()=>void
  private readonly resizeObserver: ResizeObserver

  constructor(private readonly canvas: HTMLCanvasElement, context?: WebGL2RenderingContext) {
    const owner=ownRenderer(canvas,context,()=>new WebGLRenderer({ canvas, context, powerPreference: 'high-performance' }))
    this.renderer=owner.renderer
    this.releasePrivate=owner.dispose
    this.renderer.toneMapping = ACESFilmicToneMapping
    this.renderer.info.autoReset = false
    this.hdr = this.renderer.extensions.has('EXT_color_buffer_float') ||
      this.renderer.extensions.has('EXT_color_buffer_half_float')
    this.mirror = new StreetMirror(this.hdr)
    this.waterMirror = new StreetMirror(this.hdr,true)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = PCFSoftShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.sun.castShadow = true
    const shadowSize = window.matchMedia('(pointer: coarse)').matches ? 1024 : 1536
    this.sun.shadow.mapSize.set(shadowSize,shadowSize)
    Object.assign(this.sun.shadow.camera, {left:-86,right:86,top:86,bottom:-86,near:1,far:530})
    this.sun.shadow.camera.updateProjectionMatrix()
    this.sun.shadow.bias = -.00018
    this.sun.shadow.normalBias = .066
    this.sky.layers.enable(1)
    this.sun.layers.enable(1)
    this.scene.background = this.background
    this.scene.fog = this.fog
    this.ground.position.y = -.065
    this.ground.receiveShadow = true
    this.ground.layers.enable(2)
    this.scene.add(this.ground, this.sky, this.sun, this.sun.target, this.dome.mesh)

    // Older WebGL2 devices can still display the city through an LDR color target.
    const target = new WebGLRenderTarget(1, 1, { type: this.hdr ? HalfFloatType : UnsignedByteType })
    this.composer = new EffectComposer(this.renderer, target)
    this.bloom.enabled = this.hdr
    protectHighlights(this.bloom)
    this.vehicle=new VehiclePass(this.scene,this.camera,[this.sun,this.sky])
    this.composer.addPass(this.vehicle)
    // UnrealBloomPass extracts highlights at half resolution and blurs smaller mips.
    // These fullscreen passes never depth-test scene geometry.
    this.bloom.renderTargetBright.depthBuffer = false
    for (const target of [...this.bloom.renderTargetsHorizontal, ...this.bloom.renderTargetsVertical]) {
      target.depthBuffer = false
    }
    this.composer.addPass(this.bloom)
    const output = this.output = new OutputPass()
    const resolve=fitRoadAA(output)
    // The composer supplies the physical target size on both shutter
    // captures and adaptive scale changes, including restored frames.
    output.setSize=(w,h)=>resolve(this.quality==='fast',Math.floor(w),Math.floor(h))
    this.composer.addPass(output)
    this.cinematic = new CinematicPost(this.composer, output, this.camera)
    this.cinematic.setActive(true)
    this.setPreset('night')
    this.orbit = new OrbitInput(canvas,this.rig)
    this.resizeObserver = new ResizeObserver(this.resize)
    this.resizeObserver.observe(canvas)
    this.resize()
  }
  setPreset(preset: LightingPreset) {
    const changed=this.preset!==preset
    this.preset = preset
    if (this.hdr) {
      let reflection = this.reflections.get(preset)
      if (!reflection) {
        reflection = makeReflectionMap(this.renderer, preset)
        this.reflections.set(preset, reflection)
      }
      this.scene.environment = reflection.texture
    }
    this.applyAtmosphere(changed)
  }

  setWeather(weather: WeatherKind) {
    this.weather = weather
    this.rain.setEnabled(weather === 'rain')
    this.applyAtmosphere()
  }

  glass(seconds:number,side:number,speed:number) {
    return this.cinematic.setGlass(seconds,side,speed)
  }

  updateWeather(dt: number) {
    this.dome.advance(dt,this.quality==='high')
    this.rain.setEnabled(this.weather==='rain' && this.cover.shelter<.999)
    this.rain.streaks.material.opacity=.38*(1-this.cover.shelter)
    this.rain.update(dt, this.camera.position)
  }

  updateSpray(dt:number, car:Vector3, heading:number, speed:number, braking:boolean, wet:boolean, smoke?:number) {
    if ((!wet && smoke===undefined) || this.quality==='fast') {
      this.clearSpray()
      return
    }
    if (!this.spray && speed > 4 && (wet || smoke)) this.spray = new TireSpray(this.scene)
    this.spray?.update(dt,car,heading,speed,atmospheres[this.preset].nightFactor,braking,wet?undefined:smoke)
    if(!wet && !smoke && !this.spray?.points.visible)this.clearSpray()
  }

  private clearSpray() {
    this.spray?.dispose()
    this.spray = undefined
  }

  private applyAtmosphere(syncPhoto=false) {
    const p = composeAtmosphere(this.preset, this.weather)
    this.background.setHex(p.background)
    const coast=this.departure==='atlantic'||this.departure==='vevang'||this.departure==='karvag'
    const desert=this.departure==='monument'
    const alpine=this.departure==='furka'||this.departure==='gletsch'||this.departure==='belvedere'
    const clear=this.weather==='clear'
    if(coast&&clear)this.background.setHex(this.preset==='day'?0xbdd6e4:this.preset==='night'?0x203355:0xf5ad8b)
    if(desert && clear)this.background.setHex(this.preset==='day'?0xa5bfd5:this.preset==='night'?0x282f4b:0xf3a17b)
    this.fog.color.copy(this.background)
    this.baseDensity = this.fog.density = p.fogDensity*(this.lens?.haze??100)*.01
    this.groundLight.chart.w = p.nightFactor
    this.sky.color.setHex(p.sky)
    this.sky.groundColor.setHex(p.bounce)
    this.sky.intensity = p.skyIntensity
    this.sun.color.setHex(p.sun)
    this.sun.intensity = p.sunIntensity
    this.lightDirection.fromArray(p.sunPosition).normalize()
    if(coast){
      if(this.preset==='dusk'){
        skyVector(254.3,5.43,this.lightDirection)
        this.sun.intensity*=1.28
        this.sky.intensity*=.97
      }else if(this.preset==='day'){
        skyVector(198.,43.,this.lightDirection)
      }else{
        skyVector(222.,14.45,this.lightDirection)
        this.sky.intensity*=.93
      }
    }
    if(desert){
      if(this.preset==='dusk'){
        skyVector(234.55,4.36,this.lightDirection)
        this.sun.intensity*=1.25
      }else if(this.preset==='night'){
        skyVector(234.54,4.47,this.lightDirection)
        this.sky.intensity*=.927
      }
    }
    if(alpine&&this.preset==='day'){
      // A summer afternoon from the west, with the north-facing glacier
      // in cool shadow and the valley facade picked out by direct light.
      this.lightDirection.set(-78,79,14).normalize()
      this.sun.intensity*=1.052
      this.sky.intensity*=.93
    }
    if(this.lens){
      if(syncPhoto)this.lens.setSource(this.lightDirection)
      const base=this.lightDirection.y
      skyVector(this.lens.azimuth,this.lens.altitude,this.lightDirection)
      this.sun.intensity*=(.73+.34*this.lightDirection.y)/(.73+.34*base)
    }
    this.photoRevision=this.lens?.lightVersion??-1
    this.dome.compose(this.lens?.clouds??100,this.lens?.hours??0)
    this.scene.environmentRotation.y=Math.atan2(p.sunPosition[2],p.sunPosition[0])
      -Math.atan2(this.lightDirection.z,this.lightDirection.x)
    this.coach?.probe.invalidate()
    this.cinematic.coach?.reset()
    this.dome.set(this.preset, this.weather, this.background, this.lightDirection)
    this.shadowRevision = -1
    this.mirror.invalidate()
    this.waterMirror.invalidate()
    this.ground.material.color.setHex(p.ground)
    this.scene.environmentIntensity = p.environmentIntensity
    this.exposure=p.exposure
    this.renderer.toneMappingExposure = this.exposure*2**(this.lens?.ev??0)
    this.bloom.strength = p.bloomStrength
  }

  setCinematic(enabled: boolean) {
    this.cinematicEnabled = enabled
    this.cinematic.setActive(enabled && this.quality === 'high')
  }

  setQuality(quality: Quality) {
    if (quality === this.quality) return
    this.quality = quality
    if(quality==='fast')this.vehicle.release()
    this.plaza.land.enable(this.plaza.valley.value && quality==='high')
    this.budget.reset()
    this.cinematic.setActive(quality === 'high' && this.cinematicEnabled)
    this.rain.setQuality(quality)
    this.sun.castShadow = quality === 'high'
    this.renderer.shadowMap.enabled = this.sun.castShadow
    this.shadowRevision = -1
    if (!this.sun.castShadow) {
      this.coach?.probe.dispose()
      this.groundLight.moving.dispose()
      this.sun.shadow.map?.dispose()
      this.sun.shadow.map = null
      this.mirror.dispose()
    }
    this.bloom.enabled = this.hdr && quality === 'high'
    if (!this.bloom.enabled) {
      // Release the previous full-size blur pyramid even at DPR 1, where the
      // quality change would otherwise keep its attachments allocated.
      this.bloom.renderTargetBright.dispose()
      for (const target of [...this.bloom.renderTargetsHorizontal, ...this.bloom.renderTargetsVertical]) target.dispose()
    }
    this.resize()
  }

  adapt(duration: number, driving: boolean) {
    if (this.budget.track(duration,driving)) this.resize()
  }

  private readonly resize = () => {
    const width = Math.max(1,this.canvas.clientWidth)
    const height = Math.max(1,this.canvas.clientHeight)
    const ratio = pixelRatio(this.quality,width,height,window.devicePixelRatio,this.budget.scale,this.renderer.capabilities.maxTextureSize)
    if (this.renderer.getPixelRatio() !== ratio) this.composer.setPixelRatio(ratio)
    this.renderer.setDrawingBufferSize(width, height, ratio)
    this.composer.setSize(width, height)
    this.camera.aspect = width/height
    this.camera.updateProjectionMatrix()
  }

  beginPhoto(car:Vector3,heading:number,onFoot=false) {
    if(!this.lens){
      this.lens=new PhotoLens(this.camera,car,heading,onFoot)
      this.lens.setSource(this.lightDirection)
      this.photoRevision=this.lens.lightVersion
    }
    this.orbit.release()
    return this.lens
  }

  endPhoto() {
    if(!this.lens) return
    this.camera.fov=this.lens.projectionFov
    this.camera.updateProjectionMatrix()
    this.lens=undefined
    this.applyAtmosphere()
    this.cinematic.setFocus(1,0)
    this.refreshScenery()
  }

  /** Draw the shutter frame before copying it. This works with the normal
   * non-preserved WebGL buffer. Only the detached 2D print survives a
   * resize and the caller can encode it asynchronously. */
  takePhoto(stream:TileStream,wet:boolean,revision:number,car:Vector3) {
    if(!this.lens) throw new Error('No active photo lens')
    const w=Math.max(1,this.canvas.clientWidth),h=Math.max(1,this.canvas.clientHeight)
    const gl=this.renderer.getContext()
    if (gl.isContextLost()) throw new Error('Renderer unavailable')
    const limit=Math.min(this.renderer.capabilities.maxTextureSize,gl.getParameter(gl.MAX_RENDERBUFFER_SIZE))
    const ratio=photoRatio(w,h,this.quality==='high',limit)
    const print=document.createElement('canvas')
    try {
      this.composer.setPixelRatio(ratio)
      this.renderer.setDrawingBufferSize(w,h,ratio)
      this.composer.setSize(w,h)
      this.camera.aspect=w/h
      this.camera.updateProjectionMatrix()
      this.focus(car)
      this.refreshScenery()
      this.render(stream,wet,revision,true,true)
      print.width=this.canvas.width
      print.height=this.canvas.height
      const ctx=print.getContext('2d',{alpha:false})
      if (!ctx || gl.isContextLost()) throw new Error('Capture buffer unavailable')
      ctx.drawImage(this.canvas,0,0)
      return print
    } finally {
      this.dome?.transport.endPrint()
      this.resize()
      this.refreshScenery()
      // A buffer resize clears the onscreen frame. Restore it even if
      // another animation frame will be throttled by the browser.
      if (!gl.isContextLost()) this.render(stream,wet,revision,true)
    }
  }

  private focus(car:Vector3) {
    const lens=this.lens!
    if(this.photoRevision!==lens.lightVersion)this.applyAtmosphere()
    lens.compose(this.camera,car)
    this.renderer.toneMappingExposure=this.exposure*2**lens.ev
    this.cinematic.setSpeed(0)
    this.cinematic.setFocus(lens.showCar?lens.focus:450,lens.aperture)
  }

  prepareTerrain(camera:import('three').Camera){this.land?.prepareView(camera)}
  get soilShade(){
    if(!this.land || this.quality!=='high')return
    const shade=this.land.shade
    const ambient=this.weather==='clear'?1:this.weather==='rain'?.46:.21
    shade.setSun(this.lightDirection,this.preset+this.weather+this.photoRevision,this.preset==='night'?0:ambient)
    return shade
  }

  setGrade(grade?:Grade) {
    if(this.rig.grade===grade)return
    this.rig.grade=grade
    this.plaza.valley.value=!!grade?.valley
    if(grade?.valley)this.plaza.survey.set((grade.lowX+grade.highX)*.5,(grade.lowZ+grade.highZ)*.5,1/(grade.highX-grade.lowX))
    this.plaza.land.enable(this.plaza.valley.value && this.quality==='high')
    if(grade?.marin && this.strait?.chart===grade.marin){
      this.strait.rebase(grade)
      this.refreshScenery()
      return
    }
    if(grade?.relief && this.land?.survey===grade.relief){
      this.land!.rebase(grade)
      this.refreshScenery()
      return
    }
    this.ground.geometry.dispose()
    this.land?.dispose()
    this.strait?.dispose()
    const coast=grade?.marin&&marinSurvey()
    this.strait=grade&&coast?new Strait(this.scene,grade,coast):undefined
    this.land=grade?.relief?new Landscape(this.scene,grade,this.dome.transport.shadow):undefined
    this.ground.visible=!(this.land||this.strait)
    this.ground.geometry=hillside(this.ground.visible?grade:undefined)
    if(!grade)this.contactNormal.set(0,1,0)
    this.ground.position.x=this.ground.position.z=0
    this.refreshScenery()
  }

  arrive(id:string,latitude=35.6595) {
    this.rig.arrive(id)
    this.departure=id
    this.dome.vapour.reset()
    this.dome.place(latitude,id)
    this.applyAtmosphere()
  }

  baseMap(root?:import('three').Group,radius=0) {
    const p=this.plaza.regional
    if(!root){p.z=0;return}
    p.set(root.position.x,root.position.z,(root.scale.x*radius)**2)
  }

  get cloudsShadow(){return this.dome.transport.shadow}
  get keyLight(){return this.lightDirection}
  setOpenWheel(open:boolean) {this.rig.setOpenWheel(open)}
  setCameraMode(mode: CameraMode) { this.cameraMode=mode;this.rig.setMode(mode) }

  /** The car stays in the parking bay. Move the view and its local
   * shadow volume, without changing the road origin or vehicle pose. */
  walk(p:Vector3,heading:number,pitch:number,fov:number,dt:number){
    this.driveSpeed=0
    this.driveDt=dt
    this.cinematic.setSpeed(0)
    this.undercarriage.copy(p)
    this.deck=p.y-1.624
    if(this.lens){this.focus(p);return}
    this.camera.position.copy(p)
    this.camera.rotation.set(pitch,-heading,0,'YXZ')
    if(Math.abs(this.camera.fov-fov)>.001){
      this.camera.fov=fov
      this.camera.updateProjectionMatrix()
    }
    this.camera.updateMatrixWorld()
  }

  follow(car: Vector3, heading: number, dt: number, snap = false, speed = 0, driveSide: 1 | -1 = 1, roadWidth = 8,crossing?:Crossing) {
    this.rig.crossing=crossing
    this.cover=this.rig.grade?.lap?.exposure(car)??exposure(crossing,car)
    this.driveSpeed=speed
    this.driveDt=dt
    if (snap) {
      this.coach?.probe.invalidate()
      this.cinematic.coach?.reset()
      this.clearSpray()
      this.plaza.offset.set(0,0)
      this.orbit.release()
      this.mirror.invalidate()
      this.waterMirror.invalidate()
      this.shadowRevision = -1
    }
    if(this.lens) this.focus(car)
    else {
      this.rig.follow(car, heading, dt, snap, speed, driveSide, roadWidth)
      this.orbit.update()
      this.cinematic.setSpeed(speed)
    }
    this.deck = car.y
    this.undercarriage.copy(car)
    this.strait?.update(this.quality==='high',dt)
    this.land?.update(car.x,car.z,this.quality==='high',this.preset)
    const g=this.rig.grade
    if(g&&!crossing) {
      this.contactNormal.set(-g.rise(car.x,car.z,1,0,3.8),1,-g.rise(car.x,car.z,0,1,3.8)).normalize()
    }else{
      if(crossing) {
        const h=(x:number,z:number)=>elevated(crossing,x,z)+(g?.elevation(x,z)??0)
        this.contactNormal.set(h(car.x-1,car.z)-h(car.x+1,car.z),2,h(car.x,car.z-1)-h(car.x,car.z+1)).normalize()
      }else this.contactNormal.set(0,1,0)
      if(!g){
        this.ground.position.x = car.x
        this.ground.position.z = car.z
      }
    }
  }

  shift(dx: number, dz: number) {
    this.coach?.probe.invalidate()
    this.rig.shift(dx, dz)
    this.rain.shift(dx, dz)
    this.dome.vapour.shift(dx,dz)
    this.spray?.shift(dx, dz)
    this.plaza.offset.x -= dx
    this.plaza.offset.y -= dz
    this.shadowRevision = -1
    this.mirror.invalidate()
    this.waterMirror.invalidate()
    this.ground.position.x += dx
    this.ground.position.z += dz
  }
  /** CPU meshes and image textures survive context loss. Rendered PMREMs,
   * depth maps and the planar reflection contain no pixels after restoration. */
  restore() {
    this.dome.transport.clear()
    this.vehicle.release()
    this.cinematic.coach?.dispose()
    this.coach?.probe.dispose()
    this.scene.environment = null
    for (const map of this.reflections.values()) map.dispose()
    this.reflections.clear()
    this.mirror.dispose()
    this.waterMirror.dispose()
    this.sun.shadow.map?.dispose()
    this.sun.shadow.map = null
    this.groundLight.invalidate()
    this.groundLight.moving.dispose()
    this.renderer.info.autoReset = false
    this.refreshScenery()
    this.resize()
    this.setPreset(this.preset)
  }

  refreshScenery() {
    this.mirror.invalidate()
    this.waterMirror.invalidate()
    this.shadowRevision = -1
  }

  render(stream: TileStream, wet: boolean, revision: number, paused = false, print=false) {
    this.renderer.info.reset()
    this.groundLight.moving.render(this.renderer)
    this.dome.pixelScale(this.canvas.height)
    this.dome.mesh.position.copy(this.camera.position)
    const p = this.undercarriage
    const waterDepth=stream.basinFrame(this.plaza.basin)||(this.inlet&&this.cover.tunnel<.1?(stream.atlantic?.022:stream.circuit&&stream.circuit!=='monaco'?4.37:-.126):0)
    // Downward drone photographs can reuse the preview sky. Its shadow
    // transport still runs. Keep print-quality skies in planar reflections.
    const sky=print && (!this.lens?.flight || waterDepth || wet&&this.camera.position.y-this.deck<22 ||
      skyInPrint(this.camera))
    this.dome.prepare(this.renderer,this.camera.position,!!sky)
    if(this.land?.survey.volcano)this.land.setLake(stream.lakeMaterial)
    this.strait?.setLake(stream.lakeMaterial)
    const floor=this.ground
    // Both sides of the Tokyo Bay shoreline are surveyed. The generic
    // paving apron at -65 mm would cover its -125 mm quay and even
    // fill the water directly below the car. Keep the fallback until
    // the entire basin has been attached, and restore it on departure.
    floor.visible=!this.land&&!this.strait&&!(this.inlet&&(stream.atlantic||stream.circuit&&stream.circuit!=='monaco'))
    if(floor.visible)floor.geometry.userData.restrict?.(this.camera.position.x-floor.position.x,this.camera.position.z-floor.position.z,this.plaza.regional.z>3e7)
    const visibility=this.weather==='fog'?0:this.weather==='rain'?.65:1
    this.fog.density=this.baseDensity*(1-visibility*(stream.atlantic?.63:this.strait?.55:this.land?.46:.22*this.panorama))
    stream.sightline.update(this.camera, p.x, this.deck, p.z,!!this.lens)
    // Static local casters. Snap the light volume to a grid instead of paying
    // for a city-wide shadow pass on every frame or following suspension bob.
    if (revision !== this.shadowRevision || p.distanceToSquared(this.shadowAnchor) > 18**2) {
      this.shadowRevision = revision
      this.shadowAnchor.set(Math.round(p.x/12)*12,Math.round(p.y/6)*6, Math.round(p.z/12)*12)
      alignShadowGrid(this.shadowAnchor,this.plaza.offset,this.lightDirection,this.sun.shadow)
      this.sun.target.position.copy(this.shadowAnchor)
      this.sun.position.copy(this.shadowAnchor).addScaledVector(this.lightDirection,285)
      this.renderer.shadowMap.needsUpdate = this.sun.castShadow
    }
    this.camera.updateMatrixWorld()
    const coat=this.coach
    // A wheel-height cube probe is not visible from a distant aerial
    // camera. Keep it on tight telephoto shots and in the chase rig.
    const nearPaint=this.camera.position.distanceToSquared(p)*Math.tan(this.camera.fov*Math.PI/360)**2<37**2
    if(coat && nearPaint && this.quality==='high' && (this.lens?this.lens.showCar:this.cameraMode==='chase')) {
      stream.setStreetReflection(null)
      stream.setWaterReflection(null)
      coat.probe.update(this.renderer,this.scene,coat.body,p,revision,this.hdr,paused?0:this.driveDt,
        this.driveSpeed,!!this.lens,print,this.budget.scale)
    } else if(coat?.probe.allocated)coat.probe.dispose()
    if(this.auxiliary||this.lookingGlass) {
      stream.setStreetReflection(null)
      stream.setWaterReflection(null)
      this.auxiliary?.(this.renderer,this.scene,this.camera,this.quality==='high')
      this.lookingGlass?.(this.renderer,this.scene,this.camera,this.quality==='high')
    }
    if (waterDepth && this.quality==='high' && this.weather!=='fog' && this.panorama>.25) {
      stream.prepareView(this.camera,this.fog.density)
      const map=this.waterMirror.render(this.renderer,this.scene,this.camera,-waterDepth,revision,paused)
      const strength=Math.min(1,(this.panorama-.25)/.30)
      stream.setWaterReflection(map,this.waterMirror.projection,strength*strength*(3-2*strength))
    } else {
      this.waterMirror.dispose()
      stream.setWaterReflection(null)
    }
    if (wet && this.quality === 'high' && this.camera.position.y-this.deck < 22) {
      stream.prepareView(this.camera,this.fog.density)
      const map = this.mirror.render(this.renderer, this.scene, this.camera, this.deck, revision, paused,this.contactNormal,p)
      stream.setStreetReflection(map, this.mirror.projection)
    } else {
      this.mirror.dispose()
      stream.setStreetReflection(null)
    }
    const chase=!this.lens && nearPaint && this.cameraMode==='chase' && coat?.body.visible
    this.vehicle.economical=this.quality==='fast'
    this.vehicle.subject=chase && (!this.vehicle.economical||this.budget.scale>=.86)?coat.body:undefined
    const history=this.cinematic.coach
    history?.prepare(this.composer.readBuffer,this.camera,chase?coat?.shell:undefined,this.driveDt)
    this.composer.render()
    // SMAA and grading each swap once. The first result is still in the
    // write buffer, before vignette and peripheral blur are applied.
    history?.capture(this.renderer,this.composer.writeBuffer)
  }
  dispose(releaseContext = true) {
    this.orbit.dispose()
    this.resizeObserver.disconnect()
    this.cinematic.dispose()
    this.clearSpray()
    this.rain.dispose()
    this.mirror.dispose()
    this.waterMirror.dispose()
    this.sun.dispose()
    this.dome.dispose()
    this.groundLight.dispose()
    this.coach?.probe.dispose()
    this.scene.environment = null
    for (const reflection of this.reflections.values()) reflection.dispose()
    this.reflections.clear()
    for (const pass of this.composer.passes) pass.dispose()
    this.composer.dispose()
    this.ground.geometry.dispose()
    this.plaza.land.dispose()
    this.ground.material.dispose()
    this.land?.dispose()
    this.strait?.dispose()
    this.scene.clear()
    this.renderer.dispose()
    this.releasePrivate()
    if (releaseContext) this.renderer.forceContextLoss()
  }
}
