import { Vector3 } from 'three'
import { LocalFrame } from './core/geo'
import { DrivingScene } from './core/scene'
import { TileStream } from './map/stream'
import { RoadIndex } from './map/roadIndex'
import { RoadConstraint } from './vehicle/roadConstraint'
import { RoadDebug } from './ui/roadDebug'
import { CAR_HALF_WIDTH, TestCar, type DriveAction } from './vehicle/testCar'
import { Traffic } from './vehicle/traffic'
import { atmospheres, type LightingPreset } from './visuals/atmosphere'
import type { Quality } from './visuals/quality'
import { createHud } from './ui/hud'

function start() {
  const canvas = document.querySelector<HTMLCanvasElement>('#world')!
  const view = new DrivingScene(canvas)
  const frame = new LocalFrame()
  const car = new TestCar()
  view.scene.add(car.mesh)
  const stream = new TileStream(view.scene, frame, view.renderer.capabilities.getMaxAnisotropy())
  const index = new RoadIndex(stream, frame)
  const constraint = new RoadConstraint(index, CAR_HALF_WIDTH)
  const debug = new RoadDebug(view.scene, index, CAR_HALF_WIDTH)
  const traffic = new Traffic(view.scene, index)
  const touch: Record<string, DriveAction> = {
    KeyW: 'forward', KeyS: 'backward', KeyA: 'left', KeyD: 'right', ShiftLeft: 'boost', Space: 'handbrake',
  }
  const vehicleAnchor = new Vector3()
  const tailLeft = new Vector3(), tailRight = new Vector3()
  let preset: LightingPreset = 'night'
  let quality: Quality = 'high'
  let wet = true
  let paused = false
  let fps = 0
  let elapsed = 0
  let frames = 0
  let lastTime = 0
  let animation = 0

  const hud = createHud(document.querySelector<HTMLElement>('#ui')!, {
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
      wet = !wet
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
    onReset() {
      frame.reset()
      car.reset()
      constraint.reset()
      traffic.reset()
      debug.invalidate()
      stream.rebase()
      updateStream()
      view.follow(car.position, car.heading, 0, true)
      drawHud()
    },
    onDrive(code, pressed) {
      if (touch[code] && !paused) car.setInput(touch[code], pressed)
    },
  })

  function applyLighting(next: LightingPreset) {
    preset = next
    const light = atmospheres[next]
    view.setPreset(next)
    stream.setNightFactor(light.nightFactor, light.ground)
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
      debug.invalidate()
    }
    updateStream()
    traffic.update(paused ? 0 : dt, car.position.x, car.position.z)
    debug.update(car.position.x, car.position.z)
    view.follow(car.position, car.heading, dt, false, car.speed)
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
      onScreen && Math.abs(car.speed) < 2,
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
  }
  document.addEventListener('visibilitychange', onVisibility)
  applyLighting(preset)
  stream.setWetness(wet ? 0.85 : 0)
  view.follow(car.position, car.heading, 0, true)
  drawHud()
  animation = requestAnimationFrame(tick)

  return (releaseContext: boolean) => {
    cancelAnimationFrame(animation)
    document.removeEventListener('visibilitychange', onVisibility)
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
