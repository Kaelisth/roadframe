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

  constructor(private readonly camera: PerspectiveCamera) {}

  setMode(mode: CameraMode) {
    if (mode !== this.mode) {
      this.mode = mode
      this.initialized = false
    }
  }

  follow(car: Vector3, heading: number, dt: number, snap = false, speed = 0, driveSide: 1 | -1 = 1) {
    const s = Math.sin(heading), c = Math.cos(heading)
    const reset = snap || !this.initialized
    const speedRatio = Math.min(1, Math.abs(speed) / (120 / 3.6))
    let targetFov: number
    switch (this.mode) {
      case 'chase': {
        const driving = Math.min(1, Math.abs(speed) / 8)
        this.closeFraming = reset ? driving : this.closeFraming + (driving - this.closeFraming) * (1 - Math.exp(-1.3 * dt))
        const back = 13.5 - 5 * this.closeFraming
        const side = -5.5 + 5.1 * this.closeFraming
        const height = 7 - 3.6 * this.closeFraming
        const lead = 5.5 - 1.2 * this.closeFraming
        this.target.set(car.x + s * lead, car.y + 2.4 - this.closeFraming, car.z - c * lead)
        this.eye.set(car.x - s * back + c * side, car.y + height, car.z + c * back + s * side)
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
    // The driver's head stays on the seat, even through a hairpin or a dropped frame.
    const weight = reset || this.mode === 'cockpit' ? 1 : 1 - Math.exp(-6.8 * dt)
    this.camera.position.lerp(this.eye, weight)
    this.aim.lerp(this.target, weight)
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
