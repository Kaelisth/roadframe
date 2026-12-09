import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, Float32BufferAttribute,
  InstancedMesh, MeshBasicMaterial, MeshStandardMaterial, Object3D, type Scene,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { RoadHit, RoadIndex } from '../map/roadIndex'
import type { DriveSide } from '../core/cities'
import { roadSurfaceY } from '../map/roadSurface'

const COUNT = 20
const JOIN = 0.6 // metres, including MVT quantisation on a shared road node
const palette = ['#8db4cc', '#ff8c4a', '#e1cbb5', '#65ada1', '#cd7375', '#9e97c5', '#b6bdc5']
type Direction = 1 | -1
type Point = [number, number, number]

function painted(source: BufferGeometry, hex: string) {
  const geometry = source.index ? source.toNonIndexed() : source
  if (geometry !== source) source.dispose()
  geometry.deleteAttribute('uv')
  const color = new Color(hex)
  const colors = new Float32Array(geometry.getAttribute('position').count * 3)
  for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i)
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}

function ring(w: number, y: number, front: number, rear: number, b: number): Point[] {
  return [[-w, y, front+b], [-w, y, rear-b], [-w+b, y, rear], [w-b, y, rear],
    [w, y, rear-b], [w, y, front+b], [w-b, y, front], [-w+b, y, front]]
}

function shell(bottom: Point[], top: Point[], color: string) {
  const p: number[] = []
  for (let i = 0; i < top.length; i++) {
    const j = (i + 1) % top.length
    p.push(...bottom[i], ...bottom[j], ...top[j], ...bottom[i], ...top[j], ...top[i])
    if (i > 0 && j > i) p.push(...top[0], ...top[i], ...top[j])
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(p, 3))
  geometry.computeVertexNormals()
  return painted(geometry, color)
}

function merged(parts: BufferGeometry[]) {
  const unified = mergeGeometries(parts)!
  for (const part of parts) part.dispose()
  return unified
}

function bodyGeometry() {
  const waist = ring(.92, .67, -2.13, 2.02, .18)
  const shoulder = ring(.86, .92, -2.0, 1.97, .19)
  const roof = ring(.65, 1.44, -.61, 1.12, .12)
  const parts = [
    shell(ring(.85, .30, -2.02, 2, .23), waist, '#9eacb8'),
    shell(waist, shoulder, '#f0f2f6'),
    shell(ring(.80, .93, -1.18, 1.60, .17), roof, '#364552'),
    shell(roof, ring(.64, 1.47, -.60, 1.11, .12), '#c4d0db'),
  ]
  for (const x of [-.85, .85]) {
    for (const z of [-1.24, 1.20]) {
      const tire = new CylinderGeometry(.32, .32, .18, 8).rotateZ(Math.PI / 2).translate(x, .32, z)
      parts.push(painted(tire, '#26323b'))
    }
  }
  return merged(parts)
}

function lamps(front: boolean) {
  return merged([-1, 1].map(side =>
    new BoxGeometry(front ? .44 : .51, .105, .09)
      .translate(side * .60, .76, front ? -2.11 : 2.015)))
}

interface Route {
  hit: RoadHit
  direction: Direction
  t: number
  // Bridge between lane positions at a junction, in relative ground metres.
  enterT: number
  lateralX: number
  lateralZ: number
  enterYaw: number
}

interface Driver {
  cruise: number
  paint: Color
  route?: Route
  x: number
  y: number
  z: number
  yaw: number
  presence: number
  retry: number
}

function yawOf(hit: RoadHit, direction: Direction) {
  return Math.atan2(-hit.tx * direction, -hit.tz * direction)
}

/** Global instancing for the entire resident window. Routing retains the source
 * line's identity so a newly loaded tile cannot inherit the previous route. */
export class Traffic {
  private readonly bodies = new InstancedMesh(bodyGeometry(), new MeshStandardMaterial({
    vertexColors: true, roughness: .42, metalness: .36,
  }), COUNT)
  private readonly fronts = new InstancedMesh(lamps(true), new MeshBasicMaterial(), COUNT)
  private readonly rears = new InstancedMesh(lamps(false), new MeshBasicMaterial(), COUNT)
  private readonly batches = [this.bodies, this.fronts, this.rears]
  private readonly pose = new Object3D()
  private readonly drivers: Driver[] = []
  private seed = 0x41e06c9d
  private candidates: Readonly<RoadHit>[] = []
  private nearbyRoads = false
  private revision = -1
  private poolX = Infinity
  private poolZ = Infinity
  private driveSide: DriveSide = 1

  constructor(scene: Scene, private readonly index: RoadIndex) {
    this.bodies.name = 'Traffic bodies'
    this.fronts.name = 'Traffic headlights'
    this.rears.name = 'Traffic taillights'
    for (const mesh of this.batches) {
      mesh.count = 0
      mesh.frustumCulled = false
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      scene.add(mesh)
    }
    for (let i = 0; i < COUNT; i++) {
      this.drivers.push({ cruise: 6.5 + this.random() * 6, paint: new Color(palette[i % palette.length]),
        x: 0, y: 0, z: 0, yaw: 0, retry: 0, presence: 0 })
    }
    this.setNightFactor(1)
  }

  setNightFactor(value: number) {
    const n = Math.max(0, Math.min(1, value))
    this.fronts.material.color.set('#d7edff').multiplyScalar(.82 + 3.5 * n)
    this.rears.material.color.set('#ff4334').multiplyScalar(1.3 + 6 * n)
  }

  setDriveSide(side: DriveSide) {
    if (this.driveSide === side) return
    this.driveSide = side
    this.reset()
  }

  private lane(hit: RoadHit, direction: Direction) {
    const shift = this.driveSide * direction * Math.max(0, Math.min(3.2, hit.width * .24, hit.width / 2 - .96))
    return { x: hit.tz * shift, z: -hit.tx * shift }
  }

  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  private refreshPool(x: number, z: number) {
    this.poolX = x
    this.poolZ = z
    this.revision = this.index.revision
    this.candidates = this.index.query(x, z, 320)
    this.nearbyRoads = this.candidates.length > 0
    if (!this.nearbyRoads) this.candidates = Array.from(this.index.segments())
  }

  private spawn(driver: Driver, slot: number, x: number, z: number) {
    const targetRadius = slot < 7 ? 115 : 285
    for (let attempt = 0; attempt < 56 && this.candidates.length; attempt++) {
      const s = this.candidates[Math.floor(this.random() * this.candidates.length)]
      if (s.length < 4 || s.width < 2.1) continue
      const direction = s.line.oneWay || (this.random() > .5 ? 1 : -1)
      // Sample only the portion of a long segment near the player, when available.
      const reach = targetRadius / s.length
      const lo = Math.max(0, s.t - reach), hi = Math.min(1, s.t + reach)
      const t = lo + this.random() * (hi - lo)
      const offset = this.lane(s, direction)
      const px = s.ax + s.tx * s.length * t + offset.x, pz = s.az + s.tz * s.length * t + offset.z
      const distance = Math.hypot(px - x, pz - z)
      if (distance < 12 || (distance > targetRadius && attempt < 45)) continue
      if (this.drivers.some(other => other !== driver && (other.route || other.presence > 0) &&
          Math.hypot(px - other.x, pz - other.z) < 9)) continue
      driver.x = px
      driver.z = pz
      driver.yaw = yawOf(s, direction)
      driver.route = { hit: s, direction, t, enterT: t, lateralX: offset.x, lateralZ: offset.z, enterYaw: driver.yaw }
      return
    }
    driver.retry = .5 + this.random()
  }

  private advanceAtJunction(route: Route, driver: Driver): Route | undefined {
    const from = route.hit
    const forward = route.direction === 1
    const x = forward ? from.bx : from.ax, z = forward ? from.bz : from.az
    const realEnd = forward ? from.endNode : from.startNode
    const vertex = forward ? from.endVertex : from.startVertex
    let score = -Infinity
    let next: Route | undefined
    for (const h of this.index.query(x, z, JOIN)) {
      if (h.key === from.key || h.width < 2.1) continue
      const atA = h.t * h.length < JOIN, atB = (1 - h.t) * h.length < JOIN
      const changesLayer = from.line.layer !== h.line.layer
      // An endpoint-to-interior planar crossing cannot connect bridge decks.
      if (changesLayer && !(vertex && (atA && h.startVertex && (realEnd || h.startNode) ||
          atB && h.endVertex && (realEnd || h.endNode)))) continue
      for (const direction of [1, -1] as const) {
        if (h.line.oneWay && h.line.oneWay !== direction) continue
        const t = atA ? 0 : atB ? 1 : h.t
        if ((direction === 1 ? 1-t : t) * h.length < .15) continue
        const alignment = (from.tx * h.tx + from.tz * h.tz) * direction * route.direction
        if (alignment < -.65) continue
        const value = alignment + .45 * this.random() + (h.line === from.line ? .25 : 0) - (changesLayer ? .30 : 0)
        if (value <= score) continue
        score = value
        const shift = this.lane(from, route.direction)
        const baseX = h.ax + h.tx * h.length * t, baseZ = h.az + h.tz * h.length * t
        next = { hit: h, direction, t, enterT: t,
          lateralX: x + shift.x - baseX, lateralZ: z + shift.z - baseZ, enterYaw: driver.yaw }
      }
    }
    return next
  }

  private drive(driver: Driver, dt: number) {
    let route = driver.route!
    const current = this.index.resolve(route.hit.key, driver.x, driver.z)
    if (!current || current.line !== route.hit.line) { driver.route = undefined; return }
    route.hit = current
    let distance = driver.cruise * dt
    // Preserve a short headway when two routes merge into the same lane.
    for (const other of this.drivers) {
      const leader = other.route
      if (!leader || leader === route || leader.hit.key !== current.key || leader.direction !== route.direction) continue
      const ahead = (leader.t - route.t) * route.direction * current.length
      if (ahead > 0) distance = Math.min(distance, Math.max(0, ahead - 5.3))
    }
    for (let hop = 0; hop < 8; hop++) {
      const left = (route.direction === 1 ? 1-route.t : route.t) * route.hit.length
      if (distance < left || distance === 0) {
        route.t += route.direction * distance / route.hit.length
        break
      }
      route.t = route.direction === 1 ? 1 : 0
      const next = this.advanceAtJunction(route, driver)
      if (!next) { driver.route = undefined; return }
      distance -= left
      driver.route = route = next
    }
    const h = route.hit, offset = this.lane(h, route.direction)
    const blend = Math.min(1, Math.abs(route.t - route.enterT) * h.length / Math.min(4.5, h.length))
    const u = blend * blend * (3 - 2 * blend)
    driver.x = h.ax + h.tx * h.length * route.t + route.lateralX + (offset.x - route.lateralX) * u
    driver.z = h.az + h.tz * h.length * route.t + route.lateralZ + (offset.z - route.lateralZ) * u
    driver.y = roadSurfaceY(h.line.roadClass, h.line.layer)
    const yaw = yawOf(h, route.direction) - route.enterYaw
    driver.yaw = route.enterYaw + Math.atan2(Math.sin(yaw), Math.cos(yaw)) * u
  }

  update(delta: number, playerX: number, playerZ: number) {
    const dt = Math.min(.1, Math.max(0, delta))
    if (this.index.revision !== this.revision || Math.hypot(playerX-this.poolX, playerZ-this.poolZ) > 45) {
      this.refreshPool(playerX, playerZ)
    }
    let row = 0
    for (const [i, driver] of this.drivers.entries()) {
      if (!driver.route && driver.presence <= 0) {
        driver.retry -= dt
        if (driver.retry <= 0) this.spawn(driver, i, playerX, playerZ)
      }
      if (driver.route) {
        // Release cars beyond the visible fog band as the player traverses a
        // large z15 cell, even when that particular tile has not yet unloaded.
        if (Math.hypot(driver.x - playerX, driver.z - playerZ) > 400 && this.nearbyRoads) {
          driver.route = undefined
        } else {
          this.drive(driver, dt)
        }
      }
      driver.presence = Math.max(0, Math.min(1, driver.presence + (driver.route ? 1 : -1) * dt * 3))
      if (!driver.presence) continue
      // A short scale ease hides replacement of a removed road before a new spawn.
      const scale = driver.presence * driver.presence * (3 - 2 * driver.presence)
      this.pose.position.set(driver.x, driver.y, driver.z)
      this.pose.rotation.y = driver.yaw
      this.pose.scale.setScalar(scale)
      this.pose.updateMatrix()
      this.bodies.setColorAt(row, driver.paint)
      for (const mesh of this.batches) mesh.setMatrixAt(row, this.pose.matrix)
      row++
    }
    for (const mesh of this.batches) {
      mesh.count = row
      mesh.instanceMatrix.needsUpdate = true
    }
    if (this.bodies.instanceColor) this.bodies.instanceColor.needsUpdate = true
  }

  /** Driver fractions stay tile-local. Translate silhouettes fading from a
   * removed tile and the last displayed positions used for spawn spacing. */
  shift(dx: number, dz: number) {
    this.revision = -1
    for (const driver of this.drivers) { driver.x += dx; driver.z += dz }
  }

  reset() {
    for (const driver of this.drivers) { driver.route = undefined; driver.retry = driver.presence = 0 }
    this.revision = -1
    this.candidates = []
    for (const mesh of this.batches) mesh.count = 0
  }

  dispose() {
    this.reset()
    for (const mesh of this.batches) {
      mesh.removeFromParent()
      mesh.dispose()
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
    this.drivers.length = 0
  }
}
