import {
  Color, DynamicDrawUsage, type Camera, Frustum, InstancedBufferAttribute, InstancedMesh,
  Matrix4, Object3D, type Scene, Sphere,
} from 'three'
import { bodyGeometry, fleetLights, fleetPaint, lamps, cabPaint, fleetModel } from './fleet'
import type { Crossings } from '../map/crossings'
import type { RoadHit, RoadIndex } from '../map/roadIndex'
import type { DriveSide } from '../core/cities'
import type { Grade } from '../map/grade'
import { elevated, separated } from '../map/eastRiver'
import { setIncline } from './attitude'
import { roadSurfaceY } from '../map/roadSurface'

const COUNT = fleetModel.length
const JOIN = 0.6 // metres, including MVT quantisation on a shared road node
const palette = ['#ecf2ff', '#325884', '#232732', '#adb7c2', '#c33821', '#f6ebd8', '#49656e', '#e1a341']
type PointOfView = {x:number; y:number; z:number}
type Direction = 1 | -1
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
  express?: {pitch:number;model:number}
  x: number
  y: number
  z: number
  yaw: number
  presence: number
  retry: number
  braking: boolean
  spin: number
  steer: number
  covered: boolean
  maskX:number
  maskZ:number
  maskLayer?:number
  maskDeck?:number
  maskRevision:number
}

function yawOf(hit: RoadHit, direction: Direction) {
  return Math.atan2(-hit.tx * direction, -hit.tz * direction)
}

/** Global instancing for the entire resident window. Routing retains the source
 * line's identity so a newly loaded tile cannot inherit the previous route. */
export class Traffic {
  private readonly evening={value:1}
  private readonly motion=new InstancedBufferAttribute(new Float32Array(COUNT*3),3).setUsage(DynamicDrawUsage)
  private readonly bodies = new InstancedMesh(bodyGeometry(),fleetPaint(this.evening),COUNT)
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
    this.bodies.setColorAt(0,this.running)
    this.bodies.name = 'Traffic bodies'
    this.fronts.name = 'Traffic headlights'
    this.rears.name = 'Traffic taillights'
    for (const mesh of this.batches) {
      mesh.geometry.setAttribute('aDrive',this.motion)
      mesh.count = 0
      mesh.frustumCulled = false
      mesh.layers.enable(1)
      mesh.receiveShadow = true
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      scene.add(mesh)
    }
    for (let i = 0; i < COUNT; i++) {
      this.drivers.push({ speed: 0, cruise: 6.5 + this.random() * 6, paint: new Color(), spin:0, steer:0,
        x: 0, y: 0, z: 0, yaw: 0, retry: 0, presence: 0, braking: false, covered:false, maskX:Infinity, maskZ:Infinity, maskRevision:-1 })
    }
    this.pace=this.drivers.map(d=>d.cruise)
    this.setDistrict('tokyo')
    this.setNightFactor(1)
  }

  private coast=false
  private highway=false
  private density:number=COUNT
  private readonly pace:number[]

  setDistrict(id:string) {
    this.coast=id==='atlantic'
    this.highway=id==='monument'||this.coast
    this.density=this.highway?5:id==='bixby'?11:id==='iroha'?12:COUNT
    const taxi=cabPaint(id)
    this.drivers.forEach((driver,i)=>{
      driver.cruise=this.pace[i]*(this.coast?1.58:this.highway?1.93:id==='bixby'?1.36:1)
      const style=fleetModel[i]
      driver.paint.set(style===3?taxi:style===4?'#e3ebed':palette[i % palette.length])
    })
  }

  setNightFactor(value: number) {
    const n = this.evening.value = Math.max(0, Math.min(1, value))
    this.fronts.material.color.set('#d7edff').multiplyScalar(.82 + 3.5 * n)
    this.rears.material.color.set('#ff2824').multiplyScalar(1.09 + 3.33 * n)
  }

  setDriveSide(side: DriveSide) {
    if (this.driveSide === side) return
    this.driveSide = side
    this.reset()
  }

  private lane(hit: RoadHit, direction: Direction) {
    const shift = this.driveSide * direction * (hit.line.cable ? hit.width*.365 : Math.max(0, Math.min(3.2, hit.width * .24, hit.width / 2 - .96)))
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
    this.candidates = this.index.query(x, z, this.highway?628:320)
    this.nearbyRoads = this.candidates.length > 0
    if (!this.nearbyRoads) this.candidates = Array.from(this.index.segments())
  }

  private spawn(driver: Driver, slot: number, x: number, z: number) {
    const targetRadius = this.highway?588:slot < 7 ? 115 : 285
    for (let attempt = 0; attempt < 56 && this.candidates.length; attempt++) {
      const s = this.candidates[Math.floor(this.random() * this.candidates.length)]
      // The FV64 driving strip is sampled every 2.5 m. Keep genuine full
      // sections eligible while still excluding short tile-cut slivers.
      if (s.length < (this.coast?2:4) || s.width < 2.1 || (this.highway&&s.line.roadClass!=='primary')) continue
      const direction = s.line.oneWay || (this.random() > .5 ? 1 : -1)
      // Sample only the portion of a long segment near the player, when available.
      const reach = targetRadius / s.length
      const lo = Math.max(0, s.t - reach), hi = Math.min(1, s.t + reach)
      const t = lo + this.random() * (hi - lo)
      const offset = this.lane(s, direction)
      const px = s.ax + s.tx * s.length * t + offset.x, pz = s.az + s.tz * s.length * t + offset.z
      const distance = Math.hypot(px - x, pz - z)
      if (this.lights?.reserved(px,pz) || distance < (this.highway?110:12) || (distance > targetRadius && attempt < 45)) continue
      if (this.drivers.some(other => other !== driver && (other.route || other.presence > 0) &&
          Math.hypot(px - other.x, pz - other.z) < (this.highway?125:9))) continue
      driver.x = px
      driver.z = pz
      driver.speed = driver.cruise
      driver.maskX=Infinity
      driver.braking=false
      driver.steer=0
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
      if (h.key === from.key || h.width < 2.1 || (this.highway && h.line.roadClass!=='primary')) continue
      const atA = h.t * h.length < JOIN, atB = (1 - h.t) * h.length < JOIN
      if(separated(from.crossing,h.crossing,x,z))continue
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
      if (!leader || leader === route || leader.direction !== route.direction) continue
      if(this.coast&&current.source!=='mock'){
        const dx=other.x-driver.x,dz=other.z-driver.z
        const along=(dx*current.tx+dz*current.tz)*route.direction
        if(along>0&&along<24&&Math.abs(dx*current.tz-dz*current.tx)<2.5){
          distance=Math.min(distance,Math.max(0,along-6.2),Math.max(0,along-7)*dt+other.speed*dt)
        }
      }
      if(leader.hit.key!==current.key)continue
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
    const nextYaw=route.enterYaw + Math.atan2(Math.sin(yaw), Math.cos(yaw)) * u
    if(dt>0) {
      const dTheta=nextYaw-driver.yaw
      const distance=driver.speed*dt
      const steer=-Math.atan2(2.65*Math.atan2(Math.sin(dTheta),Math.cos(dTheta)),Math.max(.08,distance))
      driver.steer+=(Math.max(-.38,Math.min(.38,steer))-driver.steer)*(1-Math.exp(-dt*10))
      driver.spin=(driver.spin-distance/.335)%(Math.PI*2)
    }
    driver.yaw=nextYaw
  }

  /** Road layers use centimetre offsets for depth ordering, not real deck
   * clearance. Cull a crossing vehicle from the driving lens while it is
   * under or above the player's carriageway. Its route and map dot keep
   * moving. Cache the footprint instead of querying on every render pass. */
  private occluded(driver:Driver,layer?:number) {
    const line=driver.route?.hit.line
    if (!line) return driver.covered
    if (layer===undefined || line.layer===layer) return false
    if (line.brunnel==='tunnel') return true
    if (layer===driver.maskLayer && line.layer===driver.maskDeck && driver.maskRevision===this.index.revision &&
        Math.abs(driver.maskX-driver.x)+Math.abs(driver.maskZ-driver.z)<1) return driver.covered
    driver.maskX=driver.x
    driver.maskZ=driver.z
    driver.maskLayer=layer
    driver.maskDeck=line.layer
    driver.maskRevision=this.index.revision
    const roads=this.index.query(driver.x,driver.z,22)
    for (const h of roads) {
      if (h.line.layer!==layer || h.distance>h.width*.5+3.3) continue
      // Adjoining ramps change level at a shared endpoint. Do not blank
      // traffic on a collinear continuation as it reaches the joint.
      const route=driver.route!.hit
      if (Math.abs(h.tx*route.tx+h.tz*route.tz)>.953 &&
        (h.t<.001||h.t>.999) && (route.t<.001||route.t>.999)) continue
      return true
    }
    return false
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
      if(i>=this.density){driver.route=undefined;driver.presence=0;continue}
      if (!driver.route && driver.presence <= 0) {
        driver.retry -= dt
        if (driver.retry <= 0) this.spawn(driver, i, playerX, playerZ)
      }
      if (driver.route) {
        // Release cars beyond the visible fog band as the player traverses a
        // large z15 cell, even when that particular tile has not yet unloaded.
        if (Math.hypot(driver.x - playerX, driver.z - playerZ) > (this.highway?735:400) && this.nearbyRoads) {
          driver.route = undefined
        } else {
          this.drive(driver, dt, playerX, playerZ, layer)
        }
      }
      driver.covered=this.occluded(driver,layer)
      driver.presence = Math.max(0, Math.min(1, driver.presence + (driver.route ? 1 : -1) * dt * 3))
    }
  }

  /** Reuse the ordinary twenty high-detail cars. Their IDs, body styles
   * and paint remain tied to the timed slots, not the distance ordering. */
  express(flow:import('../game/expressTraffic').ExpressTraffic,x:number,z:number,eye?:PointOfView){
    this.playerX=x;this.playerZ=z;this.eye=eye
    const o=flow.origin
    for(let i=0;i<this.drivers.length;i++){
      const d=this.drivers[i],slot=flow.nearby[i]
      if(!slot){d.presence=0;continue}
      d.presence=1;d.covered=false
      d.x=o.x+slot.x*o.scale
      d.z=o.z+slot.z*o.scale
      d.y=slot.y+.012
      d.yaw=slot.yaw;d.steer=slot.steer;d.spin=slot.spin;d.braking=slot.braking
      const model=fleetModel[slot.id%COUNT]
      d.paint.set(model===3?cabPaint('tokyo'):model===4?'#dee7ee':palette[(slot.id*29+2)%palette.length])
      d.express??={pitch:0,model:0}
      d.express.pitch=slot.pitch
      d.express.model=model
    }
  }

  /** Simulation and the atlas always see all drivers. Compact the three GPU
   * batches independently for the road mirror and the actual driving lens. */
  grade?:Grade
  prepareView(camera?: Camera) {
    const { eye, playerX, playerZ } = this
    if (camera) {
      this.view.setFromProjectionMatrix(this.projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
      // On the main view, include the 15 m beam footprint at full wagon scale.
      // The camera below the road sees the lenses alone.
      this.bound.radius = camera.position.y < (this.grade?.elevation(playerX,playerZ)??0) ? 3.4 : 17
    }
    let row = 0
    for (const [i, driver] of this.drivers.entries()) {
      if (!driver.presence || driver.covered) continue
      const level=driver.express?driver.y:driver.y+(this.grade?.elevation(driver.x,driver.z)??0)+elevated(driver.route?.hit.crossing,driver.x,driver.z)
      if (camera) {
        this.bound.center.set(driver.x,level+.8,driver.z)
        if (!this.view.intersectsSphere(this.bound)) continue
      }
      // A short scale ease hides replacement of a removed road before a new spawn.
      const scale = driver.presence * driver.presence * (3 - 2 * driver.presence)
      if (eye && eye.y-level < 10) {
        const dx = driver.x - eye.x, dz = driver.z - eye.z
        // Fast overtakes can send a chase camera through another vehicle.
        // Exclude a car wholly behind the focal point while it covers the lens.
        const ex = playerX-eye.x, ez = playerZ-eye.z
        const t = Math.max(0, Math.min(.78, (dx*ex+dz*ez)/Math.max(.1,ex*ex+ez*ez)))
        if ((dx-t*ex)**2+(dz-t*ez)**2 < 2.75**2) continue
      }
      this.pose.position.set(driver.x, level, driver.z)
      if(driver.express)this.pose.rotation.set(driver.express.pitch,driver.yaw,0,'YXZ')
      else setIncline(this.pose.rotation,this.grade,driver.x,driver.z,driver.yaw,driver.route?.hit.crossing)
      const model=driver.express?.model??fleetModel[i]
      this.motion.setXYZ(row,model,driver.spin,driver.steer)
      this.pose.scale.set(scale,scale,scale*(model===2?.904:model===1 || model===4?1.043:1))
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
    this.motion.needsUpdate=true
    if (this.bodies.instanceColor) this.bodies.instanceColor.needsUpdate = true
    if (this.rears.instanceColor) this.rears.instanceColor.needsUpdate = true
  }

  castShadows(field:import('../visuals/travellingShade').TravellingShade){
    for(const [i,car] of this.drivers.entries()){
      if(car.presence<=0||car.covered)continue
      const alpha=car.presence**2*(3-2*car.presence)
      field.vehicle(car.x,car.z,-car.yaw,alpha,car.express?.model??fleetModel[i])
    }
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
    for (const driver of this.drivers) {
      driver.route=undefined
      driver.express=undefined
      driver.retry=driver.presence=0
      driver.covered=false
      driver.maskRevision=-1
    }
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
