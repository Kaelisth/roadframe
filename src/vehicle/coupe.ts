import {
  BoxGeometry, BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Group,
  InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, MeshStandardMaterial, Object3D,
  Quaternion, SpotLight, Vector3,
} from 'three'

type Point = [number, number, number]
const WHITE = '#ffffff'
const tailStrip = { width: 1.51, y: .708, z: 2.15 } as const
export const WHEEL_RADIUS = 0.38
const AXLES = [-1.34, 1.33] as const

/** Bake small static details into the buffers for their finish. */
class Panels {
  private positions: number[] = []
  private colors: number[] = []
  private tint = new Color()

  triangle(a: Point, b: Point, c: Point, color: string) {
    this.positions.push(...a, ...b, ...c)
    this.tint.set(color)
    for (let i = 0; i < 3; i++) this.colors.push(this.tint.r, this.tint.g, this.tint.b)
  }

  quad(a: Point, b: Point, c: Point, d: Point, color: string) {
    this.triangle(a, b, c, color)
    this.triangle(a, c, d, color)
  }

  private append(geometry: BufferGeometry, color: string) {
    const points = geometry.getAttribute('position')
    const index = geometry.getIndex()
    const count = index ? index.count : points.count
    this.tint.set(color)
    for (let i = 0; i < count; i++) {
      const n = index ? index.getX(i) : i
      this.positions.push(points.getX(n), points.getY(n), points.getZ(n))
      this.colors.push(this.tint.r, this.tint.g, this.tint.b)
    }
    geometry.dispose()
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
    this.append(new BoxGeometry(w, h, d).translate(x, y, z), color)
  }

  bar(a: Point, b: Point, height: number, depth: number, color: string) {
    const start = new Vector3(...a), end = new Vector3(...b)
    const axis = end.clone().sub(start)
    const geo = new BoxGeometry(axis.length(), height, depth)
    geo.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(1, 0, 0), axis.normalize()))
    const mid = start.lerp(end, 0.5)
    this.append(geo.translate(mid.x, mid.y, mid.z), color)
  }

  finish() {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3))
    geometry.computeVertexNormals()
    geometry.computeBoundingSphere()
    return geometry
  }
}

function bodywork(paint: Panels, trim: Panels) {
  // Sections along the longitudinal axis shape both fender crowns and open wheel arches.
  const sections: [number, number, number][] = [
    [-2.16, .76, .53], [-1.96, .90, .60], [-1.77, .96, .73], [-1.61, .985, .83],
    [-1.34, .997, .88], [-1.07, .98, .87], [-.91, .94, .835], [-.65, .91, .83],
    [.43, .94, .83], [.88, .98, .86], [1.07, 1.0, .90], [1.33, 1.01, .93],
    [1.59, 1.0, .91], [1.76, .98, .87], [1.98, .93, .85], [2.13, .81, .79],
  ]
  const orange = '#fa6228'
  const colors = ['#222932', '#944025', '#d45123', orange, '#ff7a39', '#ff7a39', orange, '#d45123', '#944025']
  const rings = sections.map(([z, w, y]) => {
    const axleDistance = Math.min(...AXLES.map(axle => Math.abs(z - axle)))
    const arch = axleDistance < .422 ? WHEEL_RADIUS + Math.sqrt(.422 ** 2 - axleDistance ** 2) : .205
    return [
      [-.94*w, arch, z], [.94*w, arch, z], [w, arch+.025, z],
      [w, y-.065, z], [.86*w, y, z], [0, y+.025, z],
      [-.86*w, y, z], [-w, y-.065, z], [-w, arch+.025, z],
    ] satisfies Point[]
  })
  for (let i = 1; i < rings.length; i++) {
    const a = rings[i-1], b = rings[i]
    for (let j = 0; j < a.length; j++) {
      const k = (j + 1) % a.length
      paint.quad(a[j], a[k], b[k], b[j], colors[j])
    }
  }
  for (const [cap, front] of [[rings[0], true], [rings[rings.length-1], false]] as const) {
    for (let j = 1; j < cap.length-1; j++) {
      paint.triangle(cap[0], front ? cap[j+1] : cap[j], front ? cap[j] : cap[j+1], orange)
    }
  }

  // Faceted fastback greenhouse. Its lower edge sits inside the shoulder sheet metal.
  const lf: Point = [-.805,.84,-1.0], rf: Point = [.805,.84,-1.0]
  const lt: Point = [-.625,1.25,-.39], rt: Point = [.625,1.25,-.39]
  const lb: Point = [-.595,1.28,.42], rb: Point = [.595,1.28,.42]
  const lr: Point = [-.83,.915,1.34], rr: Point = [.83,.915,1.34]
  trim.quad(rf, lf, lt, rt, '#355164')
  trim.quad(lr, rr, rb, lb, '#263d50')
  trim.quad(lf, lr, lb, lt, '#293e4d')
  trim.quad(rr, rf, rt, rb, '#293e4d')
  paint.quad(lt, lb, rb, rt, '#f47738')
  for (const side of [-1, 1]) {
    const sidePoint = (p: Point): Point => [side * Math.abs(p[0]), p[1], p[2]]
    paint.bar(sidePoint(lf), sidePoint(lt), .038, .051, orange)
    paint.bar(sidePoint(lt), sidePoint(lb), .032, .045, orange)
    paint.bar(sidePoint(lb), sidePoint(lr), .043, .09, orange)
    trim.bar([side*.831,.87,.26], [side*.618,1.273,.14], .027, .058, '#111a25')
    trim.bar([side*.933,.32,-.89], [side*.97,.31,.91], .09, .076, '#27313a')
    trim.box(side*.927, .72, .21, .026, .022, .155, '#343a40')
    trim.bar([side*.82,.875,-.63], [side*1.014,.929,-.69], .031, .041, '#191f28')
    paint.box(side*1.039, .948, -.70, .162, .071, .15, orange)
    trim.box(side*1.037, .951, -.619, .134, .044, .012, '#657e87')
    trim.box(side*.50, .827, 2.025, .24, .042, .11, '#242b34')
    trim.box(side*.58, .31, 2.12, .22, .062, .055, '#20242c')
  }
  trim.box(0,.338,-2.154,1.16,.115,.038,'#151d25')
  trim.box(0,.237,-2.098,1.55,.047,.14,'#262e35')
  trim.box(0,.681,2.129,1.53,.145,.033,'#252834')
  trim.box(0,.703,2.145,1.55,.10,.016,'#8c1023')
  trim.box(0,.475,2.136,.41,.118,.017,'#252c35')
  trim.box(0,.477,2.146,.34,.078,.012,'#91a2ab')
  for (const side of [-1,1]) {
    for (const z of [-1.42,-1.35,-1.28]) {
      trim.box(.50*side,.900,z,.23,.009,.025,'#34343a')
    }
  }
  trim.box(0,.842,2.023,1.76,.044,.14,'#31313b')
  trim.box(0,.31,2.102,.83,.124,.078,'#202631')
  for (const x of [-.22,0,.22]) trim.box(x,.252,2.10,.035,.105,.19,'#2d3439')
}

function lamps(front: Panels, rear: Panels) {
  for (const side of [-1, 1]) {
    front.bar([side*.35,.473,-2.166],[side*.69,.495,-2.166],.062,.026,WHITE)
    front.bar([side*.69,.495,-2.166],[side*.90,.568,-1.966],.056,.034,WHITE)
    rear.bar([side*.74,.707,2.151],[side*.88,.735,2.059],.05,.038,WHITE)
  }
  rear.box(0,tailStrip.y,tailStrip.z,tailStrip.width,.056,.027,WHITE)
}

function wheelGeometry() {
  const wheel = new Panels()
  const point = (axial: number, r: number, a: number): Point =>
    [axial, r * Math.cos(a), r * Math.sin(a)]
  const profile = [[-.12,.206],[-.121,.267],[-.108,.342],[-.078,WHEEL_RADIUS],[.078,WHEEL_RADIUS],
    [.108,.342],[.121,.267],[.12,.206]]
  const rings = ['#838c94','#252932','#292d34','#23252c','#292d34','#252932','#838c94']
  const n = 20
  for (let i = 0; i < n; i++) {
    const a = i/n*Math.PI*2, b = (i+1)/n*Math.PI*2
    for (let j = 1; j < profile.length; j++) {
      const [x, r] = profile[j-1], [x1, r1] = profile[j]
      wheel.quad(point(x,r,a), point(x,r,b), point(x1,r1,b), point(x1,r1,a), rings[j-1])
    }
    for (const sign of [-1, 1]) {
      const center: Point = [sign*.116,0,0]
      const a0 = sign*a, a1 = sign*b
      wheel.triangle(center, point(sign*.116,.211,a0), point(sign*.116,.211,a1), '#2b3641')
      if (i % 4 !== 0) continue
      wheel.quad(point(sign*.123,.035,a0), point(sign*.123,.204,a0+sign*.12),
        point(sign*.123,.20,a1+sign*.14), point(sign*.123,.042,a1), '#a5b0bc')
    }
  }
  return wheel.finish()
}

/** A single draw animates the four identical wheels from their independent local pivot matrices. */
export class Coupe {
  readonly body = new Group()
  readonly wheels = new Group()
  private readonly paint = new MeshStandardMaterial({
    vertexColors: true, roughness: .32, metalness: .46, emissive: '#391008', emissiveIntensity: .34,
  })
  private readonly glass = new MeshStandardMaterial({
    vertexColors: true, roughness: .18, metalness: .32,
  })
  private readonly head = new MeshLambertMaterial({ color: 0x050709, emissive: '#e5f6ff' })
  private readonly tail = new MeshLambertMaterial({ color: 0x260609, emissive: '#ff182e' })
  private readonly wheelFinish = new MeshStandardMaterial({ vertexColors: true, roughness: .48, metalness: .25 })
  private readonly beam = new SpotLight('#dceaff', 0, 66, Math.PI/6, .6, 2)
  private readonly wheelBatch = new InstancedMesh(wheelGeometry(), this.wheelFinish, 4)
  private readonly pivots: { steer: Group; roll: Object3D; front: boolean }[] = []
  private readonly wheelMatrix = new Matrix4()
  private night = 1
  private braking = false
  private lastSteer = NaN
  private lastSpin = NaN

  constructor() {
    const paint = new Panels(), trim = new Panels(), front = new Panels(), rear = new Panels()
    bodywork(paint, trim)
    lamps(front, rear)
    this.body.name = 'Coupe · sprung body'
    this.body.add(new Mesh(paint.finish(),this.paint), new Mesh(trim.finish(),this.glass),
      new Mesh(front.finish(),this.head), new Mesh(rear.finish(),this.tail))
    this.wheels.name = 'Coupe · axles'
    this.wheelBatch.name = 'Coupe · four wheels'
    this.wheelBatch.instanceMatrix.setUsage(DynamicDrawUsage)
    // All instances remain inside the same car-sized volume and always move together.
    this.wheelBatch.frustumCulled = false
    this.wheels.add(this.wheelBatch)
    for (const axle of AXLES) {
      for (const side of [-1,1]) {
        const steer = new Group(), roll = new Object3D()
        // The steered tyre envelope still fits inside the 1.12 m mirror half-width.
        steer.position.set(side*.84, WHEEL_RADIUS, axle)
        steer.add(roll)
        this.wheels.add(steer)
        this.pivots.push({ steer, roll, front: axle < 0 })
      }
    }
    this.beam.name = 'Coupe · dipped beam'
    this.beam.position.set(0,.53,-2.07)
    this.beam.target.position.set(0,-.72,-19)
    this.body.add(this.beam, this.beam.target)
    this.setNightFactor(1)
    this.animateWheels(0,0)
  }

  setNightFactor(value: number) {
    this.night = Math.min(1, Math.max(0, value))
    // Vary intensity rather than visibility so Three retains the same light-count shader variant.
    this.beam.intensity = 1500 * this.night ** 1.5
    this.head.emissiveIntensity = 1.05 + 4.1 * this.night
    this.updateTail()
  }

  setBraking(value: boolean) {
    if (this.braking === value) return
    this.braking = value
    this.updateTail()
  }

  /** The wet road uses the same light bar and sprung transform as the visible lens. */
  getTailLightSpan(left: Vector3, right: Vector3) {
    this.body.updateWorldMatrix(true, false)
    left.set(-tailStrip.width / 2, tailStrip.y, tailStrip.z).applyMatrix4(this.body.matrixWorld)
    right.set(tailStrip.width / 2, tailStrip.y, tailStrip.z).applyMatrix4(this.body.matrixWorld)
  }

  private updateTail() {
    this.tail.emissiveIntensity = this.braking ? 15 : 1.5 + 4.3*this.night
  }

  animateWheels(steering: number, spin: number) {
    if (steering === this.lastSteer && spin === this.lastSpin) return
    this.lastSteer = steering
    this.lastSpin = spin
    for (const [i, pivot] of this.pivots.entries()) {
      pivot.steer.rotation.y = pivot.front ? -steering*.46 : 0
      pivot.roll.rotation.x = spin
      pivot.steer.updateMatrix()
      pivot.roll.updateMatrix()
      this.wheelBatch.setMatrixAt(i, this.wheelMatrix.multiplyMatrices(pivot.steer.matrix,pivot.roll.matrix))
    }
    this.wheelBatch.instanceMatrix.needsUpdate = true
  }

  dispose() {
    for (const part of this.body.children) if (part instanceof Mesh) part.geometry.dispose()
    this.wheelBatch.dispose()
    this.wheelBatch.geometry.dispose()
    this.wheelFinish.dispose()
    this.paint.dispose()
    this.glass.dispose()
    this.head.dispose()
    this.tail.dispose()
    this.beam.dispose()
  }
}
