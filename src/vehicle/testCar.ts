import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Vector3,
} from 'three'
import { roadSurfaceY } from '../map/roadSurface'
import type { RoadConstraint } from './roadConstraint'

/** Half the widest body element, including the mirrors (in ground metres). */
export const CAR_HALF_WIDTH = 1.12
const MAX_SPEED = 120 / 3.6
const CRUISE_SPEED = 54 / 3.6
const TYRE_BOTTOM = 0.51 - 0.38
const SHADOW_LIFT = 0.012 // clears the lane markings at surface + 0.008 m

export type DriveAction = 'forward' | 'backward' | 'left' | 'right' | 'boost' | 'handbrake'

const keyActions: Record<string, DriveAction> = {
  ArrowUp: 'forward', KeyW: 'forward', ArrowDown: 'backward', KeyS: 'backward',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ShiftLeft: 'boost', ShiftRight: 'boost', Space: 'handbrake',
}

type Point = [number, number, number]

// Batch the sprung body and the unsprung wheels independently.
function makeModel() {
  const vertices: number[] = [], colors: number[] = []
  const tint = new Color()
  function triangle(a: Point, b: Point, c: Point, color: string) {
    vertices.push(...a, ...b, ...c)
    tint.set(color)
    for (let i = 0; i < 3; i++) colors.push(tint.r, tint.g, tint.b)
  }
  function part(geometry: BufferGeometry, x: number, y: number, z: number, color: string) {
    geometry.translate(x, y, z)
    const points = geometry.getAttribute('position'), index = geometry.getIndex()
    const count = index ? index.count : points.count
    tint.set(color)
    for (let i = 0; i < count; i++) {
      const n = index ? index.getX(i) : i
      vertices.push(points.getX(n), points.getY(n), points.getZ(n))
      colors.push(tint.r, tint.g, tint.b)
    }
    geometry.dispose()
  }
  function box(w: number, h: number, d: number, x: number, y: number, z: number, color: string) {
    part(new BoxGeometry(w, h, d), x, y, z, color)
  }
  function ring(halfWidth: number, y: number, front: number, rear: number, bevel: number): Point[] {
    const w = halfWidth, b = bevel
    return [[-w+b,y,front],[w-b,y,front],[w,y,front+b],[w,y,rear-b],
      [w-b,y,rear],[-w+b,y,rear],[-w,y,rear-b],[-w,y,front+b]]
  }
  function sides(base: Point[], top: Point[], color: string) {
    for (let i = 0; i < base.length; i++) {
      const j = (i + 1) % base.length
      triangle(base[i], top[i], top[j], color)
      triangle(base[i], top[j], base[j], color)
    }
  }
  function lid(points: Point[], color: string) {
    for (let i = 1; i < points.length - 1; i++) triangle(points[0], points[i+1], points[i], color)
  }
  const sill = ring(.90,.38,-2.11,2.10,.18)
  const belt = ring(.99,.66,-2.16,2.14,.18)
  const hood = ring(.94,1.03,-2.05,2.06,.14)
  sides(sill, belt, '#343934')
  sides(belt, hood, '#f87926')
  lid(hood, '#ff8025')
  const glassBase = ring(.89,1.035,-1.10,1.73,.12)
  const glassTop = ring(.73,1.61,-.57,1.29,.13)
  sides(glassBase, glassTop, '#354647')
  const roof = ring(.75,1.65,-.57,1.31,.14)
  sides(glassTop, roof, '#db651e')
  lid(roof, '#ef7520')

  // Forward-facing high-contrast survey chevron on the roof.
  triangle([0,1.657,-.36],[-.43,1.657,.24],[0,1.657,.01], '#fff3d7')
  triangle([0,1.657,-.36],[0,1.657,.01],[.43,1.657,.24], '#fff3d7')
  for (const side of [-1, 1]) {
    box(.39,.13,.075,side*.62,.84,-2.12,'#fff1cf')
    box(.47,.14,.08,side*.58,.85,2.1,'#a33422')
    box(.22,.13,.20,side*1.01,1.12,-.74,'#dd7028')
  }
  box(.42,.14,.02,0,.81,2.12,'#eadfc9')
  function finishBatch() {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(vertices, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    geometry.translate(0, -TYRE_BOTTOM, 0)
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    vertices.length = 0
    colors.length = 0
    return geometry
  }
  const body = finishBatch()
  for (const side of [-1, 1]) {
    for (const z of [-1.34,1.33]) {
      const tire = new CylinderGeometry(.38,.38,.19,12).rotateZ(Math.PI/2)
      part(tire, side*.94,.51,z,'#2a302e')
      const hub = new CylinderGeometry(.19,.19,.025,10).rotateZ(Math.PI/2)
      part(hub, side*1.045,.51,z,'#69736c')
    }
  }
  return { body, wheels: finishBatch() }
}

function makeShadow() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const ctx = canvas.getContext('2d')!
  const shade = ctx.createRadialGradient(32,32,12,32,32,32)
  shade.addColorStop(0,'rgba(31,39,31,0.58)')
  shade.addColorStop(.65,'rgba(31,39,31,0.25)')
  shade.addColorStop(1,'rgba(31,39,31,0)')
  ctx.fillStyle = shade
  ctx.fillRect(0,0,64,64)
  const geometry = new PlaneGeometry(3.5,6.2).rotateX(-Math.PI/2)
  const shadow = new Mesh(geometry, new MeshBasicMaterial({
    map: new CanvasTexture(canvas), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }))
  shadow.position.set(.12, SHADOW_LIFT, .16)
  return shadow
}

const approach = (value: number, target: number, limit: number) =>
  value + Math.max(-limit, Math.min(limit, target - value))

export class TestCar {
  readonly mesh = new Group()
  private readonly material = new MeshLambertMaterial({ vertexColors: true })
  private readonly body: Mesh<BufferGeometry, MeshLambertMaterial>
  private readonly wheels: Mesh<BufferGeometry, MeshLambertMaterial>
  private readonly shadow = makeShadow()
  private readonly keys = new Set<string>()
  private readonly touch = new Set<DriveAction>()
  private steering = 0
  private rollRate = 0
  private pitchRate = 0
  /** Clockwise from north. World velocity stays in east/south ground metres per second. */
  heading = -Math.PI / 2
  vx = 0
  vz = 0
  speed = 0

  constructor() {
    const model = makeModel()
    this.body = new Mesh(model.body, this.material)
    this.wheels = new Mesh(model.wheels, this.material)
    this.mesh.add(this.shadow, this.wheels, this.body)
    this.reset()
    window.addEventListener('keydown',this.keyDown)
    window.addEventListener('keyup',this.keyUp)
    window.addEventListener('blur',this.clearInput)
    document.addEventListener('visibilitychange',this.onVisibility)
  }
  get position(): Vector3 { return this.mesh.position }

  setInput(action: DriveAction, pressed: boolean) {
    if (pressed) this.touch.add(action)
    else this.touch.delete(action)
  }

  readonly clearInput = () => {
    this.keys.clear()
    this.touch.clear()
  }
  private readonly onVisibility = () => {
    if (document.hidden) this.clearInput()
  }
  private readonly keyDown = (event: KeyboardEvent) => {
    const field = event.target instanceof HTMLElement && (event.target.isContentEditable ||
      ['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName))
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('dialog')) return
    if (event.code === 'Space' && target?.closest('button, a') && this.speed === 0 &&
      !this.held('forward') && !this.held('backward')) return
    if (field || event.ctrlKey || event.altKey || event.metaKey || !(event.code in keyActions)) return
    event.preventDefault()
    this.keys.add(event.code)
  }
  private readonly keyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code)
  }
  private held(action: DriveAction): boolean {
    if (this.touch.has(action)) return true
    for (const key of this.keys) if (keyActions[key] === action) return true
    return false
  }

  update(dt: number, roads?: Pick<RoadConstraint, 'step'>) {
    const elapsed = Math.max(0, Math.min(dt, 0.05))
    const steps = Math.max(1, Math.ceil(elapsed * 120))
    const h = elapsed / steps
    const throttle = Number(this.held('forward')) - Number(this.held('backward'))
    const turn = Number(this.held('right')) - Number(this.held('left'))
    const handbrake = this.held('handbrake')
    const limit = this.held('boost') ? MAX_SPEED : CRUISE_SPEED

    for (let i = 0; i < steps; i++) {
      const oldX = this.vx, oldZ = this.vz
      this.steering += (turn - this.steering) * (1 - Math.exp(-12 * h))
      const along = oldX * Math.sin(this.heading) - oldZ * Math.cos(this.heading)
      const magnitude = Math.abs(along)
      // A bicycle-like steering response: yaw reverses in reverse, vanishes at
      // rest and converges to a smaller value as cornering speed increases.
      const yaw = this.steering * (along / (3.5 + magnitude)) *
        (handbrake ? 3.1 : 2.0) / (1 + magnitude * 0.033)
      this.heading = (this.heading + yaw * h) % (2 * Math.PI)

      const sin = Math.sin(this.heading), cos = Math.cos(this.heading)
      let longitudinal = oldX * sin - oldZ * cos
      const lateral = (oldX * cos + oldZ * sin) * Math.exp(-(handbrake ? 1.25 : 14) * h)
      if (throttle) {
        const target = throttle > 0 ? limit : -8
        const serviceBrake = longitudinal * throttle < 0
        longitudinal = approach(longitudinal, target, (serviceBrake ? 16 : 9.5) * h)
      } else {
        longitudinal = approach(longitudinal, 0, (1.05 + 0.003 * longitudinal ** 2) * h)
      }
      if (handbrake) longitudinal = approach(longitudinal, 0, (throttle ? 6 : 12) * h)

      this.vx = longitudinal * sin + lateral * cos
      this.vz = -longitudinal * cos + lateral * sin
      const speed = Math.hypot(this.vx, this.vz)
      if (speed > MAX_SPEED) {
        this.vx *= MAX_SPEED / speed
        this.vz *= MAX_SPEED / speed
      }

      let deck = roadSurfaceY('minor', 0)
      if (roads) {
        const step = roads.step({
          x: this.position.x, z: this.position.z, heading: this.heading, vx: this.vx, vz: this.vz,
        }, h)
        this.position.x = step.x
        this.position.z = step.z
        this.heading = step.heading
        this.vx = step.vx
        this.vz = step.vz
        deck = step.surfaceY
      } else {
        this.position.x += this.vx * h
        this.position.z += this.vz * h
      }

      const direction = this.vx * Math.sin(this.heading) - this.vz * Math.cos(this.heading)
      this.speed = Math.hypot(this.vx, this.vz) * (direction < 0 ? -1 : 1)
      if (h > 0) {
        const ax = (this.vx - oldX) / h, az = (this.vz - oldZ) / h
        const sideAccel = ax * cos + az * sin
        const forwardAccel = ax * sin - az * cos
        const targetRoll = Math.max(-0.075, Math.min(0.075, sideAccel * 0.0035))
        const targetPitch = Math.max(-0.050, Math.min(0.050, forwardAccel * 0.003))
        this.rollRate += (100 * (targetRoll - this.body.rotation.z) - 17 * this.rollRate) * h
        this.pitchRate += (100 * (targetPitch - this.body.rotation.x) - 17 * this.pitchRate) * h
        this.body.rotation.z += this.rollRate * h
        this.body.rotation.x += this.pitchRate * h
        this.position.y += (deck - this.position.y) * (1 - Math.exp(-18 * h))
      }
      // Wheels and shadow use the sampled surface exactly; only the body springs.
      this.wheels.position.y = deck - this.position.y
      this.shadow.position.y = deck + SHADOW_LIFT - this.position.y
    }
    this.mesh.rotation.y = -this.heading
  }

  reset() {
    this.clearInput()
    this.heading = -Math.PI / 2
    this.speed = this.vx = this.vz = 0
    this.steering = this.rollRate = this.pitchRate = 0
    this.position.set(0, roadSurfaceY('minor', 0), 0)
    this.wheels.position.y = 0
    this.shadow.position.y = SHADOW_LIFT
    this.body.rotation.set(0, 0, 0)
    this.mesh.rotation.y = -this.heading
  }
  dispose() {
    this.clearInput()
    window.removeEventListener('keydown',this.keyDown)
    window.removeEventListener('keyup',this.keyUp)
    window.removeEventListener('blur',this.clearInput)
    document.removeEventListener('visibilitychange',this.onVisibility)
    this.mesh.removeFromParent()
    this.body.geometry.dispose()
    this.wheels.geometry.dispose()
    this.material.dispose()
    this.shadow.geometry.dispose()
    this.shadow.material.map?.dispose()
    this.shadow.material.dispose()
  }
}
