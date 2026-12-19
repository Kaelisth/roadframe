import { forkContact } from '../map/fork'
import { LaneDrop,closedApproach,cushion,junctionContact,linkedNetwork,mouth,taper } from './junction'
import { moveAxis, separated } from '../map/eastRiver'
import type { RoadHit, RoadIndex } from '../map/roadIndex'
import { sameNetwork, type Source } from '../map/types'
import { roadSurfaceY } from '../map/roadSurface'

/** Heading clockwise from north; velocities in scene metres per second. */
export interface RoadMotion { x: number; z: number; heading: number; vx: number; vz: number; steering?: number; steerTarget?:number }
export interface RoadStep extends RoadMotion { surfaceY: number; sliding: boolean; braking?:boolean }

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
export function connected(a: RoadHit, b: RoadHit, x: number, z: number, halfCar: number, stepLength: number) {
  if(!linkedNetwork(a,b)||separated(a.crossing,b.crossing,x,z))return false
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
  // At an acute fork the drivable tapes overlap well beyond the
  // junction centre. Permit a handoff throughout their actual overlap.
  const shared=sameLayer&&a.distance<=rA+stepLength+.06&&b.distance<=rB+stepLength+.06
  const reach = shared ? Infinity : (sameLayer ? Math.hypot(rA,rB)+JOIN_EPSILON : Math.min(rA,rB)+.05) + stepLength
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

  if(mouth(a,b,true)>=0||mouth(a,b,false)>=0||
     mouth(b,a,true)>=0||mouth(b,a,false)>=0)return true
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
function outsideBend(edge:ReturnType<typeof strip>,nearby:RoadHit[],x:number,z:number,halfCar:number) {
  // The closest flat strip can change while the car is still supported by
  // a wider corner behind it. Keep *all* valid corners in the same solve.
  for(let i=0;i<nearby.length;i++){
    const a=nearby[i]
    for(const end of [true,false]){
      const ax=end?a.bx:a.ax,az=end?a.bz:a.az
      if(!near(ax,az,x,z,a.width*.5-halfCar+edge.error+JOIN_EPSILON))continue
      for(let j=i+1;j<nearby.length;j++){
        const b=nearby[j]
        for(const start of [true,false]){
          const bx=start?b.ax:b.bx,bz=start?b.az:b.bz
          if(!near(ax,az,bx,bz,JOIN_EPSILON))continue
          if(!linkedNetwork(a,b)||separated(a.crossing,b.crossing,ax,az))continue
          if((end===start?1:-1)*dot(a.tx,a.tz,b.tx,b.tz)<-.45)continue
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
          if(!gap)return edge
        }
      }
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
  private closing?:string
  private spawned = false
  private driven = false
  private bias=0
  private startDistrict=''
  private emptyRevision = -1
  private readonly overlap=new Map<string,RoadHit['line']>()
  private deck = roadSurfaceY('minor', 0)
  private readonly drop=new LaneDrop()
  private turnIntent=NaN

  constructor(private readonly index: RoadIndex, private readonly halfCar: number) {}
  get currentLayer() { return this.road?.line.layer ?? 0 }
  get recovering() { return !!this.recovery }

  reset(departureOffset=0,startDistrict='') {
    this.overlap.clear()
    this.closing=undefined
    this.drop.clear()
    this.turnIntent=NaN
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

  /** A replay or a tile replacement can arrive *in* the rounded part
   * of a junction. A single inset strip is then the wrong occupancy
   * test. Reconstruct local support on the same deck without retaining
   * any previous tile object or inferring an extra route. */
  private supportGap(h:RoadHit,x:number,z:number){
    if(h.fork){
      const contact=forkContact(h.fork,x,z,this.halfCar)
      if(contact)return contact.error
    }
    const edge=strip(h,x,z,this.halfCar)
    if(edge.error<POSITION_EPSILON||h.distance>h.width*.5+this.halfCar+JOIN_EPSILON)return edge.error
    const adjacent=this.index.query(x,z,30).filter(q=>
      h.key!==q.key&&h.line.layer===q.line.layer&&q.distance<=q.width*.5+this.halfCar+JOIN_EPSILON&&
      connected(h,q,x,z,this.halfCar,0))
    if(!adjacent.length)return edge.error
    const roads=[h,...adjacent]
    const supported=outsideBend(edge,roads,x,z,this.halfCar)
    if(supported.error<POSITION_EPSILON)return 0
    const contact=junctionContact(roads,x,z,this.halfCar)
    return contact?Math.min(supported.error,this.halfCar-contact.distance):supported.error
  }

  /** Retry only at a still-drivable position on the original deck. Reloaded
   * streets can have new segment ordinals even when geometry is unchanged. */
  restore(start:{key:string;x:number;z:number;heading:number;layer?:number;source:Source}) {
    const {x,z,layer,source,heading}=start
    if(!this.index.readyAt(x,z))return
    const candidates=this.index.query(x,z,32).filter(h=>sameNetwork(source,h.source) &&
      h.line.layer===layer && this.supportGap(h,x,z)<.025)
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
      if (this.supportGap(current,m.x,m.z) < 0.05) return current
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
        if (h.line.layer !== prior.line.layer || separated(h.crossing,prior.crossing,m.x,m.z) || this.supportGap(h,m.x,m.z) > 0.01) continue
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
    if(!matched||this.requested){
      this.drop.clear()
      this.turnIntent=NaN
      this.overlap.clear()
      this.closing=undefined
    }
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
      let heading = !requested && this.departure
        ? this.spawnHeading(nearest,this.departure.heading) : centerHeading(nearest,m.heading)
      if(requested){
        const end=alignment(nearest,heading)>0
        // R backs out of a blind alley instead of aiming at the same
        // blocked end. Ordinary junctions retain the current bearing.
        if((end?1-nearest.t:nearest.t)*nearest.length<3.4&&
           closedApproach(nearest,end,this.index.query(nearest.x,nearest.z,32)))heading+=Math.PI
      }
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
      if (requested || !this.driven || displaced || this.supportGap(nearest,m.x,m.z) > 0.02) {
        this.recovery = { t: nearest.t, heading, offset }
        return this.recover(m, dt, this.recovery, nearest)
      }
      matched = nearest
    }

    const speed = Math.hypot(m.vx, m.vz)
    const preview=this.drop.preview(matched,speed)
    const vicinity=this.index.query(m.x,m.z,Math.max(32,preview+1)+speed*dt)
    const damped=cushion(m,matched,vicinity,dt,this.closing===matched.key)
    const braking=damped!==m
    this.closing=braking?matched.key:undefined
    if(braking)this.drop.clear()
    m=braking?damped:taper(m,matched,vicinity,this.halfCar,dt,speed,this.drop,preview)
    const x = m.x + m.vx * dt, z = m.z + m.vz * dt
    const travel = Math.hypot(x - m.x, z - m.z)
    const previous = this.index.resolve(matched.key, x, z)!
    const forecourt=previous.fork&&forkContact(previous.fork,x,z,this.halfCar)
    let best = strip(previous, x, z, this.halfCar)
    const intent = speed > 0.1 ? Math.atan2(m.vx, -m.vz) : m.heading
    const headingX=Math.sin(intent),headingZ=-Math.cos(intent)
    const previousAim=dot(headingX,headingZ,previous.tx,previous.tz)
    const forward=previousAim>0
    const exitX=forward?previous.bx:previous.ax,exitZ=forward?previous.bz:previous.az
    const atCut=!(forward?previous.endVertex:previous.startVertex)
    // Only break a tie between equally drivable strips. A driver holding
    // a lane off centre at a shallow Y must not be reassigned to the fork
    // just because its centreline happens to be closer. Carry the same
    // preference across a paired, artificial cut. Turns take priority as
    // soon as the direction diverges or the car leaves the first strip.
    const turning=Math.abs(m.steerTarget??m.steering??0)>.035
    const steady=turning&&speed>2&&Math.abs(turnBy(this.turnIntent,intent))<dt*.14
    this.turnIntent=turning&&speed>2?intent:NaN
    const rank = (h:RoadHit,indirect=false) => {
      const along=dot(headingX,headingZ,h.tx,h.tz),error=1-Math.abs(along)
      const side=h.distance/Math.max(1,h.width*.5)
      const current=sameSegment(previous,h)
      // At a real split the centreline of the slip road can be closer
      // than the driver's own centreline for several metres. Carry a
      // neutral through lane across a shared node, even between separate
      // ways. Only break ties between fully reachable strips. A street
      // cutting across the node can temporarily own the join on a bend.
      if(!turning&&speed>2&&error<.0008&&h.line.layer===previous.line.layer&&
          !h.crossing&&!previous.crossing){
        const ax=along>0?h.ax:h.bx,az=along>0?h.az:h.bz
        const direct=!current&&near(exitX,exitZ,ax,az,JOIN_EPSILON)
        // Two very shallow arms can be indistinguishable at the split.
        // A few steps later the velocity may settle onto the other arm.
        // Require the same upstream node and stay inside the common mouth.
        if(!current&&!direct&&error<.000025&&Math.abs(previousAim)<.99988&&
            near(forward?previous.ax:previous.bx,forward?previous.az:previous.bz,ax,az,JOIN_EPSILON)&&
            near(x,z,ax,az,Math.min(previous.width,h.width)*.65))return -.27+side*.01
        if(current||direct||Math.abs(previousAim)<.998){
          const continuity=h.line===previous.line ? .007 : h.line.name&&h.line.name===previous.line.name ? .003 : 0
          return -.16-(current ? .09 : direct ? .05 : 0)-continuity+error*16+
            Math.abs(side-previous.distance/Math.max(1,previous.width*.5))*.014
        }
      }
      // A short connector may admit a second street through the *back*
      // of this junction. Its surface belongs to the paved union, but
      // sweeping over it mid-turn is not a reason to take that exit.
      const choosing=turning&&!current&&speed>2&&!h.crossing&&!previous.crossing&&
        h.line.layer===previous.line.layer
      // A turn can settle in either lane without crossing its axis.
      // Require <0.41° alignment and room to spare on both sides.
      const settled=choosing&&error<.000025&&h.distance<h.width*.5-this.halfCar-.04
      // On a divided crossing the two exits can be almost parallel.
      // While still inside the connecting street, accept an arm that
      // improves both lane position and bearing. Once past the opening
      // the opposing carriageway is no longer reachable.
      const parallel=settled&&Math.abs(previousAim)>.99&&1-Math.abs(previousAim)>error+.00005&&
        side+.08<previous.distance/Math.max(1,previous.width*.5)
      // A momentary tangent to a second, indirect connector during
      // the steering sweep does not qualify.
      if(choosing&&indirect&&!parallel&&(!steady||error>=.000025))return 1+side+1.65*error
      // A small steering input at a shallow split can put the nose
      // squarely on the new axis while the two lanes still overlap.
      // In that case following the old key would hide the intended exit.
      // Neither mere proximity nor neutral drift gets this preference.
      if(turning&&!current&&error<.00016&&h.line.layer===previous.line.layer&&
        (Math.abs(previousAim)<.9998||parallel)&&(h.distance<.18||settled)){
        return -.26+side*.15+3*error
      }
      if(error<.005){
        const seam=atCut&&!current&&!(along>0?h.startVertex:h.endVertex)&&
          h.tile!==previous.tile&&h.line.layer===previous.line.layer&&
          h.line.roadClass===previous.line.roadClass&&
          near(forward?previous.bx:previous.ax,forward?previous.bz:previous.az,
               along>0?h.ax:h.bx,along>0?h.az:h.bz,JOIN_EPSILON)
        if(current||seam)return side*.12+1.65*error-(current ? .2 : .14)
      }
      // Two consecutive forks can fit in the width of one junction.
      // Prefer the exit in front, not a slip lane joined behind the
      // driver, while the steering is still sweeping through the turn.
      // This only ranks ties; all the legal road space stays available.
      if(choosing){
        // T branches can meet the middle of an unsplit way. Count
        // those as direct exits too. A second connector may meet the
        // far end just a few metres beyond the current intersection.
        const ax=along>0?h.ax:h.bx,az=along>0?h.az:h.bz
        const u=clamp(dot(ax-previous.ax,az-previous.az,previous.tx,previous.tz),0,previous.length)
        const direct=near(previous.ax+previous.tx*u,previous.az+previous.tz*u,ax,az,JOIN_EPSILON)&&
          (forward?u:previous.length-u)>JOIN_EPSILON
        // When tangent to a divided crossing prefer the nearer lane.
        return side+1.65*error+(direct ? -.3 : .65)*clamp(error/.014,0,1)
      }
      return side+1.65*error-(current ? .12 : 0)
    }
    let score = rank(previous)

    // Only inspect junctions the vehicle can reach during this small step.
    // The decoder caps full physical width at 50 m (25 m on either side).
    const neighbours:RoadHit[]=[]
    for(const candidate of vicinity){
      if(sameSegment(candidate,previous)||candidate.distance>candidate.width*.5+this.halfCar+2*travel+JOIN_EPSILON)continue
      const h=this.index.resolve(candidate.key,x,z)
      if(h&&h.distance<=h.width*.5+this.halfCar+travel+JOIN_EPSILON)neighbours.push(h)
    }
    const reachable = [previous]
    const seen = new Set([previous.key])
    // A shallow Y may run side by side for many short map edges past
    // the shared vertex. Remember only the still-overlapping arms of that
    // *proven* fork. Only references to resident lines are retained.
    if(this.overlap.size)for(const h of neighbours){
      if(this.overlap.get(h.key)!==h.line||h.line.layer!==previous.line.layer||
          h.distance>h.width*.5+this.halfCar+travel+.04||separated(h.crossing,previous.crossing,x,z))continue
      reachable.push(h);seen.add(h.key)
    }
    let directCount=reachable.length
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
      // The first pass holds the current strip, confirmed overlap
      // retained from the previous step and its immediate neighbours.
      if(i===0)directCount=reachable.length
    }

    // An off-centre wheel can briefly be past the first flat end and
    // before the second. Count the same round joint as outsideBend before
    // an overlapping, parallel carriageway can steal this single step.
    if(!turning&&!previous.crossing&&speed>2&&Math.abs(previousAim)>.9992&&
        best.error>POSITION_EPSILON&&Math.abs(best.end)>.000001&&best.error<.36){
      for(let i=1;i<reachable.length;i++){
        const h=reachable[i],along=dot(headingX,headingZ,h.tx,h.tz)
        if(h.crossing||h.line.layer!==previous.line.layer||Math.abs(along)<.9992)continue
        const ax=along>0?h.ax:h.bx,az=along>0?h.az:h.bz
        const radius=Math.min(h.width,previous.width)*.5-this.halfCar
        if(radius>0&&near(exitX,exitZ,ax,az,JOIN_EPSILON)&&
           near(x,z,(exitX+ax)*.5,(exitZ+az)*.5,radius)&&(along>0?h.t===0:h.t===1)){
          best={hit:previous,x,z,side:false,error:0,end:0}
          break
        }
      }
    }

    for (let i = 1; i < reachable.length; i++) {
      const h = reachable[i], candidate = strip(h, x, z, this.halfCar)
      // The shared taper of an exit starts inside the running lane.
      // Stay on the original branch while both corridors fully contain
      // the car. Reaching the outside of either still selects the other.
      const fork = h.crossing?.shuto&&previous.crossing?.shuto&&h.crossing.shuto!==previous.crossing.shuto
      // Incoming and outgoing links may share the same landing. A wider
      // oncoming ramp can be closer for a few metres. Break ties only:
      // turning, reversing and leaving the current road stay unrestricted.
      const oncoming=h.line.gridLink&&!turning&&speed>2&&previous.line.oneWay*previousAim>.86&&
        h.line.oneWay*alignment(h,intent)<-.82
      const preference = rank(h,i>=directCount) + (h.line.layer === previous.line.layer ? 0 : 0.75)+
        (fork?.72:0)+(oncoming?2:0)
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
    // Wide, divided ways can overlap by several metres in the map. At
    // a cross street a slight outward drift can select the facing lane
    // instead of the crossing itself. Apply the same glancing-contact
    // check to that case. An intentional turn still has the whole opening.
    const opposing=previous!==best.hit && previous.line.layer===best.hit.line.layer &&
      previous.line.oneWay!==0 && best.hit.line.oneWay!==0 &&
      dot(previous.directionX,previous.directionZ,best.hit.directionX,best.hit.directionZ)<-.985
    let tracking=false
    if (!forecourt && reachable.length > 1 && speed > 3 && !turning && Math.abs(m.steering ?? 0) < .035 &&
        (best.error > POSITION_EPSILON || opposing || Math.abs(alignment(best.hit,intent)) < .65)) {
      for (const h of reachable) {
        if (h.line.layer !== previous.line.layer || Math.abs(alignment(h,intent)) < .985) continue
        if(previous.crossing?.shuto&&h.crossing?.shuto!==previous.crossing.shuto)continue
        // Only cancel a small outward drift from *inside* the intended lane.
        // Never snap laterally into a narrower arm while crossing its mouth.
        const offset = cross(h.tx, h.tz, m.x - h.ax, m.z - h.az)
        if (Math.abs(offset) > h.width * .5 - this.halfCar + .0001 ||
            offset * cross(h.tx, h.tz, m.vx, m.vz) <= 0) continue
        const edge = strip(h,x,z,this.halfCar)
        if (edge.side && Math.abs(edge.end)<POSITION_EPSILON && edge.error <= .0001 + travel*.18) {
          best = edge
          tracking=true
          break
        }
      }
    }
    let normal:{nx:number;nz:number}|undefined
    if(forecourt){
      // Approach guides end at the three portals. Inside the measured
      // plaza the centre lines still identify the street, but neither
      // the short connector nor the empty wedge can act as a wall.
      let hit=previous
      const cost=(h:RoadHit)=>h.distance+1.12*(1-Math.abs(alignment(h,intent)))-
        (h.key===previous.key?.23:0)
      for(const h of vicinity)if(h.fork&&linkedNetwork(previous,h)&&h.line.layer===previous.line.layer){
        const arm=this.index.resolve(h.key,x,z)!
        if(cost(arm)<cost(hit))hit=arm
      }
      const {x:px,z:pz,error}=forecourt
      best={hit,x:px,z:pz,error,side:error>POSITION_EPSILON,end:0}
      if(best.side)normal=forecourt
    }else if(!tracking&&reachable.length>1&&best.error>POSITION_EPSILON){
      const corner=outsideBend(best,reachable,x,z,this.halfCar)
      if(corner!==best&&corner.error>POSITION_EPSILON)
        normal={nx:(x-corner.x)/corner.error,nz:(z-corner.z)/corner.error}
      best=corner
      const contact=best.error>POSITION_EPSILON?junctionContact(reachable,x,z,this.halfCar):undefined
      if(contact&&this.halfCar-contact.distance<best.error-POSITION_EPSILON){
        const correction=this.halfCar-contact.distance
        // At a glancing exit the rounded corner can land a few mm
        // closer than the straight kerb, but its tangent can kick the
        // car back across the lane. Prefer the through slide only after
        // actual contact, and only if it fits within this very step.
        const glide=correction>POSITION_EPSILON&&!turning&&Math.abs(m.steering??0)<.035&&
          Math.abs(previousAim)>.92&&sameSegment(best.hit,previous)&&best.side&&
          Math.abs(best.end)<POSITION_EPSILON&&!normal&&near(best.x,best.z,m.x,m.z,travel)&&
          dot(m.vx,m.vz,contact.nx,contact.nz)>Math.abs(cross(previous.tx,previous.tz,m.vx,m.vz))
        if(!glide){
          best={...best,x:contact.x,z:contact.z,error:correction,end:0,side:correction>POSITION_EPSILON}
          normal=contact
        }
      }
    }
    // At a step in street width, a neighbouring strip can offer a
    // nominally closer point which is nevertheless too far to reach
    // in this substep. Slide along a reachable arm until the exit opens.
    if(best.error>POSITION_EPSILON&&!near(best.x,best.z,m.x,m.z,travel+.00002)){
      let local:ReturnType<typeof strip>|undefined
      for(const h of reachable){
        const candidate=strip(h,x,z,this.halfCar)
        if(!near(candidate.x,candidate.z,m.x,m.z,travel+.00002))continue
        if(!local||candidate.error<local.error)local=candidate
      }
      if(local){
        best=local
        normal=undefined
      }else{
        // In a rounded part of the union neither inset strip need
        // contain the previous pose. Spend only the component of this
        // step directed along the return path. An abrupt change of the
        // nearest edge can never supply extra motion, even at v = 0.
        const dx=best.x-m.x,dz=best.z-m.z
        const fraction=clamp(dot(x-m.x,z-m.z,dx,dz)/(dx*dx+dz*dz),0,1)
        best={...best,x:m.x+dx*fraction,z:m.z+dz*fraction}
      }
    }
    // A transverse street is an opening *here*, never a permanent
    // link between parallel roads whose estimated widths overlap.
    // Carry forward only a shallow fork and the short segments along
    // its arms. The full junction remains available for the current step.
    if(!forecourt&&reachable.length>1){
      const trunk=best.hit
      const live=[trunk]
      const retained=(h:RoadHit)=>h===previous||this.overlap.get(h.key)===h.line
      for(let i=0;i<live.length;i++){
        const from=live[i]
        for(const h of reachable){
          if(h.line.layer!==trunk.line.layer||h.distance>h.width*.5+this.halfCar+.04||
             Math.abs(dot(h.tx,h.tz,trunk.tx,trunk.tz))<.81||live.includes(h))continue
          if(h.line.oneWay&&trunk.line.oneWay&&
            dot(h.directionX,h.directionZ,trunk.directionX,trunk.directionZ)<0)continue
          if(retained(from)&&retained(h)||connected(from,h,x,z,this.halfCar,travel))live.push(h)
        }
      }
      this.overlap.clear()
      if(live.length>1)for(const h of live)this.overlap.set(h.key,h.line)
    }else this.overlap.clear()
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
      // At a rounded corner use the exposed kerb tangent. Projecting
      // onto a crossing street would erase the through velocity.
      const tx=normal?-normal.nz:best.hit.tx,tz=normal?normal.nx:best.hit.tz
      const tangentSpeed = dot(vx, vz, tx, tz)
      const impact = dot(vx, vz, -tz, tx)
      let along = tangentSpeed, lateral = impact
      if (best.side) {
        lateral = 0
        // Steer gradually back along the wall so forward throttle continues to
        // slide rather than repeatedly driving straight into the same edge.
        const tangentHeading = Math.atan2(tx, -tz) + (tx*Math.sin(heading)-tz*Math.cos(heading) < 0 ? Math.PI : 0)
        heading += turnBy(heading, tangentHeading) * (1 - Math.exp(-3.4 * dt))
      }
      if (Math.abs(best.end) > POSITION_EPSILON && best.end * tangentSpeed > 0) along = 0
      // A shallow scrape against a motorway barrier can otherwise apply
      // full drag for seconds after the wheels have already straightened.
      // Preserve full friction under steering, at a cap or above ~6°.
      const contact = best.side && Math.abs(best.end) <= POSITION_EPSILON &&
        !turning && best.hit.line.roadClass === 'motorway'
        ? Math.min(1, Math.abs(impact) * 10 / Math.max(1, speed)) : 1
      const friction = Math.exp(-.17 * contact * dt)
      vx = (tx * along - tz * lateral) * friction
      vz = (tz * along + tx * lateral) * friction
    }
    if (Math.hypot(best.x - m.x, best.z - m.z) > 1e-5) {
      this.driven = true
      this.departure = undefined
    }
    return { x: best.x, z: best.z, heading, vx, vz, surfaceY: this.deck, sliding: this.sliding, braking }
  }
}
