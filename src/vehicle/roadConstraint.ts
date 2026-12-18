import { moveAxis, separated } from '../map/eastRiver'
import type { RoadHit, RoadIndex } from '../map/roadIndex'
import { sameNetwork, type Source } from '../map/types'
import { roadSurfaceY } from '../map/roadSurface'

/** Heading clockwise from north; velocities in scene metres per second. */
export interface RoadMotion { x: number; z: number; heading: number; vx: number; vz: number; steering?: number }
export interface RoadStep extends RoadMotion { surfaceY: number; sliding: boolean }

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const turnBy = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from))
const sameSegment = (a: RoadHit, b: RoadHit) => a.key === b.key && a.line === b.line
const dot = (ax: number, az: number, bx: number, bz: number) => ax * bx + az * bz
const cross = (ax: number, az: number, bx: number, bz: number) => ax * bz - az * bx
const JOIN_EPSILON = 0.6
const POSITION_EPSILON = 1e-6

function alignment(road: RoadHit, heading: number): number {
  return dot(Math.sin(heading), -Math.cos(heading), road.tx, road.tz)
}

function centerHeading(road: RoadHit, heading: number): number {
  if (road.line.oneWay) return Math.atan2(road.directionX, -road.directionZ)
  const sign = alignment(road, heading) < 0 ? -1 : 1
  return Math.atan2(sign * road.tx, -sign * road.tz)
}

/** Nearest point in a flat-ended, finite-width strip.
 * A dead end must not gain a semicircular cap extending into the surrounding block. */
function strip(hit: RoadHit, x: number, z: number, halfCar: number) {
  const normalX = -hit.tz, normalZ = hit.tx
  const offsetX = x - hit.ax, offsetZ = z - hit.az
  const along = dot(offsetX, offsetZ, hit.tx, hit.tz)
  const axial = clamp(along, 0, hit.length)
  const across = dot(offsetX, offsetZ, normalX, normalZ)
  const radius = Math.max(0, hit.width / 2 - halfCar)
  const lateral = clamp(across, -radius, radius)
  const px = hit.ax + axial * hit.tx + lateral * normalX
  const pz = hit.az + axial * hit.tz + lateral * normalZ
  return {
    hit, x: px, z: pz,
    error: Math.hypot(px - x, pz - z),
    side: Math.abs(across - lateral) > POSITION_EPSILON,
    end: along - axial,
  }
}

function near(px: number, pz: number, x: number, z: number, reach: number) {
  return (x - px) ** 2 + (z - pz) ** 2 <= reach * reach
}

/** Restrict switches to an actual local junction. Overlapping widths alone do
 * not connect parallel carriageways. Across layers require an original way end
 * meeting an original vertex; display-tile clip cuts cannot invent an on-ramp. */
function connected(a: RoadHit, b: RoadHit, x: number, z: number, halfCar: number, stepLength: number) {
  if(separated(a.crossing,b.crossing,x,z))return false
  const sameLayer = a.line.layer === b.line.layer
  // Include the *corners* of the intersecting corridors as well as their
  // centre. A car hugging a kerb may be farther than either half-width away.
  const rA = Math.max(0,a.width*.5-halfCar), rB = Math.max(0,b.width*.5-halfCar)
  // At shallow motorway forks the taper remains a single piece of
  // asphalt for several car lengths. A driver can change lanes anywhere
  // in that overlap, but cannot transfer to the oncoming carriageway.
  if(sameLayer&&a.crossing?.shuto&&b.crossing?.shuto&&a.crossing.shuto!==b.crossing.shuto&&
      a.directionX*b.directionX+a.directionZ*b.directionZ>.86&&
      a.distance<=rA+stepLength&&b.distance<=rB+stepLength)return true
  const reach = (sameLayer ? Math.hypot(rA,rB)+JOIN_EPSILON : Math.min(rA,rB)+.05) + stepLength
  function endpoint(px: number, pz: number, node: boolean, vertex: boolean, other: RoadHit) {
    if (!near(px, pz, x, z, reach)) return false
    if (!sameLayer) {
      if (!vertex) return false
      return (other.startVertex && (node || other.startNode) && near(px, pz, other.ax, other.az, JOIN_EPSILON)) ||
        (other.endVertex && (node || other.endNode) && near(px, pz, other.bx, other.bz, JOIN_EPSILON))
    }
    // T intersections, clipped neighbours and consecutive segments on a bend.
    const t = clamp(dot(px - other.ax, pz - other.az, other.tx, other.tz), 0, other.length)
    return near(px, pz, other.ax + other.tx * t, other.az + other.tz * t, JOIN_EPSILON)
  }
  if (endpoint(a.ax, a.az, a.startNode, a.startVertex, b) || endpoint(a.bx, a.bz, a.endNode, a.endVertex, b) ||
      endpoint(b.ax, b.az, b.startNode, b.startVertex, a) || endpoint(b.bx, b.bz, b.endNode, b.endVertex, a)) return true
  if (!sameLayer) return false

  // Ways at a normal crossing can span the junction without a vertex there.
  const dx = a.bx - a.ax, dz = a.bz - a.az, ex = b.bx - b.ax, ez = b.bz - b.az
  const det = cross(dx, dz, ex, ez)
  if (Math.abs(det) < 1e-8) return false
  const ox = b.ax - a.ax, oz = b.az - a.az
  const t = cross(ox, oz, ex, ez) / det, u = cross(ox, oz, dx, dz) / det
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 && near(a.ax + t * dx, a.az + t * dz, x, z, reach)
}

/** Two flat segment caps leave a wedge on the outside of a bend, even
 * when both strips have perfectly coincident endpoints. Complete just
 * this joint with a disc bounded by the narrower centre corridor. Never
 * round a free end, a mere overlap or the underside of a crossing bridge. */
function outsideBend(edge:ReturnType<typeof strip>,nearby:RoadHit[],x:number,z:number,halfCar:number){
  const a=edge.hit,end=edge.end>0,ax=end?a.bx:a.ax,az=end?a.bz:a.az
  const sign=end?1:-1
  for(const b of nearby){
    if(sameSegment(a,b))continue
    for(const start of [true,false]){
      const bx=start?b.ax:b.bx,bz=start?b.az:b.bz
      if(!near(ax,az,bx,bz,JOIN_EPSILON))continue
      if(sign*(start?1:-1)*dot(a.tx,a.tz,b.tx,b.tz)<-.45)continue
      if(a.line.layer!==b.line.layer && (!(end?a.endVertex:a.startVertex) || !(start?b.startVertex:b.endVertex) ||
        !((end?a.endNode:a.startNode)||(start?b.startNode:b.endNode))))continue
      const radius=Math.min(a.width,b.width)*.5-halfCar
      if(radius<=0)continue
      const cx=(ax+bx)*.5,cz=(az+bz)*.5
      const distance=Math.hypot(x-cx,z-cz)
      const gap=Math.max(0,distance-radius)
      if(gap>=edge.error)continue
      const t=radius/Math.max(distance,radius)
      edge={hit:a,x:cx+(x-cx)*t,z:cz+(z-cz)*t,error:gap,side:gap>POSITION_EPSILON,end:0}
      if(!gap)break
    }
  }
  return edge
}

interface Recovery { t: number; heading: number; offset:number }

export class RoadConstraint {
  road: RoadHit | null = null
  sliding = false
  private recovery?: Recovery
  private departure?: Pick<RoadMotion, 'x'|'z'|'heading'>
  private interrupted?: RoadHit
  private requested = false
  private spawned = false
  private driven = false
  private bias=0
  private startDistrict=''
  private emptyRevision = -1
  private deck = roadSurfaceY('minor', 0)

  constructor(private readonly index: RoadIndex, private readonly halfCar: number) {}
  get currentLayer() { return this.road?.line.layer ?? 0 }
  get recovering() { return !!this.recovery }

  reset(departureOffset=0,startDistrict='') {
    this.bias=departureOffset
    this.startDistrict=startDistrict
    this.road = null
    this.sliding = this.requested = this.spawned = this.driven = false
    this.departure = undefined
    this.recovery = undefined
    this.interrupted = undefined
    this.emptyRevision = -1
    this.deck = roadSurfaceY('minor', 0)
  }

  /** Retry only at a still-drivable position on the original deck. Reloaded
   * streets can have new segment ordinals even when geometry is unchanged. */
  restore(start:{key:string;x:number;z:number;heading:number;layer?:number;source:Source}) {
    const {x,z,layer,source,heading}=start
    if(!this.index.readyAt(x,z))return
    const candidates=this.index.query(x,z,18).filter(h=>sameNetwork(source,h.source) &&
      h.line.layer===layer && strip(h,x,z,this.halfCar).error<.025)
    const cost=(h:RoadHit)=>(h.key===start.key?0:4)+1-Math.abs(alignment(h,heading))+h.distance*.12
    const hit=candidates.sort((a,b)=>cost(a)-cost(b))[0]
    if(!hit)return
    this.reset()
    this.road=hit
    this.spawned=this.driven=true
    this.deck=roadSurfaceY(hit.line.roadClass,hit.line.layer)
    return this.deck
  }
  recenter() { this.requested = true; this.emptyRevision = -1 }

  shift(dx: number, dz: number) {
    if(this.road?.crossing){
      const axis=this.road.crossing
      this.road.crossing=moveAxis(axis,dx,dz)
    }
    if (this.departure) { this.departure.x += dx; this.departure.z += dz }
  }

  private spawnHeading(hit: RoadHit, initial: number) {
    const heading = centerHeading(hit,initial)
    if (hit.line.oneWay || hit.line.roadClass !== 'service') return heading
    // A two-way access spur is a perfectly valid street. Point the driver
    // towards its public junction rather than the wall of the loading bay.
    const exits = (x: number, z: number) => this.index.query(x,z,JOIN_EPSILON).some(h =>
      !sameSegment(h,hit) && h.line.layer === hit.line.layer)
    const a = exits(hit.ax,hit.az), b = exits(hit.bx,hit.bz)
    if (a===b) return heading
    return b ? Math.atan2(hit.tx,-hit.tz) : Math.atan2(-hit.tx,hit.tz)
  }

  private hold(m: RoadMotion): RoadStep {
    this.sliding = false
    return { ...m, vx: 0, vz: 0, surfaceY: this.deck, sliding: false }
  }

  private acquire(m: RoadMotion, current: RoadHit | undefined): RoadHit | undefined {
    if (!this.index.readyAt(m.x, m.z) || this.emptyRevision === this.index.revision) return
    if (current && this.requested) {
      // R at an overpass stays on the carriageway already under the vehicle.
      if (strip(current, m.x, m.z, this.halfCar).error < 0.05) return current
    }
    // A bootstrap grid can be up to half a block away from the requested
    // location. Do not carry this offset into the first live street selection.
    const origin = !this.requested && this.departure ? this.departure : m
    let hit = this.index.nearest(origin.x, origin.z)
    if(this.startDistrict==='shuto'&&!this.requested&&!this.driven&&hit?.source!=='mock'){
      // Surface streets and the expressway occupy the same map pixels.
      // Prefer the signed route at this authored portal only.
      const dx=Math.sin(origin.heading),dz=-Math.cos(origin.heading)
      const upper=this.index.query(origin.x,origin.z,6).filter(r=>r.crossing?.shuto==='main'&&
        r.distance<=5&&r.directionX*dx+r.directionZ*dz>.8)
      hit=upper.sort((a,b)=>a.distance-b.distance)[0]??hit
    }
    if(hit?.crossing?.bay&&!this.requested&&!this.driven){
      // The two tunnel drives have identical projected positions. Select
      // the signed deck before applying the one-way spawn heading.
      const dx=Math.sin(origin.heading),dz=-Math.cos(origin.heading)
      if(hit.directionX*dx+hit.directionZ*dz<0){
        const other=this.index.query(origin.x,origin.z,hit.distance+.6)
          .find(h=>h.source===hit!.source&&h.crossing?.bay&&h.directionX*dx+h.directionZ*dz>0)
        if(other)hit=other
      }
    }
    // The Financial District pin falls between a four-metre loading alley
    // and Bush St. Prefer an equally close through street for this departure
    // only. Ordinary searches, emergency respawns and manual R stay exact.
    if (this.startDistrict==='san-francisco' && !this.requested && !this.driven && hit?.source!=='mock' &&
        hit?.line.roadClass==='service' && hit.distance<30) {
      const reach=hit.distance+6
      const through=this.index.query(origin.x,origin.z,reach).filter(h=>
        h.distance<=reach && h.source===hit!.source && h.width>=7 && h.line.layer===0 &&
        !h.line.brunnel && h.line.roadClass!=='service')
      hit=through.sort((a,b)=>a.distance-b.distance)[0]??hit
    }
    if(this.startDistrict==='new-york' && !this.requested && !this.driven && hit && hit.source!=='mock') {
      // On Seventh, stage on the near side of the stop bar. The pin itself
      // is inside the path of cross traffic from West 45th Street.
      const approach=this.index.nearest(origin.x+6.75,origin.z-13.62)
      if (approach && approach.source===hit.source && !approach.line.layer &&
          approach.distance<2 && approach.width>=7 && approach.directionZ>.71) hit=approach
    }
    if(this.startDistrict==='tokyo' && !this.requested && !this.driven && hit && hit.source!=='mock') {
      // The geographic pin is on the diagonal walk. Use a clear part of
      // the same carriageway between that crossing and the western zebra.
      const safe=this.index.nearest(origin.x-10.5,origin.z-2.05)
      if(safe && safe.source===hit.source && safe.line.layer===0 && safe.distance<2 &&
          Math.abs(safe.tx*hit.tx+safe.tz*hit.tz)>.91 && safe.width>=6) hit=safe
    }
    if (!hit) {
      this.emptyRevision = this.index.revision
      return
    }
    const prior = this.road ?? this.interrupted
    // A reload can reorder ways or reuse a former ordinal. Rebind by physical
    // containment and previous deck where possible. A parked mock spawn being
    // replaced for the first time must instead align to the real street.
    if (prior && (this.driven || prior.source === hit.source || this.requested)) {
      let onDeck: RoadHit | undefined
      for (const h of this.index.query(m.x, m.z, 32)) {
        if (h.line.layer !== prior.line.layer || separated(h.crossing,prior.crossing,m.x,m.z) || strip(h, m.x, m.z, this.halfCar).error > 0.01) continue
        if (!onDeck || h.distance < onDeck.distance) onDeck = h
      }
      if (onDeck) return onDeck
    }
    return hit
  }

  private recover(m: RoadMotion, dt: number, target: Recovery, hit: RoadHit): RoadStep {
    this.road = hit
    this.sliding = false
    this.deck = roadSurfaceY(hit.line.roadClass, hit.line.layer)
    const tx = hit.ax + (hit.bx - hit.ax) * target.t - Math.cos(target.heading)*target.offset
    const tz = hit.az + (hit.bz - hit.az) * target.t - Math.sin(target.heading)*target.offset
    const dx = tx - m.x, dz = tz - m.z
    const yaw = turnBy(m.heading, target.heading)
    const distance = Math.hypot(dx, dz)
    const weight = 1 - Math.exp(-9 * dt)
    const travelled = distance > 0 ? Math.min(weight, 100 * dt / distance) : weight
    if (dt === 0 || (distance < 0.025 && Math.abs(yaw) < 0.005)) {
      this.recovery = undefined
      return { ...this.hold(m), x: tx, z: tz, heading: target.heading }
    }
    return { ...this.hold(m), x: m.x + dx * travelled, z: m.z + dz * travelled, heading: m.heading + yaw * weight }
  }

  step(m: RoadMotion, dt: number): RoadStep {
    dt = clamp(dt, 0, 0.05)
    let matched = this.road ? this.index.resolve(this.road.key, m.x, m.z) : undefined
    if (matched && matched.line !== this.road?.line) matched = undefined
    if (this.recovery && matched && !this.requested) return this.recover(m, dt, this.recovery, matched)
    this.recovery = undefined
    const displaced = !!matched && strip(matched, m.x, m.z, this.halfCar).error > 25
    if (!matched || this.requested || displaced) {
      const nearest = this.acquire(m, matched)
      if (!nearest) {
        if (this.road) this.interrupted = this.road
        this.road = null
        return this.hold(m)
      }
      this.interrupted = undefined
      const requested = this.requested
      this.requested = false
      this.road = nearest
      this.deck = roadSurfaceY(nearest.line.roadClass, nearest.line.layer)
      if (!this.spawned) this.departure = {x:m.x,z:m.z,heading:m.heading}
      const heading = !requested && this.departure
        ? this.spawnHeading(nearest,this.departure.heading) : centerHeading(nearest,m.heading)
      // A signed departure bias puts us in a lane, clear of a divider
      // or a two-lane one-way bridge's dashed centre. R targets the axis.
      const useLane=!nearest.line.oneWay||!!nearest.crossing?.deck||!!nearest.crossing?.shuto||
        this.startDistrict==='meiji'&&nearest.line.roadClass==='primary'&&nearest.width>=6
      const offset=!requested&&!this.driven&&nearest.source!=='mock'&&useLane ?
        Math.sign(this.bias)*Math.min(Math.abs(this.bias),Math.max(0,nearest.width*.5-this.halfCar)) : 0
      if (!this.spawned) {
        this.spawned = true
        return { ...this.hold(m), x: nearest.x-Math.cos(heading)*offset, z: nearest.z-Math.sin(heading)*offset, heading }
      }
      if (requested || !this.driven || displaced || strip(nearest, m.x, m.z, this.halfCar).error > 0.02) {
        this.recovery = { t: nearest.t, heading, offset }
        return this.recover(m, dt, this.recovery, nearest)
      }
      matched = nearest
    }

    const x = m.x + m.vx * dt, z = m.z + m.vz * dt
    const travel = Math.hypot(x - m.x, z - m.z)
    const previous = this.index.resolve(matched.key, x, z)!
    let best = strip(previous, x, z, this.halfCar)
    const speed = Math.hypot(m.vx, m.vz)
    const intent = speed > 0.1 ? Math.atan2(m.vx, -m.vz) : m.heading
    const rank = (h: RoadHit) => h.distance / Math.max(1,h.width*.5) + 1.65 * (1 - Math.abs(alignment(h, intent))) - (sameSegment(previous, h) ? 0.12 : 0)
    let score = rank(previous)

    // Only inspect junctions the vehicle can reach during this small step.
    // The decoder caps full physical width at 50 m (25 m on either side).
    const neighbours = this.index.query(x, z, 32 + travel)
      .filter(h => !sameSegment(h, previous) && h.distance <= h.width / 2 + travel + JOIN_EPSILON)
    const reachable = [previous]
    const seen = new Set([previous.key])
    for (let i = 0; i < reachable.length; i++) {
      const from = reachable[i]
      for (const h of neighbours) {
        if (seen.has(h.key) || !connected(from, h, x, z, this.halfCar, travel)) continue
        // One layer handoff per substep, verified directly from the current
        // layer. Prevent multilayer chains through interchanges.
        if (from.line.layer !== previous.line.layer && h.line.layer !== from.line.layer) continue
        reachable.push(h)
        seen.add(h.key)
      }
    }

    for (let i = 1; i < reachable.length; i++) {
      const h = reachable[i], candidate = strip(h, x, z, this.halfCar)
      // The shared taper of an exit starts inside the running lane.
      // Stay on the original branch while both corridors fully contain
      // the car. Reaching the outside of either still selects the other.
      const fork = h.crossing?.shuto&&previous.crossing?.shuto&&h.crossing.shuto!==previous.crossing.shuto
      const preference = rank(h) + (h.line.layer === previous.line.layer ? 0 : 0.75)+(fork?.72:0)
      if (candidate.error < best.error - POSITION_EPSILON ||
          (Math.abs(candidate.error - best.error) <= POSITION_EPSILON && preference < score)) {
        best = candidate
        score = preference
      }
    }
    // Nearly parallel to the kerb at a junction, a few centimetres of drift
    // can put the car inside only the transverse strip. At its far edge the
    // ensuing projection would erase all forward momentum. Keep gliding on
    // the intended arm while the steering is neutral. Actual turns, merges
    // and changes in layer still use the full union of reachable corridors.
    if (reachable.length > 1 && speed > 3 && Math.abs(m.steering ?? 0) < .1 &&
        Math.abs(alignment(best.hit,intent)) < .65) {
      for (const h of reachable) {
        if (h.line.layer !== previous.line.layer || Math.abs(alignment(h,intent)) < .966) continue
        const edge = strip(h,x,z,this.halfCar)
        if (edge.side && Math.abs(edge.end)<POSITION_EPSILON && edge.error <= .02 + travel*.3) {
          best = edge
          break
        }
      }
    }
    if(reachable.length>1 && best.error>POSITION_EPSILON && Math.abs(best.end)>POSITION_EPSILON)
      best=outsideBend(best,reachable,x,z,this.halfCar)
    this.sliding = best.error > POSITION_EPSILON
    this.road = this.sliding ? this.index.resolve(best.hit.key, best.x, best.z)! : best.hit
    let surface = roadSurfaceY(best.hit.line.roadClass, best.hit.line.layer)
    for (const h of reachable) {
      if (h.line.layer === best.hit.line.layer && strip(h, best.x, best.z, 0).error < 0.001)
        surface = Math.max(surface, roadSurfaceY(h.line.roadClass, h.line.layer))
    }
    this.deck = surface
    let vx = m.vx, vz = m.vz, heading = m.heading
    if (this.sliding) {
      const { tx, tz } = best.hit
      const tangentSpeed = dot(vx, vz, tx, tz)
      let along = tangentSpeed, lateral = dot(vx, vz, -tz, tx)
      if (best.side) {
        lateral = 0
        // Steer gradually back along the wall so forward throttle continues to
        // slide rather than repeatedly driving straight into the same edge.
        const tangentHeading = Math.atan2(tx, -tz) + (alignment(best.hit, heading) < 0 ? Math.PI : 0)
        heading += turnBy(heading, tangentHeading) * (1 - Math.exp(-3.4 * dt))
      }
      if (Math.abs(best.end) > POSITION_EPSILON && best.end * tangentSpeed > 0) along = 0
      const friction = Math.exp(-.17 * dt)
      vx = (tx * along - tz * lateral) * friction
      vz = (tz * along + tx * lateral) * friction
    }
    if (Math.hypot(best.x - m.x, best.z - m.z) > 1e-5) {
      this.driven = true
      this.departure = undefined
    }
    return { x: best.x, z: best.z, heading, vx, vz, surfaceY: this.deck, sliding: this.sliding }
  }
}
