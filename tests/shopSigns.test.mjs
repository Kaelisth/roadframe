import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Group, Matrix4, Vector3 } from 'three'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { FurnitureSampler } = await server.ssrLoadModule('/src/workers/furniture.ts')
const { StreetFurniture } = await server.ssrLoadModule('/src/visuals/streetFurniture.ts')
const rect = (x, z, w, d) => [{x,z}, {x:x+w,z}, {x:x+w,z:z+d}, {x,z:z+d}]

function streetBlock(shops = true, reverse = false) {
  const s = new FurnitureSampler(200)
  const a = { x: 0, z: 50 }
  function street() {
    s.roadway(a, { x: 200, z: 50 }, 5)
    s.street(a, 0, 1, 200, 0, 5, .35, 9898, true, shops)
  }
  const walls = [rect(16, 31, 29, 10), rect(57, 59, 24, 9), rect(120, 80, 19, 9)]
  if (reverse) street()
  for (const [i, wall] of walls.entries()) {
    s.footprint([wall]); s.frontage(wall, 0, 15, 40 + i)
  }
  // A ground-level annex fills the sight line between the road and this shop.
  s.footprint([rect(16, 42.5, 29, 2)])
  const podium = rect(87, 59, 13, 8)
  s.frontage(podium, 12, 80, 19)
  if (!reverse) street()
  return s.finish()
}

test('shop blades attach to an unobstructed ground-floor facade facing an eligible street', () => {
  const data = streetBlock()
  assert.deepEqual(data.signs, streetBlock(true, true).signs)
  assert.equal(streetBlock(false).signs.length, 0)
  assert.equal(data.signs.length, 6)
  const [x, z, bottom, yaw, height, hue] = data.signs
  assert.ok(x > 57 && x < 81)
  assert.equal(z, 59)
  assert.ok(Math.cos(yaw) < -.99)
  assert.ok(bottom > 2.8 && bottom + height < 8)
  assert.ok(Number.isInteger(hue) && hue >= 0 && hue < 6)
})

test('tile seams own rooftop beacons once; overlapping tower parts retain the highest mount', () => {
  const west = new FurnitureSampler(100), east = new FurnitureSampler(100)
  for (const [s, offset] of [[west, 0], [east, 100]]) {
    s.beacon({x: 100-offset, z: 11}, 98)
    s.beacon({x: 100-offset, z: 11}, 74)
  }
  assert.equal(west.finish().beacons.length, 0)
  const [x,z,y] = east.finish().beacons
  assert.equal(x, 0)
  assert.equal(z, 11)
  assert.ok(Math.abs(y - 98.15) < 1e-4)
})

test('mounted sign instances share lettering, track lighting and release their shared GPU owners once', t => {
  const old = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: () => ({ getContext: () => ({
      createImageData: (w,h) => ({data: new Uint8ClampedArray(w*h*4)}), putImageData() {},
    }) }),
  } })
  t.after(() => { if (old) Object.defineProperty(globalThis,'document',old); else delete globalThis.document })

  const furniture = new StreetFurniture(), group = new Group(), next = new Group()
  const data = { ...streetBlock(), beacons: Float32Array.of(31, 32, 80.15) }
  furniture.attach(group, data)
  furniture.attach(next, data, 'fast')
  const sign = group.getObjectByName('Storefront signs'), beacon = group.getObjectByName('Rooftop beacons')
  assert.equal(sign.isInstancedMesh && beacon.isInstancedMesh, true)
  assert.equal(sign.count, 1)
  assert.equal(sign.geometry, next.getObjectByName('Storefront signs').geometry)
  assert.equal(sign.material, next.getObjectByName('Storefront signs').material)
  const atlas = sign.material.map
  assert.equal(atlas.image.width, 256)
  assert.equal(atlas.image.height, 128)
  assert.ok(atlas.image.data.some(value => value === 255) && atlas.generateMipmaps)
  const m = new Matrix4(), origin = new Vector3()
  sign.getMatrixAt(0, m)
  origin.setFromMatrixPosition(m)
  assert.equal(origin.z, 59)
  assert.ok(origin.y > 2.8 && origin.y < 5)
  furniture.setNightFactor(0)
  assert.ok(beacon.material.color.r < .5)
  furniture.setNightFactor(1)
  assert.ok(beacon.material.color.r > 2)
  const releases = new Map()
  const resources = [sign.geometry, sign.material, atlas, beacon.geometry, beacon.material]
  for (const r of resources) r.addEventListener('dispose', () => releases.set(r, (releases.get(r) ?? 0) + 1))
  for (const g of [group, next]) for (const mesh of g.children) mesh.dispose()
  assert.equal(releases.size, 0)
  furniture.dispose()
  assert.equal(releases.size, resources.length)
  assert.ok([...releases.values()].every(count => count === 1))
})
