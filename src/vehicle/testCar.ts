import {
  BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, MeshLambertMaterial, PlaneGeometry, Vector3,
} from 'three'

export type DriveAction = 'forward' | 'backward' | 'left' | 'right' | 'boost'

const keyActions: Record<string, DriveAction> = {
  ArrowUp: 'forward', KeyW: 'forward', ArrowDown: 'backward', KeyS: 'backward',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ShiftLeft: 'boost', ShiftRight: 'boost',
}

type Point = [number, number, number]

// All parts, including lamps and heading mark, share one geometry and material.
function makeBody(): BufferGeometry {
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
    for (const z of [-1.34,1.33]) {
      const tire = new CylinderGeometry(.38,.38,.19,12).rotateZ(Math.PI/2)
      part(tire, side*.94,.51,z,'#2a302e')
      const hub = new CylinderGeometry(.19,.19,.025,10).rotateZ(Math.PI/2)
      part(hub, side*1.045,.51,z,'#69736c')
    }
    box(.39,.13,.075,side*.62,.84,-2.12,'#fff1cf')
    box(.47,.14,.08,side*.58,.85,2.1,'#a33422')
    box(.22,.13,.20,side*1.01,1.12,-.74,'#dd7028')
  }
  box(.42,.14,.02,0,.81,2.12,'#eadfc9')
  const result = new BufferGeometry()
  result.setAttribute('position', new Float32BufferAttribute(vertices,3))
  result.setAttribute('color', new Float32BufferAttribute(colors,3))
  result.computeVertexNormals()
  result.computeBoundingSphere()
  return result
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
  shadow.position.set(.12,.385,.16)
  return shadow
}

export class TestCar {
  readonly mesh = new Group()
  private readonly body = new Mesh(makeBody(), new MeshLambertMaterial({ vertexColors: true }))
  private readonly shadow = makeShadow()
  private readonly keys = new Set<string>()
  private readonly touch = new Set<DriveAction>()
  /** Heading clockwise from north. The Three.js ground plane is X east, Z south. */
  heading = -Math.PI / 2
  /** Signed ground speed, in metres per second. */
  speed = 0

  constructor() {
    this.body.position.y = .235  // tyre contact at the layer-zero ribbon elevation
    this.mesh.add(this.shadow,this.body)
    this.mesh.rotation.y = -this.heading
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

  update(dt: number) {
    const forward = Number(this.held('forward')) - Number(this.held('backward'))
    const turn = Number(this.held('right')) - Number(this.held('left'))
    const cruise = this.held('boost') ? 120 / 3.6 : 54 / 3.6
    const target = forward < 0 ? -8 : forward * cruise
    const acceleration = forward && Math.sign(target) === Math.sign(this.speed) ? 10 : 16
    const change = Math.min(Math.abs(target-this.speed), acceleration*dt)
    this.speed += Math.sign(target-this.speed)*change
    const turnRate = 1.6 / (1 + Math.abs(this.speed)*.035)
    this.heading = (this.heading + turn*turnRate*dt*(this.speed < -.1 ? -1 : 1)) % (2*Math.PI)
    this.mesh.rotation.y = -this.heading
    this.position.x += Math.sin(this.heading)*this.speed*dt
    this.position.z -= Math.cos(this.heading)*this.speed*dt
  }

  reset() {
    this.clearInput()
    this.heading = -Math.PI / 2
    this.speed = 0
    this.position.set(0,0,0)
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
    this.body.material.dispose()
    this.shadow.geometry.dispose()
    this.shadow.material.map?.dispose()
    this.shadow.material.dispose()
  }
}
