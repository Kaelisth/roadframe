import {
  Color, DirectionalLight, HemisphereLight, Mesh, MeshLambertMaterial, PerspectiveCamera,
  PlaneGeometry, Scene, Vector3, WebGLRenderer,
} from 'three'
import { GROUND_COLOR } from './palette'

/** White-model view, with a damped chase camera in the current local metre frame. */
export class DrivingScene {
  readonly scene = new Scene()
  readonly renderer: WebGLRenderer
  readonly camera = new PerspectiveCamera(56,1,.35,2600)
  private readonly ground = new Mesh(
    new PlaneGeometry(7000,7000).rotateX(-Math.PI/2),
    new MeshLambertMaterial({ color: GROUND_COLOR }),
  )
  private readonly aim = new Vector3()
  private readonly nextAim = new Vector3()
  private readonly nextCamera = new Vector3()
  private readonly resizeObserver: ResizeObserver
  private initialized = false
  private closeFraming = 0

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1,1.75))
    this.scene.background = new Color('#dbe3e9')
    this.ground.position.y = -.065
    this.scene.add(this.ground)
    const sky = new HemisphereLight('#f7fbff','#a7b4cb',1.72)
    const sun = new DirectionalLight('#fff9f0',2.05)
    sun.position.set(39,58,-43)
    this.scene.add(sky,sun)
    this.resizeObserver = new ResizeObserver(this.resize)
    this.resizeObserver.observe(canvas)
    this.resize()
  }
  private readonly resize = () => {
    const width = Math.max(1,this.canvas.clientWidth)
    const height = Math.max(1,this.canvas.clientHeight)
    this.renderer.setSize(width,height,false)
    this.camera.aspect = width/height
    this.camera.updateProjectionMatrix()
  }

  follow(car: Vector3, heading: number, dt: number, snap = false, speed = 0) {
    const s = Math.sin(heading), c = Math.cos(heading)
    // Start with a legible district overview. Move the same chase rig closer as
    // the car accelerates, with a slower zoom response than the tracking spring.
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
    const back = 116 - 86 * this.closeFraming
    const side = -58 + 49 * this.closeFraming
    const height = 116 - 90 * this.closeFraming
    const lead = 23 - 15 * this.closeFraming
    const eye = 27 - 23 * this.closeFraming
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
  render() { this.renderer.render(this.scene,this.camera) }
  dispose(releaseContext = true) {
    this.resizeObserver.disconnect()
    this.ground.geometry.dispose()
    this.ground.material.dispose()
    this.scene.clear()
    this.renderer.dispose()
    if (releaseContext) this.renderer.forceContextLoss()
  }
}
