import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Scene, Vector3 } from 'three'
import { createServer } from 'vite'

const vite = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => vite.close())
const { atmospheres, composeAtmosphere } = await vite.ssrLoadModule('/src/visuals/atmosphere.ts')
const { RainField } = await vite.ssrLoadModule('/src/visuals/weather.ts')
const { LiveWeather, mapWeatherCode } = await vite.ssrLoadModule('/src/services/liveWeather.ts')

test('weather is composed from each light preset and clear restores the original values', () => {
  const fogColors = []
  for (const preset of ['night', 'dusk', 'day']) {
    const base = atmospheres[preset]
    const rain = composeAtmosphere(preset, 'rain')
    const fog = composeAtmosphere(preset, 'fog')
    assert.ok(rain.fogDensity > base.fogDensity && fog.fogDensity > rain.fogDensity)
    assert.ok(fog.sunIntensity < rain.sunIntensity && rain.sunIntensity < base.sunIntensity)
    assert.ok(rain.skyIntensity < base.skyIntensity)
    assert.ok(fog.environmentIntensity < base.environmentIntensity)
    assert.equal(rain.nightFactor, base.nightFactor)
    assert.equal(fog.bloomStrength, base.bloomStrength)
    assert.notEqual(fog.background, rain.background)
    fogColors.push(fog.background)
    assert.deepEqual(composeAtmosphere(preset, 'rain'), rain)
    assert.deepEqual(composeAtmosphere(preset, 'clear'), base)
  }
  assert.equal(new Set(fogColors).size, 3)
})

test('rain preserves world positions across a rebase, reduces its draw range in Fast, and releases both resources', () => {
  const scene = new Scene(), rain = new RainField(scene)
  const { geometry, material } = rain.streaks
  const shader = { vertexShader: '', fragmentShader: '', uniforms: {} }
  material.onBeforeCompile(shader)
  const phase = shader.uniforms.uRainPhase.value
  const eye = new Vector3(2008, 8, -5)
  assert.equal(rain.streaks.visible, false)
  rain.setEnabled(true)
  rain.update(.05, eye)
  const before = phase.clone()
  const count = geometry.drawRange.count
  rain.shift(-2008, 5)
  eye.set(0, 8, 0)
  rain.update(0, eye)
  assert.ok(before.distanceTo(phase) < 1e-9)
  assert.deepEqual(eye.toArray(), rain.streaks.position.toArray())
  rain.update(0, eye.setX(1))
  // Moving the camera must not drag the previous world-space drop positions.
  const width = shader.uniforms.uRainVolume.value.x
  assert.ok(Math.abs((phase.x + 1) % width - before.x) < 1e-9)
  rain.setQuality('fast')
  assert.ok(geometry.drawRange.count > 0 && geometry.drawRange.count < count)
  assert.equal(rain.streaks.geometry, geometry)
  assert.equal(rain.streaks.material.depthWrite, false)
  rain.setEnabled(false)
  assert.equal(rain.streaks.visible, false)
  rain.setQuality('high')
  assert.equal(geometry.drawRange.count, count)
  const disposed = []
  for (const item of [geometry, material]) item.addEventListener('dispose', () => disposed.push(item))
  rain.dispose()
  assert.deepEqual(disposed, [geometry, material])
  assert.equal(scene.children.length, 0)
})

test('Open-Meteo maps valid WMO codes and keeps manual weather on invalid codes, transport errors and timeout', async () => {
  assert.equal(mapWeatherCode(3), 'clear')
  assert.equal(mapWeatherCode(48), 'fog')
  for (const code of [55, 67, 71, 82, 99]) assert.equal(mapWeatherCode(code), 'rain')
  for (const code of [13, 100, '61', null, undefined]) assert.equal(mapWeatherCode(code), null)
  const mock = new LiveWeather(async function (input) {
    assert.equal(this, undefined, 'browser fetch must be called without the service as its receiver')
    const url = new URL(input)
    assert.equal(url.hostname, 'api.open-meteo.com')
    assert.equal(url.searchParams.get('latitude'), '48.8738')
    assert.equal(url.searchParams.get('longitude'), '2.295')
    assert.equal(url.searchParams.get('current'), 'weather_code')
    return Response.json({ current: { weather_code: 45 } })
  })
  assert.equal(await mock.sync(48.8738, 2.295), 'fog')
  assert.equal(await mock.sync(NaN, 3), null)
  const timedOut = new LiveWeather((_url, { signal }) => new Promise((_resolve, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })), 5)
  assert.equal(await timedOut.sync(40, -73), null)
  const failed = new LiveWeather(async () => { throw new TypeError('offline') })
  assert.equal(await failed.sync(40, -73), null)
})

test('a delayed previous city or a cancelled manual sync cannot apply its result', async () => {
  const calls = []
  const service = new LiveWeather((_url, { signal }) => new Promise(resolve => calls.push({ signal, resolve })))
  const previous = service.sync(35, 139), current = service.sync(49, 2)
  assert.ok(calls[0].signal.aborted)
  calls[1].resolve(Response.json({ current: { weather_code: 61 } }))
  assert.equal(await current, 'rain')
  calls[0].resolve(Response.json({ current: { weather_code: 0 } }))
  assert.equal(await previous, null)
  const manual = service.sync(38, -122)
  service.cancel()
  calls[2].resolve(Response.json({ current: { weather_code: 48 } }))
  assert.equal(await manual, null)
})
