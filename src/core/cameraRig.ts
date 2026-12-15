import { PerspectiveCamera, Vector3 } from 'three'

export type CameraMode = 'chase' | 'cockpit' | 'tiltshift'

/** All persistent tracking coordinates use the same local metre frame as the car. */
export class CameraRig {
  private readonly aim = new Vector3()
  private readonly target = new Vector3()
  private readonly eye = new Vector3()
  private mode: CameraMode = 'chase'
  private initialized = false
  private closeFraming = 0
  private yaw = 0
  private shoulder = 1
  private parked = true
  private azimuth = 0
  private elevation = 0
  private spin = 0
  private pitch = 0
  private inspecting = 0

  constructor(private readonly camera: PerspectiveCamera) {}

  get canOrbit() { return this.mode === 'chase' && this.parked }

  orbit(yaw: number, pitch: number) {
    if (!this.canOrbit) return
    this.azimuth += yaw
    this.elevation = Math.max(-.19, Math.min(.97, this.elevation + pitch))
  }

  resetOrbit() {
    // Return by the shortest arc even after several turns with the pointer.
    this.spin = Math.atan2(Math.sin(this.spin), Math.cos(this.spin))
    this.azimuth = this.elevation = 0
  }

  setMode(mode: CameraMode) {
    if (mode !== this.mode) {
      this.mode = mode
      this.initialized = false
    }
  }

  follow(car: Vector3, heading: number, dt: number, snap = false, speed = 0, driveSide: 1 | -1 = 1, roadWidth = 8) {
    const reset = snap || !this.initialized
    // Damp the angular bearing, not the absolute world position. Even when a
    // real road is 70 m away from its placeholder, the car stays in frame.
    const error = Math.atan2(Math.sin(heading-this.yaw),Math.cos(heading-this.yaw))
    this.yaw = reset || this.mode !== 'chase' ? heading : this.yaw + error*(1-Math.exp(-8.7*dt))
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw)
    this.parked = Math.abs(speed) < .9
    if (reset) {
      this.spin = this.pitch = this.inspecting = 0
      this.resetOrbit()
    } else if (!this.canOrbit) this.resetOrbit()
    const speedRatio = Math.min(1, Math.abs(speed) / (120 / 3.6))
    let targetFov: number
    switch (this.mode) {
      case 'chase': {
        const driving = Math.min(1, Math.abs(speed) / 8)
        this.closeFraming = reset ? driving : this.closeFraming + (driving - this.closeFraming) * (1 - Math.exp(-1.3 * dt))
        // A low rear three-quarter portrait at rest eases into a centred chase.
        // Back out on tall screens to retain the mirrors and peripheral traffic.
        const portrait = Math.max(0, 1 - this.camera.aspect)
        const back = 6.35 + 1.4 * this.closeFraming + 2.7 * portrait
          + Math.min(4, 10 * Math.max(0, .45 - this.camera.aspect))
        const space = Math.min(1,Math.max(.03,(roadWidth-4.2)/3.6))
        this.shoulder = reset ? space : this.shoulder + (space-this.shoulder)*(1-Math.exp(-5*dt))
        const side = (-1.95 + 1.83 * this.closeFraming) * Math.max(.07, 1 - 1.64 * portrait) * this.shoulder
        const height = 2.23 + .94 * this.closeFraming + .34 * portrait
        const orbitWeight = 1 - Math.exp(-(this.parked ? 23 : 5.5)*dt)
        this.spin += (this.azimuth-this.spin) * orbitWeight
        this.pitch += (this.elevation-this.pitch) * orbitWeight
        const focus = Math.min(1, Math.hypot(this.spin, this.pitch)*2.7)
        this.inspecting += (focus-this.inspecting)*orbitWeight
        const lead = (1.3 + 2.6 * this.closeFraming)*(1-this.inspecting)
        const aimHeight = 1.34 - .49 * this.closeFraming + .28 * portrait
        this.target.set(car.x + s * lead, car.y + aimHeight - .50*this.inspecting, car.z - c * lead)
        const sin = Math.sin(this.yaw+this.spin), cos = Math.cos(this.yaw+this.spin)
        // Keep the whole car in shot when a portrait display sees the long side.
        const orbitRadius = back * Math.cos(this.pitch) + Math.abs(Math.sin(this.spin))*portrait*7.3
        this.eye.set(car.x - sin * orbitRadius + cos * side, car.y + height + back*Math.sin(this.pitch),
          car.z + cos * orbitRadius + sin * side)
        targetFov = 56 + 9 * speedRatio
        break
      }
      case 'cockpit': {
        const seat = .36 * driveSide
        this.eye.set(car.x + c * seat, car.y + 1.11, car.z + s * seat)
        this.target.set(this.eye.x + 20 * s, this.eye.y - .40, this.eye.z - 20 * c)
        targetFov = 70 + 5 * speedRatio
        break
      }
      case 'tiltshift':
        // Fixed compass bearing makes successive turns readable in the miniature.
        this.eye.set(car.x - 49, car.y + 89, car.z + 65)
        this.target.set(car.x + 3 * s, car.y + 1.3, car.z - 3 * c)
        targetFov = 29
        break
    }
    const fov = reset ? targetFov : this.camera.fov + (targetFov - this.camera.fov) * (1 - Math.exp(-3.2 * dt))
    if (Math.abs(fov - this.camera.fov) > .0001) {
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
    this.camera.position.copy(this.eye)
    this.aim.copy(this.target)
    this.camera.lookAt(this.aim)
    this.initialized = true
  }

  shift(dx: number, dz: number) {
    for (const point of [this.camera.position, this.aim, this.target, this.eye]) {
      point.x += dx
      point.z += dz
    }
  }
}
