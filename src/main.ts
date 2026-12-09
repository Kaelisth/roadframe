import { Vector3 } from 'three'
import { LocalFrame } from './core/geo'
import { DESTINATIONS, type Destination } from './core/cities'
import { DrivingScene, type CameraMode } from './core/scene'
import { TileStream } from './map/stream'
import { RoadIndex } from './map/roadIndex'
import { Google3dTiles, type Google3dState } from './map/google3dTiles'
import { Landmarks } from './visuals/landmarks'
import { RoadConstraint } from './vehicle/roadConstraint'
import { RoadDebug } from './ui/roadDebug'
import { CAR_HALF_WIDTH, TestCar, type DriveAction } from './vehicle/testCar'
import { Traffic } from './vehicle/traffic'
import { atmospheres, type LightingPreset, type WeatherKind } from './visuals/atmosphere'
import type { Quality } from './visuals/quality'
import { createHud } from './ui/hud'
import { CockpitOverlay } from './ui/cockpit'
import { EngineAudio } from './audio/engineAudio'
import { LocalRadio, type RadioState } from './audio/localRadio'
import { LiveWeather } from './services/liveWeather'

function start() {
  const canvas = document.querySelector<HTMLCanvasElement>('#world')!
  const view = new DrivingScene(canvas)
  const frame = new LocalFrame()
  const car = new TestCar()
  view.scene.add(car.mesh)
  const stream = new TileStream(view.scene, frame, view.renderer.capabilities.getMaxAnisotropy())
  const landmarks = new Landmarks(view.scene, frame)
  const index = new RoadIndex(stream, frame)
  const constraint = new RoadConstraint(index, CAR_HALF_WIDTH)
  const debug = new RoadDebug(view.scene, index, CAR_HALF_WIDTH)
  const traffic = new Traffic(view.scene, index)
  const cockpit = new CockpitOverlay(canvas)
  const audio = new EngineAudio()
  const liveWeather = new LiveWeather()
  const touch: Record<string, DriveAction> = {
    KeyW: 'forward', KeyS: 'backward', KeyA: 'left', KeyD: 'right', ShiftLeft: 'boost', Space: 'handbrake',
  }
  const vehicleAnchor = new Vector3()
  const tailLeft = new Vector3(), tailRight = new Vector3()
  let preset: LightingPreset = 'night'
  let quality: Quality = 'high'
  let cinematic = true
  let googleState: Google3dState = { status: 'off', attribution: '' }
  let city = DESTINATIONS[0]
  let cameraMode: CameraMode = 'chase'
  let weather: WeatherKind = 'clear'
  let manualWeather: WeatherKind = 'clear'
  let weatherSync: 'manual' | 'syncing' | 'live' = 'manual'
  let weatherRevision = 0
  let wet = false
  let manualWet = false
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
  let paused = false
  let fps = 0
  let elapsed = 0
  let frames = 0
  let lastTime = 0
  let animation = 0

  const google = new Google3dTiles(view.scene, view.camera, view.renderer, frame, stream, state => {
    if (disposed) return
    googleState = state
    landmarks.setEnabled(state.status !== 'ready')
  })
  const hud = createHud(document.querySelector<HTMLElement>('#ui')!, {
    onTeleport: teleport,
    onCinematic(enabled) {
      cinematic = enabled
      view.setCinematic(enabled)
      drawHud()
    },
    onGoogleApply(key) { void google.enable(key); drawHud() },
    onGoogleDisable() { google.disable(); drawHud() },
    onCamera(next) {
      cameraMode = next
      view.setCameraMode(next)
      car.setExteriorVisible(next !== 'cockpit')
      cockpit.setMode(next)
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
    onToggleMute() {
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
    },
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
      view.setQuality(quality)
      drawHud()
    },
    onWetness() {
      ++wetEdit
      wet = !wet
      manualWet = wet
      stream.setWetness(wet ? 0.85 : 0)
      drawHud()
    },
    onSource(mode) { stream.setMode(mode) },
    onPause() {
      paused = !paused
      car.clearInput()
      drawHud()
    },
    onRecenter() { constraint.recenter() },
    onToggleBoundaries() {
      debug.setEnabled(!debug.enabled)
      drawHud()
    },
    onReset() { teleport(city) },
    onDrive(code, pressed) {
      if (touch[code] && !paused) car.setInput(touch[code], pressed)
    },
  })

  function teleport(destination: Destination) {
    const refreshWeather = weatherSync !== 'manual'
    ++weatherRevision
    liveWeather.cancel()
    city = destination
    frame.reset(city.lon, city.lat)
    landmarks.rebase()
    google.teleport()
    stream.reset()
    car.reset()
    landmarks.update(car.position.x, car.position.z)
    constraint.reset()
    debug.invalidate()
    debug.update(0, 0)
    traffic.reset()
    traffic.setDriveSide(city.driveSide)
    radio.setLocation(city)
    applyWeather(manualWeather, manualWet)
    weatherSync = 'manual'
    updateStream()
    view.follow(car.position, car.heading, 0, true, 0, city.driveSide)
    lastTime = 0
    drawHud()
    if (refreshWeather) void syncWeather()
  }

  function applyWeather(kind: WeatherKind, wetRoad: boolean) {
    weather = kind
    wet = wetRoad
    view.setWeather(kind)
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
    view.setPreset(next)
    stream.setNightFactor(light.nightFactor, light.ground)
    landmarks.setNightFactor(light.nightFactor)
    car.setNightFactor(light.nightFactor)
    traffic.setNightFactor(light.nightFactor)
  }

  function updateStream() {
    stream.update(car.position.x, car.position.z, car.heading, car.speed)
  }
  function drawHud() {
    const stats = stream.stats()
    const { lat, lon } = frame.toGeo(car.position.x, car.position.z)
    const info = view.renderer.info
    const hit = constraint.road
    const road = hit ? {
      roadClass: hit.line.roadClass, layer: hit.line.layer, brunnel: hit.line.brunnel, oneWay: hit.line.oneWay,
      againstTraffic: hit.line.oneWay !== 0 && car.vx * hit.directionX + car.vz * hit.directionZ < -0.6,
    } : null
    hud.update({
      ...stats, source: stats.source === 'live' ? 'OSM Live' : 'Mock Fallback',
      road, sliding: constraint.sliding, boundaries: debug.enabled, preset, wet, quality,
      cameraMode, weather, weatherSync, muted, radio: radioState, city, cinematic, google: googleState,
      fps, triangles: info.render.triangles, drawCalls: info.render.calls, geometries: info.memory.geometries,
      latitude: lat, longitude: lon, speedKmh: Math.abs(car.speed) * 3.6,
      headingDeg: (car.heading * 180 / Math.PI + 360) % 360, paused,
    })
  }

  function tick(time: number) {
    const duration = lastTime ? (time - lastTime) / 1000 : 0
    lastTime = time
    const dt = Math.min(duration, 0.1)
    car.update(paused ? 0 : dt, constraint)
    car.position.z = frame.clampLocalZ(car.position.z)
    const delta = frame.rebaseIfNeeded(car.position.x, car.position.z)
    if (delta) {
      car.position.x += delta.x
      car.position.z += delta.z
      view.shift(delta.x, delta.z)
      traffic.shift(delta.x, delta.z)
      stream.rebase()
      landmarks.rebase()
      google.rebase()
      debug.invalidate()
    }
    updateStream()
    traffic.update(paused ? 0 : dt, car.position.x, car.position.z)
    debug.update(car.position.x, car.position.z)
    view.follow(car.position, car.heading, dt, false, car.speed, city.driveSide)
    const movingDt = paused ? 0 : dt
    landmarks.update(car.position.x, car.position.z)
    google.update(car.position)
    view.updateWeather(movingDt)
    cockpit.update(movingDt, car.steering, car.speed, weather === 'rain', city.driveSide)
    audio.update(car.speed, car.throttle, car.handbrake, weather === 'rain', paused || document.hidden)
    if (quality === 'high' && wet) {
      car.getTailLightSpan(tailLeft, tailRight)
      stream.setCarReflection(tailLeft, tailRight, car.braking ? 1 : .4)
    }
    view.render()
    vehicleAnchor.copy(car.position)
    vehicleAnchor.y += 1.8
    vehicleAnchor.project(view.camera)
    const onScreen = Math.abs(vehicleAnchor.x) < 0.95 && Math.abs(vehicleAnchor.y) < 0.9 && Math.abs(vehicleAnchor.z) < 1
    hud.locateVehicle(
      (vehicleAnchor.x + 1) * canvas.clientWidth / 2,
      (1 - vehicleAnchor.y) * canvas.clientHeight / 2 + canvas.offsetTop,
      cameraMode === 'chase' && onScreen && Math.abs(car.speed) < 2,
    )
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
    else audio.update(0, 0, false, false, true)
  }
  function onFocus(event: FocusEvent) {
    if (event.target instanceof HTMLElement && event.target.closest('input, select, textarea, [contenteditable="true"]')) {
      car.clearInput()
    }
  }
  document.addEventListener('focusin', onFocus)
  document.addEventListener('visibilitychange', onVisibility)
  applyLighting(preset)
  stream.setWetness(wet ? 0.85 : 0)
  view.follow(car.position, car.heading, 0, true)
  drawHud()
  animation = requestAnimationFrame(tick)

  return (releaseContext: boolean) => {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(animation)
    liveWeather.cancel()
    radio.dispose()
    void audio.dispose()
    cockpit.dispose()
    document.removeEventListener('focusin', onFocus)
    document.removeEventListener('visibilitychange', onVisibility)
    google.dispose()
    landmarks.dispose()
    traffic.dispose()
    debug.dispose()
    index.dispose()
    stream.dispose()
    car.dispose()
    view.dispose(releaseContext)
    hud.dispose()
  }
}

try {
  const stop = start()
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
  const message = document.createElement('p')
  message.className = 'startup-error'
  message.textContent = 'Roadframe needs WebGL 2. Enable hardware acceleration in your browser, then reload.'
  document.querySelector('#ui')!.replaceChildren(message)
  console.error(error)
}
