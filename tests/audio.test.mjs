import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { EngineAudio, engineNote } = await server.ssrLoadModule('/src/audio/engineAudio.ts')
const { LocalRadio } = await server.ssrLoadModule('/src/audio/localRadio.ts')

test('engine pitch rises under load and upshifts with hysteresis', () => {
  const idle = engineNote(0, 0, 0).rpm
  assert.ok(engineNote(0, 1, 0).rpm > idle)
  const before = engineNote(8.4, 1, 0), up = engineNote(8.6, 1, 0)
  assert.ok(up.rpm < before.rpm)
  assert.equal(up.gear, 1)
  assert.equal(engineNote(8.2, 1, up.gear).gear, 1)
  assert.equal(engineNote(5, 0, up.gear).gear, 0)
  assert.equal(engineNote(-6, 1, up.gear).gear, 0)
})

function substitute(t, key, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key)
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
  t.after(() => { if (previous) Object.defineProperty(globalThis, key, previous); else delete globalThis[key] })
}

const tokyo = { lat: 35.66, lon: 139.7, countryCode: 'JP' }
const paris = { lat: 48.87, lon: 2.29, countryCode: 'FR' }
const station = (name, lat, lon, countrycode) => ({
  name, url_resolved: 'https://station.example/' + name, codec: 'MP3', lastcheckok: 1,
  geo_lat: lat, geo_long: lon, countrycode,
})

function radioHarness(t) {
  const media = [], changes = []
  class Audio {
    src = ''
    paused = true
    constructor() { media.push(this) }
    canPlayType(mime) { return mime === 'audio/mpeg' ? 'probably' : '' }
    async play() {
      if (this.src.endsWith('/Broken')) throw new Error('network stream failed')
      this.paused = false
    }
    pause() { this.paused = true }
    removeAttribute() { this.src = '' }
    load() {}
  }
  substitute(t, 'Audio', Audio)
  substitute(t, 'location', new URL('https://driver.example'))
  const radio = new LocalRadio(s => changes.push(s))
  radio.setLocation(tokyo)
  t.after(() => radio.dispose())
  return { media, radio, status: () => changes.at(-1) }
}

test('FM is opt-in, orders local playable stations, skips failed streams on retry and releases its decoder', async t => {
  const { media, radio, status } = radioHarness(t)
  let calls = 0
  substitute(t, 'fetch', async url => {
    calls++
    if (new URL(url).searchParams.get('countrycode') === 'FR') return Response.json([station('Paris',48.8,2.3,'FR')])
    return Response.json([
      station('Distant', 43, 141, 'JP'), station('Local', 35.8, 139.7, 'JP'),
      station('Broken', 35.66, 139.7, 'JP'), { ...station('Mixed', 35.66, 139.7, 'JP'), url_resolved: 'http://insecure.example' },
      { ...station('Playlist', 35.66, 139.7, 'JP'), hls: 1 },
    ])
  })
  assert.equal(calls, 0)
  assert.equal(media.length, 0)
  radio.toggle()
  await flush()
  assert.equal(status().status, 'unavailable')
  assert.equal(media[0].src, '')
  radio.toggle()
  await flush()
  assert.deepEqual(status(), { status: 'playing', station: 'Local' })
  radio.setMuted(true)
  assert.ok(media[1].muted)
  radio.next()
  await flush()
  assert.equal(media[1].src, '')
  assert.equal(status().station, 'Distant')
  const lateError = media[2].onerror
  radio.setLocation(paris)
  lateError()
  await flush()
  assert.deepEqual(status(), { status: 'playing', station: 'Paris' })
  assert.equal(media[2].src, '')
  assert.ok(media[2].paused)
  assert.equal(calls, 2)
  assert.ok(media[3].muted)
  radio.toggle()
  radio.setLocation(tokyo)
  assert.equal(status().status, 'off')
  assert.equal(calls, 2)
})

test('a late directory reply cannot restart FM after teleport and failed mirrors leave no active stream', async t => {
  const { media, radio, status } = radioHarness(t)
  const deferred = []
  substitute(t, 'fetch', (_url, init) => new Promise(resolve => deferred.push({ resolve, signal: init.signal })))
  radio.toggle()
  radio.setLocation(paris)
  assert.ok(deferred[0].signal.aborted)
  assert.equal(deferred.length, 2)
  deferred[0].resolve(Response.json([station('Old',35.66,139.7,'JP')]))
  await flush()
  assert.equal(status().status, 'loading')
  assert.equal(media[0].src, '')
  radio.toggle()
  deferred[1].resolve(Response.json([station('Cancelled',48.8,2.3,'FR')]))
  await flush()
  assert.equal(status().status, 'off')
  let requests = 0
  globalThis.fetch = async () => { requests++; throw new Error('offline') }
  radio.toggle()
  await flush()
  assert.equal(requests, 2)
  assert.equal(status().status, 'unavailable')
  assert.ok(media.every(a => a.paused && !a.src))
})

test('custom-coordinate FM filters by distance across the date line, and retries an exhausted directory', async t => {
  const { media, radio, status } = radioHarness(t)
  radio.setLocation({ lat: 12, lon: 179.98 })
  let calls = 0
  substitute(t, 'fetch', async url => {
    assert.equal(new URL(url).searchParams.get('has_geo_info'), 'true')
    calls++
    return Response.json([station('Far',48,2,'FR'),station(calls === 1 ? 'Broken' : 'Across',12,-179.95,'')])
  })
  radio.toggle()
  await flush()
  assert.equal(status().status, 'unavailable')
  radio.toggle()
  await flush()
  assert.equal(status().station, 'Across')
  assert.equal(calls, 2)
  radio.dispose()
  assert.ok(media.every(a => a.paused && !a.src))
})

test('FM stops a decoder that never starts, then ignores its late play resolution', async t => {
  const { media, radio, status } = radioHarness(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let finishPlay
  t.mock.method(Audio.prototype, 'play', function () {
    if (this.src.startsWith('data:')) return Promise.resolve()
    return new Promise(resolve => { finishPlay = resolve })
  })
  substitute(t, 'fetch', async () => Response.json([station('Stalled',35.66,139.7,'JP')]))
  radio.toggle()
  await flush()
  assert.equal(status().status, 'loading')
  t.mock.timers.tick(8100)
  assert.equal(status().status, 'unavailable')
  assert.ok(media[0].paused && !media[0].src)
  finishPlay()
  await flush()
  assert.equal(status().status, 'unavailable')
})

test('no AudioContext allocation until a gesture, and disposal invalidates a pending resume', async t => {
  const contexts = [], nodes = []
  let resume
  class Param {
    value = 0
    setTargetAtTime(value) { this.value = value }
  }
  class Node {
    gain = new Param()
    frequency = new Param()
    Q = new Param()
    connect() {}
    disconnect() { this.disconnected = true }
    start() { this.started = true }
    stop() { this.stopped = true }
  }
  class AudioContext {
    sampleRate = 8000
    currentTime = 0
    state = 'suspended'
    destination = {}
    constructor() { contexts.push(this) }
    createGain() { const n = new Node(); nodes.push(n); return n }
    createBiquadFilter = this.createGain
    createOscillator = this.createGain
    createBufferSource = this.createGain
    createBuffer(_channels, length) { return { getChannelData: () => new Float32Array(length) } }
    resume() { return new Promise(resolve => { resume = resolve }) }
    async close() { this.state = 'closed' }
  }
  substitute(t, 'document', new EventTarget())
  substitute(t, 'AudioContext', AudioContext)
  const audio = new EngineAudio()
  audio.update(12, 1, true, true, false)
  assert.equal(contexts.length, 0)
  const pending = audio.setEnabled(true)
  assert.equal(contexts.length, 1)
  await audio.dispose()
  resume()
  assert.equal(await pending, false)
  assert.equal(contexts[0].state, 'closed')
  assert.ok(nodes.every(n => n.disconnected && (!n.started || n.stopped)))
  assert.equal(await audio.setEnabled(true), false)
})
