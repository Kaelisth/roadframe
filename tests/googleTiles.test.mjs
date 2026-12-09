import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Vector3 } from 'three'
import { createServer } from 'vite'

const server = await createServer({ optimizeDeps: { noDiscovery: true, include: [] }, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { LocalFrame } = await server.ssrLoadModule('/src/core/geo.ts')
const { photoFrame } = await server.ssrLoadModule('/src/map/photoFrame.ts')
const { Google3dTiles } = await server.ssrLoadModule('/src/map/google3dTiles.ts')
const { GoogleTileSession, googleTileRoot } = await server.ssrLoadModule('/src/map/googleTileSession.ts')

function geocentric(lon, lat, altitude) {
  const a = 6378137, b = 6356752.314245179
  const l = lon * Math.PI/180, p = lat * Math.PI/180
  const n = a*a / Math.hypot(a*Math.cos(p), b*Math.sin(p))
  return new Vector3((n+altitude)*Math.cos(p)*Math.cos(l), (n+altitude)*Math.cos(p)*Math.sin(l),
    (n*b*b/(a*a)+altitude)*Math.sin(p))
}

test('geographic ECEF aligns with local street metres and altitude through rebase, city switch and antimeridian', () => {
  const frame = new LocalFrame()
  function compare(lon, lat) {
    const { matrix, scale } = photoFrame(frame, 52)
    const expected = frame.toLocal(lon, lat)
    const actual = geocentric(lon, lat, 66).applyMatrix4(matrix)
    assert.ok(Math.abs(actual.x*scale.x - expected.x) < .14)
    assert.ok(Math.abs(actual.z*scale.y - expected.z) < .14)
    assert.ok(Math.abs(actual.y - 14) < .1)
  }
  compare(139.703,35.661)
  frame.rebaseIfNeeded(2100, 40)
  const moved = frame.toGeo(-80, 20)
  compare(moved.lon, moved.lat)
  frame.reset(2.295,48.8738)
  compare(2.292,48.8701)
  frame.reset(179.999,62)
  compare(-179.998,62.001)
})

test('photogrammetry is opt-in, hides OSM only with visible content, and restores it on failure or late cancellation', async () => {
  const jobs = [], changes = [], geometry = []
  const stream = { setBuildingsVisible: v => geometry.push(v) }
  const layer = () => ({ disposed: 0, shifts: 0, rebase() { this.shifts++ }, update() {}, dispose() { this.disposed++ } })
  const controller = new Google3dTiles({}, {}, {}, new LocalFrame(), stream, s => changes.push(s),
    options => new Promise((resolve,reject) => jobs.push({options,resolve,reject})))
  assert.equal(jobs.length, 0)
  await controller.enable('  ')
  assert.equal(changes.at(-1).status,'unavailable')
  const first = controller.enable('map-credential'), stale = layer()
  controller.teleport()
  assert.ok(jobs[0].options.signal.aborted)
  jobs[0].options.onVisibility(true,'stale provider')
  jobs[0].resolve(stale)
  await first
  assert.equal(stale.disposed,1)
  assert.deepEqual(geometry,[])
  const fresh = layer()
  jobs[1].resolve(fresh)
  await new Promise(r=>setImmediate(r))
  jobs[1].options.onVisibility(true,'Map provider')
  assert.deepEqual(geometry,[false])
  assert.equal(changes.at(-1).attribution,'Map provider')
  controller.rebase()
  assert.equal(fresh.shifts,1)
  jobs[1].options.onFailure()
  assert.equal(fresh.disposed,1)
  assert.deepEqual(geometry,[false,true])
  jobs[1].options.onVisibility(true,'late')
  assert.deepEqual(changes.at(-1),{status:'unavailable',attribution:''})
  const third = controller.enable('new-credential')
  jobs[2].reject(new Error('network refused'))
  await third
  assert.equal(changes.at(-1).status,'unavailable')
  controller.dispose()
  controller.dispose()
  assert.equal(changes.at(-1).status,'off')
  assert.ok(changes.every(s=>!JSON.stringify(s).includes('credential')))
})

test('Google tile transport scopes credentials, propagates session, strips keys from metadata and sanitizes errors', async t => {
  const urls = [], life = new AbortController()
  const session = new GoogleTileSession('local-test-value', life.signal)
  let status = 200
  t.mock.method(globalThis,'fetch',async (url, options) => {
    urls.push(url)
    assert.equal(new Headers(options.headers).get('X-Goog-Api-Key'), 'local-test-value')
    assert.ok(!url.searchParams.has('key'))
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'error')
    if (status !== 200) return new Response(null,{status})
    if (url.pathname.endsWith('.glb')) return new Response(new Uint8Array([103,108,84,70]))
    return Response.json({asset:{version:'1.0'},root:{children:[{content:{uri:'/v1/3dtiles/local.glb?session=scene-session&key=redact'}}]}})
  })
  const root = await session.read(googleTileRoot)
  assert.equal(urls[0].href, googleTileRoot)
  assert.ok(!JSON.stringify(root).includes('redact'))
  const bytes = await session.read('https://tile.googleapis.com/v1/3dtiles/child.glb')
  assert.deepEqual([...new Uint8Array(bytes)],[103,108,84,70])
  assert.equal(urls[1].searchParams.get('session'),'scene-session')
  await assert.rejects(session.read('https://example.test/not-google.glb'))
  assert.equal(urls.length, 2)
  for (status of [403, 429]) await assert.rejects(session.read(googleTileRoot), error => {
    assert.ok(!error.message.includes('local-test-value'))
    return true
  })
})

test('coverage watchdog allows slow progress, expires idle work and bounds each uncovered period', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const advance = ms => t.mock.timers.tick(ms)
  let session, state, disposals = 0
  const controller = new Google3dTiles({}, {}, {}, new LocalFrame(), { setBuildingsVisible() {} },
    s => { state = s.status }, async options => {
      session = options
      return { dispose() { disposals++ } }
    })
  await controller.enable('test-credential')
  for (let step = 0; step < 3; step++) {
    advance(20_000)
    assert.equal(state, 'loading')
    session.onProgress()
  }
  session.onVisibility(true, 'slow but ready')
  advance(110_000)
  assert.equal(state, 'ready')
  assert.equal(disposals, 0)

  // Starting to lose coverage after a successful period starts a fresh budget.
  session.onVisibility(false, '')
  for (let step = 0; step < 4; step++) {
    advance(20_000)
    session.onVisibility(false, '')
    session.onProgress()
    assert.equal(state, 'loading')
  }
  advance(10_000)
  assert.equal(state, 'unavailable')
  assert.equal(disposals, 1)

  await controller.enable('test-credential')
  advance(19_000)
  session.onProgress()
  advance(24_999)
  assert.equal(state, 'loading')
  advance(1)
  assert.equal(state, 'unavailable')
  assert.ok(session.signal.aborted)
  await controller.enable('test-credential')
  controller.disable()
  session.onProgress()
  advance(100_000)
  assert.equal(state, 'off')
  assert.equal(disposals, 3)
})
