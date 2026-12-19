import { Passport } from './game/passport'
import { CityRuns } from './game/runs'
import { slip } from './game/drift'
import { TireMarks } from './visuals/tread'
import { InteriorView } from './visuals/drivingSeat'
import { RaceCars } from './vehicle/raceCars'
import { GhostCar } from './visuals/ghostCar'
import { Guidance } from './visuals/guidance'
import { Scene, Vector3 } from 'three'
import type { PhotoLens } from './core/photo'
import { Startup, useMapMode } from './core/startup'
import { AtlasPaint } from './ui/atlasPaint'
import { LocalFrame, SPAWN } from './core/geo'
import { Flight } from './core/drone'
import { Airspace } from './map/airspace'
import type { Destination } from './core/cities'
import { departure } from './core/departure'
import { DrivingScene, type CameraMode } from './core/scene'
import { TileStream } from './map/stream'
import { RoadIndex } from './map/roadIndex'
import { Google3dTiles, type Google3dState } from './map/google3dTiles'
import { StationLine } from './visuals/railway'
import { Commuters } from './visuals/commuters'
import { District } from './visuals/district'
import { Scenery } from './visuals/scenery'
import { Landmarks } from './visuals/landmarks'
import { RoadConstraint } from './vehicle/roadConstraint'
import { RoadDebug } from './ui/roadDebug'
import { CAR_HALF_WIDTH, TestCar, type DriveAction } from './vehicle/testCar'
import { GamepadInput } from './vehicle/gamepad'
import {selection,keepSelection,type Decoration} from './vehicle/options'
import { garage, type VehicleModel } from './vehicle/garage'
import type { Finish } from './vehicle/coupe'
import { Traffic } from './vehicle/traffic'
import { atmospheres, type LightingPreset, type WeatherKind } from './visuals/atmosphere'
import type { Quality } from './visuals/quality'
import { bindWalk } from './ui/walk'
import { parking } from './map/eldhusoya'
import { createHud } from './ui/hud'
import { CockpitOverlay } from './ui/cockpit'
import { EngineAudio } from './audio/engineAudio'
import { LocalRadio, type RadioState } from './audio/localRadio'
import { LiveWeather } from './services/liveWeather'

function start(boot: Startup) {
  const canvas = document.querySelector<HTMLCanvasElement>('#world')!
  // A blocked GPU in an embedded browser should still leave a drivable city.
  const context = useMapMode() ? null : canvas.getContext('webgl2', {alpha:true, powerPreference:'high-performance'})
  const view = context ? new DrivingScene(canvas, context) : undefined
  const scene = view?.scene ?? new Scene()
  const launch=departure(location.search)
  let city=launch.city
  const frame = new LocalFrame(city.lon,city.lat)
  const car = new TestCar()
  const controls = new GamepadInput()
  scene.add(car.mesh)
  if(view)view.coach={body:car.mesh,shell:car.body,probe:car.reflections.mirror}
  const stream = new TileStream(scene, frame, view?.renderer.capabilities.getMaxAnisotropy(), view?.groundLight, !view, {...city,mode:launch.mode})
  const scenery=view && new Scenery(scene,frame,stream,view.cloudsShadow,view.keyLight)
  let sceneryRevision=0
  let commuters:Commuters|undefined
  let railway:StationLine|undefined
  const landmarks = view && new Landmarks(scene, frame)
  const index = new RoadIndex(stream, frame)
  const district = view && new District(scene, frame, stream, index)
  const marks=view && new TireMarks(scene)
  const grid=view && new RaceCars(scene)
  const ghost=view && new GhostCar(scene)
  const passport=new Passport()
  const runs = new CityRuns(frame,index,stream,position=>{
    const deck=constraint.restore(position)
    if(deck===undefined)return false
    marks?.dispose()
    car.restart(position,deck,stream.grade,constraint.road?.crossing)
    guidance?.invalidate()
    debug.invalidate()
    updateStream()
    view?.follow(car.position,car.heading,0,true,0,city.driveSide,constraint.road?.width,constraint.road?.crossing)
    return true
  },passport.cup,()=>city.id)
  const guidance = view && new Guidance(scene)
  const constraint = new RoadConstraint(index, CAR_HALF_WIDTH)
  const debug = new RoadDebug(scene, index, CAR_HALF_WIDTH, view ? undefined : () => constraint.currentLayer)
  const traffic = new Traffic(scene, index, stream.crossings)
  let racingStreet=false
  if (view) scene.onBeforeRender = (_, scene, camera) => {
    view.prepareTerrain(camera)
    stream.sightline.prepareView(camera)
    if (camera === view.camera && scene.fog && 'density' in scene.fog) stream.prepareView(view.camera, scene.fog.density)
    if (camera.layers.isEnabled(2) && scene.fog && 'density' in scene.fog) {
      stream.prepareView(camera as typeof view.camera,scene.fog.density)
    }
    traffic.prepareView(camera)
    commuters?.prepareView(camera)
    railway?.prepareView(camera)
    scenery?.prepareView(camera,view.soilShade)
  }
  const atlasPaint = new AtlasPaint(frame, stream, traffic, debug)
  const cockpit = view && new CockpitOverlay(canvas)
  const cabin=view && new InteriorView(scene)
  const audio = new EngineAudio()
  const liveWeather = new LiveWeather()
  const touch: Record<string, DriveAction> = {
    KeyW: 'forward', KeyS: 'backward', KeyA: 'left', KeyD: 'right', ShiftLeft: 'boost', Space: 'handbrake',
  }
  let finish: Finish = passport.canUse(launch.finish) ? launch.finish : 'ember'
  let model:VehicleModel=launch.model
  const trim=new Map<VehicleModel,Decoration>()
  function configureCar(){
    if(!trim.has(model))trim.set(model,selection(model))
    car.configure(model,city.driveSide,trim.get(model))
    view?.setOpenWheel(model==='f6')
    car.setOnboard(cameraMode==='cockpit')
  }
  const tailLeft = new Vector3(), tailRight = new Vector3()
  let preset: LightingPreset = launch.preset
  let quality: Quality = launch.quality
  let cinematic = true
  let googleState: Google3dState = { status: 'off', attribution: '' }
  let cameraMode: CameraMode = 'chase'
  let weather: WeatherKind = launch.weather
  let manualWeather: WeatherKind = launch.weather
  let weatherSync: 'manual' | 'syncing' | 'live' = 'manual'
  let weatherRevision = 0
  let wet = launch.wet
  let manualWet = launch.wet
  let wetEdit = 0
  let muted = true
  let driveAudioRequested = false
  let audioRevision = 0
  let disposed = false
  let radioState: RadioState = { status: 'off', station: '' }
  const radio = new LocalRadio(state => {
    radioState = state
    if (!driveAudioRequested && (state.status === 'off' || state.status === 'unavailable')) muted = true
  })
  radio.setLocation(city)
  let photo:PhotoLens|undefined
  let paused = false
  let fps = 0
  let elapsed = 0
  let frames = 0
  let lastTime = 0
  let animation = 0
  let interrupted = false
  let wipe=-1

  let hike:ReturnType<typeof bindWalk>|undefined
  let parkedAt:{x:number;z:number;deck:number;heading:number}|undefined
  const google = view && new Google3dTiles(scene, view.camera, view.renderer, frame, stream, state => {
    if (disposed) return
    if (googleState.status !== state.status) view?.refreshScenery()
    googleState = state
    landmarks?.setEnabled(state.status !== 'ready')
  })
  function toggleAudio() {
    const revision = ++audioRevision
    muted = !muted
    driveAudioRequested = !muted
    radio.setMuted(muted)
    void audio.setEnabled(!muted).then(enabled => {
      if (disposed || revision !== audioRevision || enabled || muted) return
      driveAudioRequested = false
      muted = radioState.status !== 'playing' && radioState.status !== 'loading'
      drawHud()
    })
    drawHud()
  }

  let lastSurvey=-1
  function airspace(anchor:Vector3) {
    lastSurvey=index.revision
    return new Airspace(anchor,frame,stream.activeTiles(),stream.grade)
  }

  const hud = createHud(document.querySelector<HTMLElement>('#ui')!, {
    passport,
    renderer:view?.renderer,output:view?.output,
    onBuild(spec){
      if(!passport.canUse(spec.finish))return
      const {wrap,alloy,rim}=spec
      model=spec.model
      finish=spec.finish
      trim.set(model,{wrap,alloy,rim})
      keepSelection(spec)
      configureCar()
      car.setFinish(finish)
      view?.refreshScenery()
      drawHud()
    },
    onTeleport: teleport,
    photoPose() {
      const anchor=hike?.active?hike.point:car.position
      return {altitude:anchor.y,aspect:view?.camera.aspect??1,source:constraint.road?.source,
        ...frame.toGeo(anchor.x,anchor.z)}
    },
    photoReady() { passport.mark(city.id,'photo',constraint.road?.source) },
    beginPhoto() {
      if (!view) return
      const observer=hike?.active
      photo=observer?view.beginPhoto(hike!.point,observer.aim,true):view.beginPhoto(car.position,car.heading)
      car.setOnboard(false)
      cockpit?.setMode('chase')
      cabin?.update(view.camera)
      view.glass(-1,city.driveSide,0)
      view.lookingGlass=undefined
      debug.show(false)
      guidance?.dispose()
      return photo
    },
    launchDrone(){
      const anchor=hike?.active?hike.point:car.position
      const area=airspace(anchor)
      const origin=city.id==='tokyo'&&stream.grade?.valley?frame.toLocal(SPAWN.lon,SPAWN.lat):undefined
      return new Flight(area,hike?.active?hike.active.aim:car.heading,
        origin?{x:origin.x-anchor.x,z:origin.z-anchor.z}:undefined)
    },
    showPhotoCar() {
      if(!photo) return
      car.setExteriorVisible(photo.showCar)
      car.mesh.visible=photo.showCar
      view?.refreshScenery()
    },
    endPhoto() {
      photo=undefined
      car.mesh.visible=true
      car.setOnboard(!hike?.active&&cameraMode==='cockpit')
      cockpit?.setMode(hike?.active?'chase':cameraMode)
      debug.show(!hike?.active)
      view?.endPhoto()
      lastTime=0
    },
    exposeFrame() {
      if(!view || !photo || interrupted || disposed) return
      castShadows()
      return view.takePhoto(stream,wet,index.revision,hike?.active?hike.point:car.position)
    },
    onTransmission(){
      car.gearbox.setManual(!car.gearbox.selected,car.speed)
      drawHud()
      return car.gearbox.selected
    },
    onShift(direction) {
      if(paused||document.hidden||constraint.recovering||runs.touring)return 'busy'
      return car.gearbox.shift(direction,car.speed)
    },
    onModel(next) {
      model=next
      configureCar()
      view?.refreshScenery()
      drawHud()
    },
    onFinish(next) {
      if (!passport.canUse(next)) return
      finish = next
      car.setFinish(next)
      view?.refreshScenery()
      drawHud()
    },
    onCinematic(enabled) {
      cinematic = enabled
      view?.setCinematic(enabled)
      drawHud()
    },
    onGoogleApply(key) { if(!city.circuit && city.id!=='atlantic')void google?.enable(key); drawHud() },
    onGoogleDisable() { google?.disable(); drawHud() },
    onCamera(next) {
      cameraMode = next
      view?.setCameraMode(next)
      car.setOnboard(next==='cockpit')
      cockpit?.setMode(next)
      drawHud()
    },
    onWeather(kind) {
      ++weatherRevision
      liveWeather.cancel()
      weatherSync = 'manual'
      manualWeather = kind
      manualWet = kind === 'rain'
      applyWeather(kind, manualWet)
      drawHud()
    },
    onLiveWeather() { void syncWeather() },
    onToggleMute:toggleAudio,
    onToggleRadio() {
      if (radioState.status === 'off' || radioState.status === 'unavailable') {
        // An explicit FM gesture may start the station with the engine silent.
        muted = false
        radio.setMuted(false)
      }
      radio.toggle()
      drawHud()
    },
    onNextStation() { radio.next(); drawHud() },
    onLighting(next) {
      applyLighting(next)
      drawHud()
    },
    onQuality(next) {
      if (next === quality) return
      quality = next
      stream.setQuality(quality)
      view?.setQuality(quality)
      drawHud()
    },
    onWetness() {
      ++wetEdit
      wet = !wet
      manualWet = wet
      stream.setWetness(wet ? 0.85 : 0)
      drawHud()
    },
    onSource(mode) {
      hike?.leave()
      if (mode!==stream.stats().mode) { hud.timing.interrupt();runs.reset();guidance?.dispose();marks?.dispose() }
      stream.setMode(mode)
    },
    onPause() {
      paused = !paused
      car.clearInput()
      drawHud()
    },
    onRecenter() { if(runs.locked)return; if(runs.touring)runs.cancel(); hud.timing.interrupt();constraint.recenter() },
    onToggleBoundaries() {
      debug.setEnabled(!debug.enabled)
      drawHud()
    },
    onReset() { teleport(city) },
    onDrive(code, pressed) {
      if (touch[code] && !paused) car.setInput(touch[code], pressed)
    },
  }, index, frame, atlasPaint, runs, view ? undefined : canvas)

  function stopAvailable(){
    if(!view||!scenery?.coast?.ready||!stream.atlantic||!constraint.road||constraint.recovering||
      runs.guiding||runs.touring||runs.drift.round&&!runs.drift.round.ended||runs.passing&&!runs.passing.ended||
      Math.abs(car.speed)>.65||boot.waiting||paused)return false
    const s=stream.grade?.coast?.near(car.position.x,car.position.z)?.s
    return s!==undefined&&s>=3975&&s<=4390
  }
  if(view)hike=bindWalk(document.querySelector<HTMLElement>('#ui')!,{
    book:passport.coast,
    silent:()=>muted,
    toggleAudio,
    enabled:()=>hud.allowGamepad&&!paused&&!interrupted,
    enter(){
      if(!stopAvailable())return false
      const pose=stream.grade!.coast!.pose
      const [x,z,y,yaw,pitch,roll]=parking
      const px=pose.x+x*pose.scale,pz=pose.z+z*pose.scale
      // Neither the parked car nor the eye should cause a rebase while
      // the old road anchor is being held. Rebase at a driving step only.
      controls.releasePedals()
      parkedAt={x:car.position.x,z:car.position.z,heading:car.heading,deck:car.deck}
      car.restart({x:px,z:pz,heading:-yaw},y)
      car.mesh.rotation.set(Math.atan(pitch),yaw,Math.atan(roll),'YXZ')
      car.setOnboard(false)
      hud.clearDrivingPanels()
      cockpit?.setMode('chase')
      cabin?.update(view.camera)
      debug.show(false)
      view.setCameraMode('chase')
      view.glass(-1,city.driveSide,0)
      view.follow(car.position,car.heading,0,true)
      return true
    },
    leave(){
      if(!parkedAt)return
      controls.releasePedals()
      car.restart(parkedAt,parkedAt.deck,stream.grade,constraint.road?.crossing)
      parkedAt=undefined
      car.setOnboard(cameraMode==='cockpit')
      cockpit?.setMode(cameraMode)
      debug.show(true)
      view.setCameraMode(cameraMode)
      view.follow(car.position,car.heading,0,true,0,city.driveSide,constraint.road?.width,constraint.road?.crossing)
    },
    picture:hud.openStudio,
    lighting(){
      applyLighting(preset==='day'?'night':preset==='night'?'dusk':'day')
      drawHud()
    },
  })

  function resetRoad(){
    // Meiji starts on a named divided highway. Only the default
    // Shibuya pin needs the offset out of the scramble crossing.
    const pin=city.id==='tokyo'&&city.stop?city.stop:city.id
    constraint.reset(city.laneOffset??(city.id==='fuji'?1.84:0),pin)
  }

  function teleport(destination: Destination) {
    hud.timing.interrupt()
    hike?.leave()
    passport.flush()
    const refreshWeather = weatherSync !== 'manual'
    ++weatherRevision
    liveWeather.cancel()
    runs.reset()
    marks?.dispose()
    guidance?.dispose()
    hud.clearMap()
    city = destination
    frame.reset(city.lon, city.lat)
    stream.setRegion(city.countryCode,city.id,city.circuit)
    scenery?.rebase()
    landmarks?.rebase()
    // Photogrammetric terrain closes the hotel tunnel and covers the
    // race-day surface. The public Monte Carlo departure supports it.
    if(city.circuit||city.id==='atlantic')google?.disable()
    else google?.teleport()
    stream.reset()
    configureCar()
    car.reset(city.heading)
    view?.arrive(city.stop??city.id,city.lat)
    landmarks?.update(car.position.x, car.position.z)
    resetRoad()
    debug.invalidate()
    debug.update(0, 0,stream.grade)
    traffic.reset()
    traffic.setDriveSide(city.driveSide)
    traffic.setDistrict(city.id)
    radio.setLocation(city)
    applyWeather(manualWeather, manualWet)
    weatherSync = 'manual'
    updateStream()
    view?.follow(car.position, car.heading, 0, true, 0, city.driveSide)
    lastTime = 0
    drawHud()
    if (refreshWeather) void syncWeather()
  }

  function applyWeather(kind: WeatherKind, wetRoad: boolean) {
    weather = kind
    wet = wetRoad
    view?.setWeather(kind)
    stream.setWetness(wet ? .85 : 0)
  }

  async function syncWeather() {
    const revision = ++weatherRevision
    const wetAtRequest = wetEdit
    weatherSync = 'syncing'
    drawHud()
    const coords = frame.toGeo(car.position.x, car.position.z)
    const kind = await liveWeather.sync(coords.lat, coords.lon)
    if (disposed || revision !== weatherRevision) return
    weatherSync = kind ? 'live' : 'manual'
    const automaticWet = kind ? kind === 'rain' : manualWet
    applyWeather(kind ?? manualWeather, wetEdit === wetAtRequest ? automaticWet : wet)
    drawHud()
  }

  function applyLighting(next: LightingPreset) {
    preset = next
    const light = atmospheres[next]
    view?.setPreset(next)
    stream.setNightFactor(light.nightFactor, light.ground)
    landmarks?.setNightFactor(light.nightFactor)
    car.setNightFactor(light.nightFactor)
    traffic.setNightFactor(light.nightFactor)
  }

  function updateStream() {
    stream.update(car.position.x, car.position.z, car.heading, car.speed)
  }
  function drawHud() {
    const stats = stream.stats()
    const { lat, lon } = frame.toGeo(car.position.x, car.position.z)
    const info = view?.renderer.info
    const hit = constraint.road
    const road = hit ? {
      name:hit.line.name,nameEn:hit.line.nameEn,roadClass: hit.line.roadClass, layer: hit.line.layer, brunnel: hit.line.brunnel, oneWay: hit.line.oneWay,
      againstTraffic: hit.line.oneWay !== 0 && car.vx * hit.directionX + car.vz * hit.directionZ < -0.6,
    } : null
    hud.update({
      ...stats, source: stats.source==='live'?'OSM Live':stats.source==='archive'?stream.atlantic?'NVDB Offline':'OSM Offline':'Mock Fallback',
      road, sliding: constraint.sliding, boundaries: debug.enabled, preset, wet, quality,
      cameraMode, weather, weatherSync, muted, radio: radioState, city, finish, model, manual:car.gearbox.selected, cinematic, google: googleState,
      fps, triangles: info?.render.triangles ?? 0, drawCalls: info?.render.calls ?? 0, geometries: info?.memory.geometries ?? 0,
      latitude: lat, longitude: lon, speedKmh: Math.abs(car.speed) * 3.6,
      headingDeg: (car.heading * 180 / Math.PI + 360) % 360, paused,
    })
  }

  function castShadows(){
    if(view&&quality==='high'){
      const shade=view.groundLight.moving
      shade.begin(car.position.x,car.position.z,preset,weather,view.keyLight)
      if(!photo||photo.showCar)shade.vehicle(car.position.x,car.position.z,car.heading,1,model)
      traffic.castShadows(shade)
      grid?.castShadows(shade)
      commuters?.castShadows(shade)
      scenery?.castShadows(shade)
    }
  }

  function tick(time: number) {
    if (disposed || interrupted) return
    const duration = lastTime ? (time - lastTime) / 1000 : 0
    lastTime = time
    const dt = Math.max(0, Math.min(duration, 0.1))
    if (hud.workshop.frame(dt)) {
      audio.update(0,0,false,false,true)
      animation=requestAnimationFrame(tick)
      return
    }
    view?.adapt(duration,!paused && Math.abs(car.speed) > 1)
    const gamepad = controls.read(hud.allowGamepad && !document.hidden && document.hasFocus(),
      hike?.active?hike.pad:command=>command==='walk'?hike?.enter():hud.gamepad(command))
    const walking=hike?.active
    hike?.offer(!walking&&hud.allowGamepad&&stopAvailable())
    const manual=car.manualInput || !!(gamepad&&(gamepad.pedal || gamepad.steering || gamepad.boost || gamepad.handbrake))
    // Below 20 fps the driver, cruise pilot, rivals and timer must agree
    // on elapsed time. Two bounded 50 ms ticks cover up to a 100 ms frame.
    // Input, streaming, the camera and visual effects remain once per frame.
    const wasPlaced = !!constraint.road
    const ticks=dt>.05?2:1
    const slice=dt/ticks
    for(let i=0;i<ticks;i++){
      const touring=runs.touring
      car.setAnalog(walking || paused || document.hidden ? undefined : runs.cruiseInput(slice,manual)??gamepad)
      car.gearbox.assisted=runs.touring
      const x=car.position.x,z=car.position.z,from=car.speed
      const driving=!!constraint.road && !paused && !document.hidden && !constraint.recovering
      car.drafting=!!runs.race?.drafting && !!runs.guiding
      if(!walking)car.update(paused || runs.locked || document.hidden ? 0 : slice, constraint,stream.grade)
      if(hud.timing.active){
        if(walking || runs.guiding)hud.timing.close()
        else if(!paused && !document.hidden)hud.timing.sample({
          dt:slice,model,from,speed:car.speed,heading:car.heading,dx:car.position.x-x,dz:car.position.z-z,
          eligible:driving && !!constraint.road && !constraint.recovering,
          sliding:constraint.sliding,throttle:car.throttle,braking:car.serviceBrake,handbrake:car.handbrake,
        })
      }
      if (driving && !touring && constraint.road && !constraint.recovering && Math.abs(car.speed)>.05) {
        passport.travel(city.id,constraint.road.source,Math.hypot(car.position.x-x,car.position.z-z),slice)
      }
      car.position.z = frame.clampLocalZ(car.position.z)
      if(i===ticks-1){
        const delta = !walking && frame.rebaseIfNeeded(car.position.x, car.position.z)
        if (delta) {
          car.position.x += delta.x
          car.position.z += delta.z
          car.reflections.shift(delta.x,delta.z)
          view?.shift(delta.x, delta.z)
          traffic.shift(delta.x, delta.z)
          runs.shift(delta.x,delta.z)
          marks?.shift(delta.x,delta.z)
          guidance?.invalidate()
          constraint.shift(delta.x,delta.z)
          stream.rebase()
          scenery?.rebase()
          landmarks?.rebase()
          google?.rebase()
          debug.invalidate()
        }
        updateStream()
      }
      const current=constraint.road
      runs.update(paused || document.hidden ? 0 : slice,current ? {
        x:car.position.x,z:car.position.z,layer:current.line.layer,key:current.key,source:current.source,
        vx:car.vx,vz:car.vz,handbrake:car.handbrake,axis:current.crossing,
        model,driveSide:city.driveSide,deck:current.crossing?.bay||current.crossing?.gate?car.position.y:car.roadHeight,absolute:!!(current.crossing?.bay||current.crossing?.gate),steering:car.steering,braking:car.braking,
        speed:car.speed,heading:car.heading,sliding:constraint.sliding,recovering:constraint.recovering,
      } : undefined)
    }
    if (!photo&&!walking) debug.update(car.position.x, car.position.z,stream.grade)
    view?.setGrade(stream.grade)
    const pilot=photo?.flight
    if(pilot && !document.hidden && !pilot.paused){
      if(lastSurvey!==index.revision)pilot.survey(airspace(hike?.active?hike.point:car.position))
      pilot.step(dt)
    }
    if(walking&&hike&&scenery?.coast&&stream.grade?.coast){
      const pose=stream.grade.coast.pose
      if(!paused&&!document.hidden)hike.update(dt,scenery.coast.seconds,gamepad)
      const eye=walking.eye
      hike.point.set(pose.x+eye.x*pose.scale,eye.y,pose.z+eye.z*pose.scale)
      view?.walk(hike.point,eye.heading,eye.pitch,eye.fov,paused?0:dt)
    }else view?.follow(car.position, car.heading, dt, !wasPlaced && !!constraint.road, car.speed, city.driveSide, constraint.road?.width, constraint.road?.crossing)
    const movingDt = paused ? 0 : dt
    const current=constraint.road
    if(runs.passing?.ended==='done'&&runs.passing.grade!=='Finish')passport.mark(city.id,'trip','archive')
    const round=runs.drift.round
    if (round?.ended==='done' && round.grade!=='Finish')passport.mark(city.id,'trip',round.source)
    if (runs.active?.result && !runs.active.touring) passport.mark(city.id,'trip',runs.active.source)
    if(view)grid?.update(runs.guiding?runs.race:undefined,car.position,view.camera.position,atmospheres[preset].nightFactor,stream.grade,model==='f6')
    ghost?.update(runs.guiding?runs.rival:undefined,photo?undefined:runs.guiding?.rival,car.position,stream.grade)
    guidance?.update(movingDt,photo||runs.touring?undefined:runs.guiding,runs.active?.trip.mode==='delivery',stream.grade)
    const closed=!!stream.circuit||!!runs.guiding?.pack
    stream.advanceStreetLife(movingDt, weather === 'rain',closed)
    traffic.grade=stream.grade
    if(closed!==racingStreet)traffic.reset()
    racingStreet=closed
    if(closed&&runs.express)traffic.express(runs.express,car.position.x,car.position.z,view?.camera.position)
    if(!closed)traffic.advance(movingDt, car.position.x, car.position.z, constraint.road?.line.layer, view?.camera.position)
    const square=stream.crossings.square
    if(view && square && quality==='high' && googleState.status!=='ready' &&
        Math.hypot(car.position.x-square.x,car.position.z-square.z)<215) {
      commuters??=new Commuters(scene,stream.sightline)
      commuters.update(square,car.position,car.heading,weather==='rain',traffic)
    } else if(commuters) {commuters.dispose();commuters=undefined}
    if(view && square && quality==='high' && googleState.status!=='ready' &&
        Math.abs(car.position.x-square.x-80)<214 && Math.abs(car.position.z-square.z+82)<245) {
      railway??=new StationLine(scene)
      railway.update(square,atmospheres[preset].nightFactor)
    } else if(railway) {railway.dispose();railway=undefined}
    landmarks?.update(car.position.x, car.position.z)
    landmarks?.setGrade(stream.grade)
    google?.update(car.position)
    view?.updateWeather(movingDt)
    const cover=view?.cover
    const exposed=(cover?.shelter??0)<.69
    const windscreen=weather==='rain' && exposed
    car.setNightFactor(Math.max(atmospheres[preset].nightFactor,.85*(cover?.tunnel??0)))
    const driven=runs.position
    const skid=driven&&!driven.sliding&&!driven.recovering&&driven.speed>5?
      Math.max(0,Math.min(1,(Math.abs(slip(driven))-6.5)/21+(driven.handbrake?.43:0))):0
    if(driven)marks?.update(movingDt,{x:driven.x,z:driven.z,deck:car.deck,crossing:current?.crossing,heading:car.heading},skid,wet,stream.grade)
    view?.updateSpray(movingDt,car.position,car.heading,car.speed,car.braking,wet && exposed && cameraMode==='chase',
      !wet && cameraMode!=='cockpit'?skid:undefined)
    wipe=!walking&&cameraMode==='cockpit' && !photo && windscreen?Math.max(0,wipe)+movingDt:-1
    const modeled=!!(view && cabin?.update(view.camera,!walking&&cameraMode==='cockpit' && !photo && (quality==='high'||model==='f6')?{
      session:runs.active,body:car.body,model,side:city.driveSide,steering:car.steering,speed:car.speed,dt:movingDt,throttle:car.throttle,
      braking:car.braking,cruise:runs.touring,preset,wipe,wingAngle:car.wingAngle,tach:car.gearbox.reading,
      onboard:model==='r4'?{guide:runs.guiding,grade:stream.grade,heading:car.heading,x:car.position.x,z:car.position.z}:undefined,
    }:undefined))
    const film=view?.glass(modeled?wipe:-1,model==='f6'?0:city.driveSide,car.speed)
    cockpit?.update(movingDt, car.steering, car.speed, windscreen && !(film&&modeled), city.driveSide, car.throttle, preset, modeled||model==='f6', wipe,car.gearbox.reading,model==='f6')
    audio.update(car.speed, car.throttle, car.handbrake, weather === 'rain', paused || document.hidden,garage[model].voice,car.gearbox.reading,cover,walking)
    audio.race(runs.guiding?runs.race:undefined,driven)
    if (view && (cameraMode !== 'cockpit' || photo)) stream.reflectStreet(car.reflections,car.position,index.revision,car.speed,movingDt)
    if (view && quality === 'high' && wet) {
      car.getTailLightSpan(tailLeft, tailRight)
      stream.setCarReflection(tailLeft, tailRight, photo && !photo.showCar ? 0 : car.braking ? 1 : .4,model==='s72')
    }
    const observer=walking&&hike?hike.point:car.position
    if (view && scenery) view.panorama=scenery.update(observer.x,observer.z,
      !!current && current.source!=='mock' && googleState.status!=='ready',preset,weather,city.id,index.revision,movingDt,quality==='high',runs.race?.countdown??-1)
    if (view) {
      view.inlet=!!scenery?.inlet && (!!current?.crossing?.bay||!!stream.circuit||stream.atlantic)
      view.baseMap(scenery?.baseMap,scenery?.baseMapRadius)
      view.auxiliary=scenery?.auxiliary
      view.lookingGlass=cabin?.auxiliary
    }
    if (view?.groundLight.setField(scenery?.field) || (scenery && scenery.revision!==sceneryRevision)) {
      sceneryRevision=scenery?.revision??0
      view?.coach?.probe.invalidate()
      view?.refreshScenery()
    }
    district?.update(car.position, city.id, quality === 'high' && googleState.status !== 'ready', atmospheres[preset].nightFactor)
    // Keep the lightweight startup screen until the centre has geometry.
    // Compiling an empty city can otherwise starve local map decoding.
    if (!boot.waiting || (index.readyAt(car.position.x,car.position.z)&&(!scenery||scenery.arrivalReady))) {
      castShadows()
      view?.render(stream, wet, index.revision, paused)
      if (boot.waiting) boot.ready()
    }
    hud.instruments(time, car.position.x, car.position.z, car.heading, car.speed, car.throttle,car.gearbox.reading)
    elapsed += duration
    frames++
    if (elapsed >= 0.25) {
      fps = Math.round(frames / elapsed)
      frames = 0
      elapsed = 0
      drawHud()
    }
    animation = requestAnimationFrame(tick)
  }

  function onVisibility() {
    if (!document.hidden) { lastTime = 0; elapsed = 0; frames = 0 }
    else { passport.flush(); audio.update(0, 0, false, false, true) }
  }
  function onFocus(event: FocusEvent) {
    if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable="true"]')) {
      car.clearInput()
    }
  }
  function onGraphicsLost(event: Event) {
    event.preventDefault()
    if (disposed || interrupted) return
    hud.workshop.close()
    interrupted = true
    cancelAnimationFrame(animation)
    car.clearInput()
    radio.setMuted(true)
    audio.update(0, 0, false, false, true)
    boot.show('interrupted')
  }
  function onGraphicsRestored() {
    if (disposed || !interrupted || !view) return
    try {
      // Three has already rebuilt its GL state when this listener runs.
      view.restore()
      stream.setStreetReflection(null)
      car.clearInput()
      radio.setMuted(muted)
      lastTime = elapsed = frames = 0
      interrupted = false
      animation = requestAnimationFrame(tick)
    } catch { boot.show('failed') }
  }
  if (view) {
    canvas.addEventListener('webglcontextlost', onGraphicsLost)
    canvas.addEventListener('webglcontextrestored', onGraphicsRestored)
  }
  document.addEventListener('focusin', onFocus)
  document.addEventListener('visibilitychange', onVisibility)
  configureCar()
  car.setFinish(finish)
  car.reset(city.heading)
  traffic.setDriveSide(city.driveSide)
  traffic.setDistrict(city.id)
  resetRoad()
  view?.arrive(city.stop??city.id,city.lat)
  stream.setQuality(quality)
  view?.setQuality(quality)
  applyLighting(preset)
  applyWeather(weather,wet)
  view?.follow(car.position, car.heading, 0, true, 0, city.driveSide)
  drawHud()
  if(launch.timer)hud.timing.open(model)
  animation = requestAnimationFrame(tick)

  return (releaseContext: boolean) => {
    if (disposed) return
    disposed = true
    passport.flush()
    canvas.removeEventListener('webglcontextlost', onGraphicsLost)
    canvas.removeEventListener('webglcontextrestored', onGraphicsRestored)
    boot.dispose()
    cancelAnimationFrame(animation)
    // A dialog can own a live studio, lights and render targets. Release it
    // before the shared renderer or any of the driving subsystems it calls.
    hike?.dispose()
    hud.dispose()
    liveWeather.cancel()
    radio.dispose()
    void audio.dispose()
    cabin?.dispose()
    cockpit?.dispose()
    document.removeEventListener('focusin', onFocus)
    document.removeEventListener('visibilitychange', onVisibility)
    google?.dispose()
    runs.reset()
    marks?.dispose()
    guidance?.dispose()
    grid?.dispose()
    ghost?.dispose()
    district?.dispose()
    commuters?.dispose()
    railway?.dispose()
    scenery?.dispose()
    landmarks?.dispose()
    traffic.dispose()
    debug.dispose()
    index.dispose()
    stream.dispose()
    car.dispose()
    view?.dispose(releaseContext)
  }
}

const boot = new Startup()
try {
  const stop = start(boot)
  function dispose(releaseContext: boolean) {
    window.removeEventListener('pagehide', onPageHide)
    stop(releaseContext)
  }
  function onPageHide(event: PageTransitionEvent) {
    if (!event.persisted) dispose(true)
  }
  window.addEventListener('pagehide', onPageHide)
  if (import.meta.hot) import.meta.hot.dispose(() => dispose(false))
} catch (error) {
  boot.show('failed')
  console.error(error)
}
