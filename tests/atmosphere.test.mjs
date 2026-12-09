import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { DataUtils, HalfFloatType, LinearSRGBColorSpace, RepeatWrapping } from 'three'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { makeReflectionSky } = await server.ssrLoadModule('/src/visuals/atmosphere.ts')

test('reflection panoramas preserve HDR and the horizontal wrap in all three light conditions', () => {
  const horizons = {}
  for (const preset of ['night', 'dusk', 'day']) {
    const sky = makeReflectionSky(preset)
    try {
      assert.equal(sky.type, HalfFloatType)
      assert.equal(sky.colorSpace, LinearSRGBColorSpace)
      assert.equal(sky.wrapS, RepeatWrapping)
      const { width, height, data } = sky.image
      const pixel = (x, y, c) => DataUtils.fromHalfFloat(data[(y * width + x) * 4 + c])
      let peak = 0
      for (let y = 0; y < height; y++) {
        for (let c = 0; c < 3; c++) {
          assert.ok(Math.abs(pixel(0, y, c) - pixel(width - 1, y, c)) < .16)
        }
        for (let x = 0; x < width; x++) peak = Math.max(peak, pixel(x, y, 0))
      }
      assert.ok(peak > 3)
      const west = Math.floor(width * .09), nearHorizon = Math.floor(height * .55)
      horizons[preset] = [0, 1, 2].map(c => pixel(west, nearHorizon, c))
    } finally {
      sky.dispose()
    }
  }
  const [red, , blue] = horizons.dusk
  assert.ok(red > blue * 2)
  assert.ok(horizons.night[2] < horizons.day[2])
})
