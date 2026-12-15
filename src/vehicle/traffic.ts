import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, CylinderGeometry, DynamicDrawUsage, Float32BufferAttribute,
  type Camera, Frustum, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Object3D, PlaneGeometry, type Scene, Sphere,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Crossings } from '../map/crossings'
import type { RoadHit, RoadIndex } from '../map/roadIndex'
import type { DriveSide } from '../core/cities'
import { roadSurfaceY } from '../map/roadSurface'

const COUNT = 20
const JOIN = 0.6 // metres, including MVT quantisation on a shared road node
const palette = ['#ecf2ff', '#325884', '#232732', '#adb7c2', '#c33821', '#f6ebd8', '#49656e', '#e1a341']
type PointOfView = {x:number; y:number; z:number}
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
  const section: Point[] = []
  for (const [sx,sz] of [[-1,1],[1,1],[1,-1],[-1,-1]]) {
    const end = sz<0 ? front : rear
    for (let i=0;i<=3;i++) {
      const angle = Math.PI/6*(sx*sz < 0 ? i : 3-i)
      section.push([sx*(w-b+b*Math.cos(angle)), y, end+sz*b*(Math.sin(angle)-1)])
    }
  }
  return section
}

function shell(bottom: Point[], top: Point[], color: string, cap=false) {
  const p: number[] = []
  for (let i = 0; i < top.length; i++) {
    const j = (i + 1) % top.length
    p.push(...bottom[i], ...bottom[j], ...top[j], ...bottom[i], ...top[j], ...top[i])
    if (cap && i > 0 && j > i) p.push(...top[0], ...top[i], ...top[j])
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
  const sill = ring(.819,.185,-2.065,2.06,.16)
  const belt = ring(.885,.62,-2.18,2.122,.242)
  const shoulder = ring(.866,.812,-2.12,2.095,.296)
  const hood = ring(.806,.913,-1.51,1.86,.22)
  const canopy = ring(.802,.921,-1.16,1.632,.138)
  const roof = ring(.65,1.425,-.464,1.042,.124)
  const parts = [
    shell(ring(.952,.012,-2.22,2.16,.38), ring(.914,.016,-2.17,2.14,.38),'#08090c',true),
    shell(sill,ring(.866,.285,-2.135,2.107,.183),'#191d25'),
    shell(ring(.866,.283,-2.135,2.107,.183),belt,'#d2d5db'),
    shell(belt,shoulder,'#ffffff'),
    shell(shoulder,hood,'#ffffff'),
    shell(hood,canopy,'#ffffff'),
    shell(canopy,roof,'#192b39'),
    shell(roof,ring(.603,1.461,-.407,1.026,.141),'#fdfdfd',true),
  ]
  function trim(w: number,h: number,d: number,x: number,y: number,z: number,hex: string, roll=0) {
    parts.push(painted(new BoxGeometry(w,h,d).rotateZ(roll).translate(x,y,z),hex))
  }
  trim(1.125,.213,.081,0,.465,-2.156,'#0b101b')
  trim(1.35,.074,.042,0,.671,-2.171,'#171f26')
  trim(.082,.061,.042,0,.677,-2.182,'#b2bec7')
  trim(.42,.126,.028,0,.475,-2.205,'#b9bcc1')
  trim(.311,.048,.011,0,.481,-2.219,'#4b5057')
  for (const h of [.405,.456,.509]) trim(1.06,.013,.015,0,h,-2.195,'#515660')
  trim(1.51,.039,.115,0,.253,-2.102,'#0b1118')
  trim(1.42,.145,.034,0,.713,2.119,'#240f19')
  trim(1.26,.014,.061,0,.796,2.112,'#aab3ba')
  trim(.495,.165,.028,0,.486,2.122,'#161926')
  trim(.428,.126,.026,0,.489,2.144,'#b9bec4')
  trim(.294,.049,.014,0,.498,2.158,'#484f5a')
  trim(1.59,.092,.12,0,.248,2.058,'#101721')
  for (const side of [-1,1]) {
    trim(.082,.546,.086,side*.734,1.165,.19,'#151d25',side*.29)
    trim(.48,.137,.093,side*.492,.732,-2.139,'#151a21',side*.077)
    trim(.149,.151,.07,side*.684,.433,-2.139,'#1c2227')
    trim(.123,.028,.067,side*.681,.382,-2.147,'#a4abbd')
    trim(.037,.041,1.686,side*.87,.342,.006,'#272c30')
    for (const z of [.008,1.086]) trim(.041,.034,.171,side*.883,.758,z,'#929eaa')
    trim(.055,.103,.196,side*.858,.874,-.837,'#111418')
    trim(.042,.029,2.38,side*.797,.939,.234,'#858f97')
    trim(.194,.115,.194,side*.926,.94,-.83,'#232735')
    trim(.155,.074,.054,side*.929,.94,-.739,'#68778c')
    trim(.18,.066,.061,side*.55,.241,2.10,'#797f83')
    trim(.196,.039,.08,side*.614,.365,2.086,'#5d1f26')
    trim(.086,.493,.055,side*.744,1.159,.875,'#18222d',side*.286)
    for (const z of [-1.322,1.328]) {
      const tyre = new CylinderGeometry(.336,.336,.202,12).rotateZ(Math.PI/2)
        .translate(side*.813,.336,z)
      const rim = new CylinderGeometry(.224,.224,.022,10).rotateZ(Math.PI/2)
        .translate(side*.916,.336,z)
      parts.push(painted(tyre,'#12151a'),painted(rim,'#788591'))
      const blades: number[] = []
      for (let i=0; i<5; i++) {
        const angle = i*Math.PI*.4
        for (const [r,a] of [[.06,angle],[.195,angle-side*.364],[.195,angle+side*.36]]) {
          blades.push(side*.93,.336 + Math.cos(a)*r,z+Math.sin(a)*r)
        }
      }
      const wheel = new BufferGeometry()
      wheel.setAttribute('position',new Float32BufferAttribute(blades,3))
      wheel.computeVertexNormals()
      parts.push(painted(wheel,'#343943'))
    }
  }
  return merged(parts)
}

function lamps(front: boolean) {
  const parts: BufferGeometry[] = [-1,1].flatMap(s => [
    new BoxGeometry(.444,.035,.034).rotateZ(s*.08).translate(s*.494,.758,front?-2.189:2.135),
    new BoxGeometry(.056,.041,.218).rotateY(s*(front ? .58 : -.58)).translate(s*.76,.775,front?-2.094:2.039),
    new BoxGeometry(.195,.035,.037).translate(s*.533,.708,front?-2.19:2.139),
  ])
  if (!front) parts.push(new BoxGeometry(.33,.035,.034).translate(0,1.354,1.15))
  // Light footprints share the front and rear lamp draws. No city-wide
  // spotlights, shadow cameras or extra per-vehicle render targets.
  parts.push(new PlaneGeometry(front ? 8.2 : 3.5,front ? 13 : 3.8)
    .rotateX(-Math.PI/2).translate(0,.028,front ? -8.66 : 4.06))
  return merged(parts)
}

function fleetLights() {
  const lens = new MeshBasicMaterial({transparent:true,depthWrite:false,blending:AdditiveBlending})
  lens.onBeforeCompile = shader => {
    const field = 'varying vec3 vLampFootprint;'
    shader.vertexShader = shader.vertexShader.replace('#include <common>','#include <common>\n'+field)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        float heightScale = length(instanceMatrix[1].xyz)/max(.0001,length(instanceMatrix[0].xyz));
        if (heightScale>1.085 && position.y>1.) transformed.z+=.32;
        vLampFootprint=vec3(position.xz,0.);
        if (position.y<.1) {
          vLampFootprint.z = cameraPosition.y > instanceMatrix[3].y+.06 ? 1. : -1.;
        }`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>','#include <common>\n'+field)
      .replace('#include <opaque_fragment>', `
        if (vLampFootprint.z<0.) discard;
        if (vLampFootprint.z>.5) {
          bool front=vLampFootprint.y<0.;
          float along=abs(vLampFootprint.y)-2.16;
          float width=front ? .42+.178*along : .51+.163*along;
          float side=(abs(vLampFootprint.x)-.608)/width;
          float spread=exp2(-side*side*2.17);
          float fade=front ? smoothstep(.85,3.4,along)*(1.-smoothstep(4.3,12.7,along)) :
                             smoothstep(.0,.81,along)*(1.-smoothstep(.84,3.65,along));
          diffuseColor.a *= fade*spread*(front ? .038 : .015)*smoothstep(1.,2.4,max3(outgoingLight));
        }
        #include <opaque_fragment>`)
  }
  return lens
}

function fleetPaint() {
  const paint = new MeshStandardMaterial({ vertexColors:true, roughness:.32, metalness:.38 })
  paint.name = 'Traffic · enamel and detailing'
  paint.onBeforeCompile = shader => {
    // Only the enamel takes the instance tint. Glass, rubber, number plates
    // and brightwork retain their own finish in the same draw.
    shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', `#include <color_vertex>
      if (color.r < .62) vColor.rgb = color.rgb;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      float variant = length(instanceMatrix[1].xyz)/max(.0001,length(instanceMatrix[0].xyz));
      if (variant > 1.085 && position.y > 1. && position.z > .8) {
        transformed.z += smoothstep(.92,1.38,position.y)*.32;
      }`)
  }
  return paint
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
  speed: number
  paint: Color
  route?: Route
  x: number
  y: number
  z: number
  yaw: number
  presence: number
  retry: number
  braking: boolean
}

function yawOf(hit: RoadHit, direction: Direction) {
  return Math.atan2(-hit.tx * direction, -hit.tz * direction)
}

/** Global instancing for the entire resident window. Routing retains the source
 * line's identity so a newly loaded tile cannot inherit the previous route. */
export class Traffic {
  private readonly bodies = new InstancedMesh(bodyGeometry(),fleetPaint(),COUNT)
  private readonly running = new Color(1,1,1)
  private readonly stop = new Color(3,3,3)
  private readonly fronts = new InstancedMesh(lamps(true), fleetLights(), COUNT)
  private readonly rears = new InstancedMesh(lamps(false), fleetLights(), COUNT)
  private readonly batches = [this.bodies, this.fronts, this.rears]
  private readonly pose = new Object3D()
  private readonly view = new Frustum()
  private readonly projection = new Matrix4()
  private readonly bound = new Sphere()
  private eye?: PointOfView
  private playerX = 0
  private playerZ = 0
  private readonly drivers: Driver[] = []
  private seed = 0x41e06c9d
  private candidates: Readonly<RoadHit>[] = []
  private nearbyRoads = false
  private revision = -1
  private poolX = Infinity
  private poolZ = Infinity
  private driveSide: DriveSide = 1

  constructor(scene: Scene, private readonly index: RoadIndex, private readonly lights?: Crossings) {
    this.bodies.name = 'Traffic bodies'
    this.fronts.name = 'Traffic headlights'
    this.rears.name = 'Traffic taillights'
    for (const mesh of this.batches) {
      mesh.count = 0
      mesh.frustumCulled = false
      mesh.layers.enable(1)
      mesh.receiveShadow = true
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      scene.add(mesh)
    }
    for (let i = 0; i < COUNT; i++) {
      this.drivers.push({ speed: 0, cruise: 6.5 + this.random() * 6, paint: new Color(palette[i % palette.length]),
        x: 0, y: 0, z: 0, yaw: 0, retry: 0, presence: 0, braking: false })
    }
    this.setNightFactor(1)
  }

  setNightFactor(value: number) {
    const n = Math.max(0, Math.min(1, value))
    this.fronts.material.color.set('#d7edff').multiplyScalar(.82 + 3.5 * n)
    this.rears.material.color.set('#ff2824').multiplyScalar(1.09 + 3.33 * n)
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
      driver.speed = driver.cruise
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

  private drive(driver: Driver, dt: number, x: number, z: number, layer?: number) {
    let route = driver.route!
    const current = this.index.resolve(route.hit.key, driver.x, driver.z)
    if (!current || current.line !== route.hit.line) { driver.route = undefined; return }
    route.hit = current
    const stop = this.lights?.stop(driver.x,driver.z,current.tx*route.direction,current.tz*route.direction,
      roadSurfaceY(current.line.roadClass,current.line.layer),current.width,driver.speed) ?? Infinity
    // Ease back up to the route speed after waiting behind a light or a queue.
    const rate = Math.min(driver.cruise,driver.speed+3.5*dt,Math.sqrt(stop*7.5),stop*1.75)
    let distance = rate * dt
    if (layer === current.line.layer) {
      const dx = x-driver.x, dz = z-driver.z
      const range = (dx*current.tx+dz*current.tz)*route.direction
      const lateral = Math.abs(dx*current.tz-dz*current.tx)
      // Leave a parked player room to orbit and a moving player a braking
      // interval. Opposing traffic can still pass in the other lane.
      if (range>0 && range<20 && lateral<2.45) {
        distance *= Math.min(1,Math.max(0,(range-11.5)/6))
      }
    }
    // Preserve a short headway when two routes merge into the same lane.
    for (const other of this.drivers) {
      const leader = other.route
      if (!leader || leader === route || leader.hit.key !== current.key || leader.direction !== route.direction) continue
      const ahead = (leader.t - route.t) * route.direction * current.length
      if (ahead > 0) distance = Math.min(distance, Math.max(0, ahead - 5.3))
    }
    if (dt>0) {
      const speed=distance/dt
      driver.braking = speed < .4 || speed < driver.speed-.005
      driver.speed = speed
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

  /** For clients that draw the whole fleet in a single view. */
  update(delta: number, playerX: number, playerZ: number, layer?: number, eye?: PointOfView) {
    this.advance(delta,playerX,playerZ,layer,eye)
    this.prepareView()
  }

  advance(delta: number, playerX: number, playerZ: number, layer?: number, eye?: PointOfView) {
    this.playerX = playerX
    this.playerZ = playerZ
    this.eye = eye
    const dt = Math.min(.1, Math.max(0, delta))
    if (this.index.revision !== this.revision || Math.hypot(playerX-this.poolX, playerZ-this.poolZ) > 45) {
      this.refreshPool(playerX, playerZ)
    }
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
          this.drive(driver, dt, playerX, playerZ, layer)
        }
      }
      driver.presence = Math.max(0, Math.min(1, driver.presence + (driver.route ? 1 : -1) * dt * 3))
    }
  }

  /** Simulation and the atlas always see all drivers. Compact the three GPU
   * batches independently for the road mirror and the actual driving lens. */
  prepareView(camera?: Camera) {
    const { eye, playerX, playerZ } = this
    if (camera) {
      this.view.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      // On the main view, include the 15 m beam footprint at full wagon scale.
      // The camera below the road sees the lenses alone.
      this.bound.radius = camera.position.y < 0 ? 3.4 : 17
    }
    let row = 0
    for (const [i, driver] of this.drivers.entries()) {
      if (!driver.presence) continue
      if (camera) {
        this.bound.center.set(driver.x,driver.y+.8,driver.z)
        if (!this.view.intersectsSphere(this.bound)) continue
      }
      // A short scale ease hides replacement of a removed road before a new spawn.
      const scale = driver.presence * driver.presence * (3 - 2 * driver.presence)
      if (eye && eye.y < 10) {
        const dx = driver.x - eye.x, dz = driver.z - eye.z
        // Fast overtakes can send a chase camera through another vehicle.
        // Exclude a car wholly behind the focal point while it covers the lens.
        const ex = playerX-eye.x, ez = playerZ-eye.z
        const t = Math.max(0, Math.min(.78, (dx*ex+dz*ez)/Math.max(.1,ex*ex+ez*ez)))
        if ((dx-t*ex)**2+(dz-t*ez)**2 < 2.75**2) continue
      }
      this.pose.position.set(driver.x, driver.y, driver.z)
      this.pose.rotation.y = driver.yaw
      const wagon = i%4 === 1
      this.pose.scale.set(scale,scale*(wagon ? 1.12 : 1),scale*(wagon ? 1.04 : i%4 === 3 ? .94 : 1))
      this.pose.updateMatrix()
      this.bodies.setColorAt(row, driver.paint)
      this.rears.setColorAt(row, driver.braking ? this.stop : this.running)
      for (const mesh of this.batches) mesh.setMatrixAt(row, this.pose.matrix)
      row++
    }
    for (const mesh of this.batches) {
      mesh.count = row
      mesh.instanceMatrix.needsUpdate = true
    }
    if (this.bodies.instanceColor) this.bodies.instanceColor.needsUpdate = true
    if (this.rears.instanceColor) this.rears.instanceColor.needsUpdate = true
  }

  /** Map rendering never touches the instance matrices or mutates a route. */
  visitDrivers(draw: (x: number, z: number, yaw: number, alpha: number) => void) {
    for (const car of this.drivers) if (car.presence > 0) draw(car.x, car.z, -car.yaw, car.presence)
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
