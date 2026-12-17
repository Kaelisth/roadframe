import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Matrix4, Scene } from 'three'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { LocalFrame } = await server.ssrLoadModule('/src/core/geo.ts')
const { RoadIndex } = await server.ssrLoadModule('/src/map/roadIndex.ts')
const { Traffic } = await server.ssrLoadModule('/src/vehicle/traffic.ts')
const { roadSurfaceY } = await server.ssrLoadModule('/src/map/roadSurface.ts')

test('traffic uses three batches, mirrors lanes with local drive side, and survives rebase and tile replacement', () => {
  const frame = new LocalFrame()
  const tile = frame.tileAt(0, 0)
  const middle = frame.tileSize(tile.z) / 2
  const corner = frame.tilePosition(tile)
  const center = frame.toGeo(corner.x + middle, corner.z + middle)
  frame.reset(center.lon, center.lat)
  const pose = frame.tileTransform(tile)
  function street(z, oneWay, layer) {
    return { id: '', width: 12, layer, oneWay, brunnel: layer ? 'bridge' : '', access: 'unspecified',
      roadClass: 'primary', points: Float32Array.from([-230, z, 230, z].map((v, i) =>
        (v - (i % 2 ? pose.z : pose.x)) / pose.scale)) }
  }
  const roads = [street(-35, 1, 0), street(35, -1, 1)]
  let event
  const index = new RoadIndex({ onCenterlines(listener) {
    event = listener
    listener({ type: 'load', tile, lines: roads, source: 'live' })
    return () => {}
  } }, frame)
  const scene = new Scene(), traffic = new Traffic(scene, index)
  const bodies = scene.getObjectByName('Traffic bodies')
  const matrix = new Matrix4()
  function sample(i) { bodies.getMatrixAt(i, matrix); return matrix.elements.slice() }
  function update(n, x = 0, z = 0) {
    for (let i = 0; i < n; i++) traffic.update(1 / 60, x, z)
  }
  update(25)
  assert.equal(scene.children.length, 3)
  assert.equal(bodies.count, 20)
  assert.equal([...index.segments(tile)].length, 2)
  const before = Array.from({ length: 20 }, (_, i) => sample(i))
  update(1)
  for (let i = 0; i < 20; i++) {
    const m = sample(i), sign = m[14] < 0 ? 1 : -1
    assert.ok(Math.abs(-m[8] / Math.hypot(m[8], m[10]) - sign) < 1e-6, 'nose follows allowed direction')
    assert.ok((m[12] - before[i][12]) * sign >= -1e-5, 'never moves against its traffic direction')
    assert.ok(Math.abs(m[14] - (-35 * sign - sign * 3)) < .2, 'uses the left-hand lane')
    assert.ok(Math.abs(m[13] - roadSurfaceY('primary', sign === 1 ? 0 : 1)) < 1e-6)
  }

  const previous = sample(0)
  const shift = frame.rebaseIfNeeded(2100, -85)
  assert.ok(shift)
  traffic.shift(shift.x, shift.z)
  traffic.update(0, shift.x, shift.z)
  const rebased = sample(0)
  assert.ok(Math.abs(rebased[12] - previous[12] - shift.x) < .02)
  assert.ok(Math.abs(rebased[14] - previous[14] - shift.z) < .02)

  event({ type: 'unload', tile })
  event({ type: 'load', tile, source: 'mock', lines: [street(65, 1, 0), street(80, -1, 1)] })
  traffic.update(.1, shift.x, shift.z)
  const fading = sample(0)
  assert.equal(fading[12], rebased[12], 'a recycled index ordinal cannot teleport a still-visible vehicle')
  assert.ok(Math.abs(fading[8]) < .9)
  update(90, shift.x, shift.z)
  assert.equal(bodies.count, 20)
  for (let i = 0; i < 20; i++) assert.ok(sample(i)[14] - shift.z > 58)
  traffic.setDriveSide(-1)
  update(90, shift.x, shift.z)
  assert.equal(bodies.count, 20)
  for (let i = 0; i < bodies.count; i++) {
    const m = sample(i), eastbound = -m[8] > 0
    const centerZ = eastbound ? 65 : 80
    const z = m[14] - shift.z
    assert.ok(Math.abs(z - centerZ - (eastbound ? 2.88 : -2.88)) < .1, 'both one-way directions use the right lane')
  }
  traffic.dispose()
  assert.equal(scene.children.length, 0)
  index.dispose()
})

test('five fleet profiles share the same three draws and wheel parameters compact along with the correct taxi',async()=>{
  const {cabPaint,fleetModel}=await server.ssrLoadModule('/src/vehicle/fleet.ts')
  const {Color,PerspectiveCamera}=await import('three')
  assert.deepEqual([...new Set(fleetModel)].sort(),[0,1,2,3,4])
  assert.equal(cabPaint('brooklyn'),cabPaint('new-york'))
  assert.notEqual(cabPaint('new-york'),cabPaint('tokyo'))
  const scene=new Scene(),traffic=new Traffic(scene,{})
  const observed=new Map()
  try {
    const [body,head,tail]=scene.children
    assert.equal(body.geometry.attributes.aDrive,head.geometry.attributes.aDrive)
    assert.equal(body.geometry.attributes.aDrive,tail.geometry.attributes.aDrive)
    const ids=new Set(body.geometry.attributes.carPart.array)
    assert.ok(ids.size>=11)
    for (const mesh of scene.children) {
      for(const item of [mesh,mesh.geometry,mesh.material]) {
        observed.set(item,0)
        item.addEventListener('dispose',()=>observed.set(item,observed.get(item)+1))
      }
      const g=mesh.geometry
      for(const name of ['position','normal']) assert.ok(g.attributes[name].array.every(Number.isFinite))
      assert.ok(g.index.array.every(j=>j<g.attributes.position.count))
      assert.ok(g.index.count/3<4000)
    }
    for(const [i,d] of traffic.drivers.entries())
      Object.assign(d,{presence:1,x:0,y:.31,z:i===2?-22:88,spin:i*.125,steer:i*.0625})
    const camera=new PerspectiveCamera(66,1,.05,450)
    camera.position.set(0,2,0)
    camera.lookAt(0,1,-30)
    camera.updateMatrixWorld()
    for(const district of ['tokyo','new-york','paris']) {
      traffic.setDistrict(district)
      traffic.prepareView(camera)
      for(const mesh of scene.children) assert.equal(mesh.count,1)
      const pose=body.geometry.attributes.aDrive.array
      assert.deepEqual(Array.from(pose.slice(0,3)),[3,.25,.125])
      const tint=new Color()
      body.getColorAt(0,tint)
      const expected=new Color(cabPaint(district))
      assert.ok(Math.abs(tint.r-expected.r)+Math.abs(tint.g-expected.g)+Math.abs(tint.b-expected.b)<1e-5)
    }
  } finally {traffic.dispose()}
  for(const n of observed.values()) assert.equal(n,1)
})
