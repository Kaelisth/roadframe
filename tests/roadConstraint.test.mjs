import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

// Vite loads the same TypeScript modules as the browser. These fixtures use true
// tile-local Float32 coordinates; only the source of centerline events is synthetic.
const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { LocalFrame } = await server.ssrLoadModule('/src/core/geo.ts')
const { TileBuilder } = await server.ssrLoadModule('/src/workers/geometry.ts')
const { RoadIndex } = await server.ssrLoadModule('/src/map/roadIndex.ts')
const { RoadConstraint } = await server.ssrLoadModule('/src/vehicle/roadConstraint.ts')

const tileKey = id => `${id.z}/${id.x}/${id.y}`
const dt = 1 / 120
const { CAR_HALF_WIDTH: halfWidth } = await server.ssrLoadModule('/src/vehicle/testCar.ts')
const tolerance = 0.001
const near = (a, b, eps = tolerance) => assert.ok(Math.abs(a - b) < eps, `${a} differs from ${b}`)

class ResidentRoads {
  tiles = new Map()
  listeners = new Set()
  onCenterlines(listener) {
    this.listeners.add(listener)
    for (const event of this.tiles.values()) listener(event)
    return () => this.listeners.delete(listener)
  }
  emit(event) {
    if (event.type === 'load') this.tiles.set(tileKey(event.tile), event)
    else this.tiles.delete(tileKey(event.tile))
    for (const listener of this.listeners) listener(event)
  }
}

function fixture(lon = 139.7004, lat = 35.6595) {
  const frame = new LocalFrame(lon, lat)
  const tile = frame.tileAt(0, 0)
  const corner = frame.tilePosition(tile)
  const half = frame.tileSize(tile.z) / 2
  const center = frame.toGeo(corner.x + half, corner.z + half)
  frame.reset(center.lon, center.lat)
  const stream = new ResidentRoads()
  function road(coords, tags = {}, id = tile) {
    const pos = frame.tilePosition(id)
    const scale = frame.tileSize(id.z) / frame.tileGroundSize(id)
    return {
      id: '', roadClass: 'tertiary', width: 10, layer: 0, oneWay: 0,
      access: 'unspecified', brunnel: '', startNode: true, endNode: true,
      ...tags, points: Float32Array.from(coords.flatMap(([x, z]) => [(x - pos.x) / scale, (z - pos.z) / scale])),
    }
  }
  function load(lines, source = 'mock', id = tile) {
    stream.emit({ type: 'load', tile: id, source, lines })
  }
  function simulate(startX, startZ) {
    const index = new RoadIndex(stream, frame)
    const walls = new RoadConstraint(index, halfWidth)
    const pose = { x: startX, z: startZ, heading: Math.PI / 2, vx: 0, vz: 0 }
    function run(vx, vz, steps) {
      for (let i = 0; i < steps; i++) {
        const result = walls.step({ ...pose, vx, vz }, dt)
        Object.assign(pose, result)
      }
      return pose
    }
    run(0, 0, 60)
    return { index, walls, pose, run }
  }
  return { frame, tile, stream, road, load, simulate }
}

test('worker clipping distinguishes original endpoints from both sides of a tile cut', () => {
  const builder = new TileBuilder(100)
  const source = { class: 'primary', width: 12 }
  const point = (x, z) => ({ x, z })
  builder.road([point(-5, 10), point(25, 10)], source)
  builder.road([point(10, 25), point(110, 25)], source)
  builder.road([point(-5, 40), point(110, 40)], source)
  const result = builder.finish({ x: 10, y: 10, z: 15 }, 'live')
  assert.deepEqual(result.centerlines.map(l => [l.startNode, l.endNode]),
    [[false, true], [true, false], [false, false]])
})

test('replay and replacement keep repeated IDs distinct, preserve reverse one-way direction and filter explicit denials', () => {
  const f = fixture()
  const ids = f.road([[-30, 0], [0, 0], [30, 0]], { id: 'same', oneWay: -1 })
  const sibling = f.road([[-30, 6], [30, 6]], { id: 'same' })
  f.load([ids, sibling, f.road([[-30, 3], [30, 3]], { access: 'private' }), f.road([[-30, 2], [30, 2]], { access: 'no' })])
  const index = new RoadIndex(f.stream, f.frame)
  const hits = index.query(0, 0, 9)
  assert.equal(new Set(hits.map(h => h.key)).size, 3)
  assert.ok(hits.filter(h => h.line.oneWay === -1).every(h => h.directionX < -0.99))
  assert.ok(hits.every(h => h.line.access === 'unspecified'))
  f.stream.emit({ type: 'unload', tile: f.tile })
  f.stream.emit({ type: 'unload', tile: f.tile })
  assert.equal(index.query(0, 0, 10).length, 0)
  f.load([sibling], 'live')
  f.load([sibling], 'live')
  const live = index.query(0, 0, 8)
  assert.equal(live.length, 1)
  assert.equal(live[0].source, 'live')
  index.dispose()
  assert.equal(f.stream.listeners.size, 0)
})

test('high latitude world-space hits agree with the same tile transform after a northward rebase', () => {
  const f = fixture(141, 82)
  const line = f.road([[-15, 0], [55, 0]])
  f.load([line])
  const index = new RoadIndex(f.stream, f.frame)
  assert.ok(f.frame.rebaseIfNeeded(0, -2200))
  const pos = f.frame.tilePosition(f.tile)
  const scale = f.frame.tileSize(15) / f.frame.tileGroundSize(f.tile)
  // Independent calculation of the world-space renderer endpoint from the raw buffer.
  const [x, z] = [pos.x + line.points[0] * scale, pos.z + line.points[1] * scale]
  const hit = index.nearest(x, z)
  near(hit.x, x)
  near(hit.z, z)
  near(hit.width, line.width * scale)
  index.dispose()
})

test('120 km/h crosses a clipped z15 seam using neighboring tiles', () => {
  const f = fixture()
  const east = { ...f.tile, x: f.tile.x + 1 }
  const seam = f.frame.tilePosition(east).x
  f.load([f.road([[seam - 80, 0], [seam, 0]], { endNode: false })])
  f.load([f.road([[seam, 0], [seam + 80, 0]], { startNode: false }, east)], 'mock', east)
  const { pose, run, index } = f.simulate(seam - 50, 0)
  for (let i = 0; i < 360; i++) {
    const start = pose.x
    run(120 / 3.6, 0, 1)
    near(pose.x - start, 120 / 3.6 * dt)
    near(pose.z, 0)
  }
  near(pose.x, seam + 50)
  index.dispose()
})

test('a lateral push slides along the inside edge, and a same-layer intersection accepts a turn', () => {
  const f = fixture()
  f.load([f.road([[-100, 0], [100, 0]])])
  const edge = f.simulate(-30, 0)
  edge.run(15, 20, 180)
  const radius = edge.index.nearest(edge.pose.x, edge.pose.z).width / 2 - halfWidth
  near(edge.pose.z, radius)
  assert.ok(edge.pose.x > -10 && edge.pose.vx > 8 && Math.abs(edge.pose.vz) < 0.01)
  assert.equal(edge.walls.sliding, true)
  edge.index.dispose()

  f.load([f.road([[-50, 0], [50, 0]]), f.road([[0, -50], [0, 50]])])
  const turn = f.simulate(-20, 0)
  turn.run(20, 0, 120)
  turn.run(0, 15, 180)
  near(turn.pose.z, 22.5)
  near(turn.pose.x, 0)
  turn.index.dispose()
})

test('side contact preserves longitudinal velocity on an oblique road', () => {
  const f = fixture()
  const tx = 0.8, tz = 0.6
  f.load([f.road([[-90 * tx, -90 * tz], [90 * tx, 90 * tz]])])
  const edge = f.simulate(-30 * tx, -30 * tz)
  // The lateral component must not be interpreted as an overshoot past an end.
  edge.run(15 * tx - 20 * tz, 15 * tz + 20 * tx, 180)
  assert.ok(edge.walls.sliding)
  assert.ok(edge.pose.vx * tx + edge.pose.vz * tz > 14)
  assert.ok(Math.abs(-edge.pose.vx * tz + edge.pose.vz * tx) < 0.001)
  edge.index.dispose()
})

test('overlapping layers stay separated; only a shared genuine endpoint admits a ramp transition', () => {
  const f = fixture()
  f.load([f.road([[-50, 0], [50, 0]]), f.road([[0, -50], [0, 50]], { layer: 1, brunnel: 'bridge' })])
  const cross = f.simulate(-20, 0)
  cross.run(20, 0, 120)
  cross.run(0, 20, 140)
  assert.equal(cross.walls.road.line.layer, 0)
  assert.ok(cross.pose.z < 4.01)
  cross.index.dispose()

  for (const original of [true, false]) {
    f.load([f.road([[-50, 0], [0, 0]], { endNode: original }),
      f.road([[0, 0], [50, 0]], { startNode: original, layer: 1, brunnel: 'bridge' })])
    const ramp = f.simulate(-20, 0)
    ramp.run(20, 0, 240)
    assert.equal(ramp.walls.road.line.layer, original ? 1 : 0)
    if (original) near(ramp.pose.x, 20)
    else assert.ok(ramp.pose.x < 4.01)
    ramp.index.dispose()
  }
})

test('one-way orientation survives reverse driving without imposing a collision barrier', () => {
  const f = fixture()
  f.load([f.road([[-50, 0], [50, 0]], { oneWay: -1 })])
  const drive = f.simulate(-20, 0)
  assert.ok(drive.walls.road.directionX < -0.99)
  drive.run(20, 0, 180)
  near(drive.pose.x, 10)
  drive.index.dispose()
})

test('live replacement smoothly reacquires a displaced road', () => {
  const f = fixture()
  f.load([f.road([[-40, 0], [40, 0]])])
  const { pose, walls, index, run } = f.simulate(4, 0)
  near(pose.z, 0)
  f.stream.emit({ type: 'unload', tile: f.tile })
  f.load([f.road([[-40, 60], [40, 60]])], 'live')
  run(0, 0, 1)
  assert.ok(pose.z < 5)
  run(0, 0, 1800)
  near(pose.z, 60, 0.05)
  assert.equal(walls.road.source, 'live')
  index.dispose()
})

test('replacing a tile under a stationary car preserves its supported bridge layer', () => {
  const f = fixture()
  const coords = [[-45, 0], [45, 0]]
  const bridge = { layer: 2, brunnel: 'bridge' }
  f.load([f.road(coords, bridge)], 'live')
  const car = f.simulate(0, 0)
  assert.equal(car.walls.currentLayer, 2)
  f.stream.emit({ type: 'unload', tile: f.tile })
  car.run(0, 0, 1)
  // The same tile ordinal now belongs to the ground road, at identical X/Z.
  f.load([f.road(coords), f.road(coords, bridge)], 'live')
  car.run(0, 0, 20)
  assert.equal(car.walls.currentLayer, 2)
  assert.equal(car.walls.road.line.brunnel, 'bridge')
  car.index.dispose()
})

test('switching sources while driving keeps a still-supported bridge layer', () => {
  const f = fixture()
  const bridge = f.road([[-40, 0], [40, 0]], { layer: 1, brunnel: 'bridge' })
  f.load([bridge], 'live')
  const { walls, run, index } = f.simulate(-5, 0)
  run(10, 0, 60)
  assert.equal(walls.currentLayer, 1)
  f.stream.emit({ type: 'unload', tile: f.tile })
  run(0, 0, 1)
  const ground = f.road([[0, -40], [0, 40]])
  // A new ordinal now describes the ground-level road directly beneath the car.
  f.load([ground, { ...bridge }], 'mock')
  run(0, 0, 1)
  assert.equal(walls.currentLayer, 1)
  index.dispose()
})
