import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Scene } from 'three'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { LocalFrame, MAX_MERCATOR_LAT } = await server.ssrLoadModule('/src/core/geo.ts')
const { DESTINATIONS, customDestination } = await server.ssrLoadModule('/src/core/cities.ts')
const { RoadIndex } = await server.ssrLoadModule('/src/map/roadIndex.ts')
const { TileStream } = await server.ssrLoadModule('/src/map/stream.ts')
const { TileBuilder } = await server.ssrLoadModule('/src/workers/geometry.ts')
const tick = () => new Promise(resolve => setImmediate(resolve))

test('each city starts at its geographic anchor with the local drive side; custom inputs honor geographic bounds', () => {
  const frame = new LocalFrame()
  assert.deepEqual(DESTINATIONS.map(d => d.driveSide), [1,-1,-1,-1])
  const tiles = new Set()
  for (const { lat, lon } of DESTINATIONS) {
    frame.reset(lon, lat)
    const current = frame.toGeo(0, 0)
    assert.ok(Math.abs(current.lat-lat) < 1e-8 && Math.abs(current.lon-lon) < 1e-8)
    tiles.add(JSON.stringify(frame.tileAt(0, 0)))
  }
  assert.equal(tiles.size, 4)
  assert.equal(customDestination(0, 0).driveSide, -1)
  assert.equal(customDestination(-40, 180, 1).driveSide, 1)
  assert.equal(customDestination(90, 12).lat, MAX_MERCATOR_LAT)
  assert.equal(customDestination(-90, 12).lat, -MAX_MERCATOR_LAT)
  for (const pair of [[NaN,0], [0,Infinity], [-90.1,0], [0,181]]) assert.equal(customDestination(...pair), null)
  assert.throws(() => frame.reset(NaN, 0), RangeError)
})

test('teleport unloads all roads and GPU buffers, cancels stale live replies, then accepts the next city', async t => {
  const workers = [], requests = []
  // Control when each real stream request and worker reply finishes, including
  // a posted completion from a worker that has just been terminated.
  class ControlledWorker {
    constructor() { workers.push(this) }
    postMessage(job) { this.job = job }
    terminate() { this.terminated = true }
    finish() {
      const job = this.job
      this.job = undefined
      const b = new TileBuilder(job.size)
      b.building([[{x:8,z:8}, {x:24,z:8}, {x:24,z:20}, {x:8,z:20}]], 14)
      b.road([{x: 0,z: job.size/2}, {x: job.size,z: job.size/2}], {class: 'service', width: 6})
      this.onmessage({ data: { requestId: job.requestId, data: b.finish(job.id, job.source) } })
    }
  }
  for (const [key, value] of Object.entries({
    Worker: ControlledWorker,
    document: { baseURI: 'https://example.test/app/', createElement: () => ({ getContext: () => ({
      createImageData: (w,h) => ({data: new Uint8ClampedArray(4*w*h)}), putImageData() {},
    }) }) },
    fetch: (url, { signal }) => new Promise(resolve => requests.push({url, signal, resolve})),
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key)
    Object.defineProperty(globalThis,key,{configurable:true, value})
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis,key,descriptor)
      else delete globalThis[key]
    })
  }
  const scene = new Scene(), frame = new LocalFrame()
  const stream = new TileStream(scene, frame)
  const roads = new RoadIndex(stream, frame)
  t.after(async () => {
    stream.dispose()
    roads.dispose()
    // This deliberately late-responding transport ignores AbortSignal. Finish
    // its promises so the production body-read timeout is cleared, too.
    for (const req of requests) req.resolve({ ok:true, json:async () => ({}), arrayBuffer:async () => new ArrayBuffer(0) })
    await tick()
  })
  const messages = []
  stream.onCenterlines(e => messages.push(e))
  async function finishMocks() {
    for (const w of workers.filter(w => !w.terminated)) {
      while (w.job?.source === 'mock') w.finish()
    }
    await tick()
  }
  await t.test('building visibility applies to pending and resident tiles without touching roads or their index', async () => {
    stream.setBuildingsVisible(false)
    await finishMocks()
    const lines = [...roads.segments()]
    assert.ok(lines.length > 0)
    const buildings = scene.children.map(root => root.getObjectByName('buildings'))
    assert.equal(buildings.length, 9)
    assert.ok(buildings.every(mesh => !mesh.visible))
    for (const visible of [true, false, true]) {
      stream.setBuildingsVisible(visible)
      assert.ok(buildings.every(mesh => mesh.visible === visible))
      assert.ok(scene.children.every(root => root.getObjectByName('roads').visible))
      assert.equal([...roads.segments()].length, lines.length)
    }
  })
  assert.equal(scene.children.length, 9)
  const staleIds = scene.children.map(o => o.name)
  let released = 0
  for (const root of scene.children) root.getObjectByName('roads').geometry.addEventListener('dispose', () => released++)
  requests[0].resolve({ ok:true, url:'https://tiles.test/catalog/source.json',
    json:async () => ({ tiles:['../vector/{z}/{x}/{y}.pbf'], maxzoom:14 }) })
  await tick()
  stream.update(0,0,0,0)
  const parents = requests.slice(1)
  assert.ok(parents.length >= 2 && parents.every(r => r.url.startsWith('https://tiles.test/vector/14/')))
  const bytes = {ok:true, arrayBuffer:async () => new ArrayBuffer(0)}
  parents[0].resolve(bytes)
  await tick()
  const oldWorker = workers.find(w => w.job?.source === 'live')
  assert.ok(oldWorker)

  const sf = DESTINATIONS[1]
  frame.reset(sf.lon, sf.lat)
  stream.reset()
  assert.equal(released, 9)
  assert.equal(scene.children.length, 0)
  assert.equal([...roads.segments()].length, 0)
  assert.equal(messages.filter(e => e.type === 'unload').length, 9)
  assert.ok(oldWorker.terminated && parents.slice(1).every(r => r.signal.aborted))
  oldWorker.finish()
  for (const r of parents.slice(1)) r.resolve(bytes)
  await tick()
  assert.equal(scene.children.length, 0)

  stream.update(0,0,0,0)
  await finishMocks()
  assert.ok(roads.readyAt(0,0))
  assert.equal(stream.stats().loadedTiles, 9)
  assert.equal(scene.children.some(o => staleIds.includes(o.name)), false)
  const sfMetadata = requests.at(-1)
  const paris = DESTINATIONS[3]
  frame.reset(paris.lon, paris.lat)
  stream.reset()
  assert.ok(sfMetadata.signal.aborted)
  sfMetadata.resolve({ok:true, json:async () => ({ tiles:['https://stale.test/{z}/{x}/{y}'] })})
  await tick()
  stream.update(0,0,0,0)
  await finishMocks()
  assert.ok(roads.readyAt(0,0))
  assert.equal(stream.stats().loadedTiles, 9)
  assert.equal(requests.some(r => r.url.includes('stale.test')), false)
})
