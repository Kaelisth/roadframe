import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Group } from 'three'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { StreetFurniture } = await server.ssrLoadModule('/src/visuals/streetFurniture.ts')

test('leaf cutouts, spherical normals and instanced plants survive quality switches and release exactly once', t => {
  let rgba
  // The production rasterizer runs unchanged into this in-memory Canvas 2D image.
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    createElement: () => ({ getContext: () => ({
      createImageData: (w, h) => ({ data: new Uint8ClampedArray(w*h*4) }),
      putImageData: image => { rgba = image.data },
    }) }),
  } })
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else delete globalThis.document
  })

  const furniture = new StreetFurniture()
  const placement = {
    lamps: new Float32Array([0, 0, 0, .35]),
    trees: new Float32Array([11, 19, 0, .93, 21, 26, 1, 1.2]),
    shrubs: new Float32Array([12, 16, .2, .89]),
  }
  const root = new Group()
  furniture.attach(root, placement)
  const tree = root.getObjectByName('Street trees'), bush = root.getObjectByName('Street shrubs')
  const high = tree.geometry, map = tree.material.map, matrix = tree.instanceMatrix
  const colors = tree.instanceColor.array.slice()
  assert.equal(map.image.width, 256)
  assert.equal(map.image.height, 256)
  assert.ok(tree.material.alphaTest > .1 && !tree.material.transparent)
  assert.equal(bush.material.map, map)
  const alpha = rgba.filter((_, i) => i % 4 === 3)
  assert.ok(alpha.filter(a => a === 0).length > alpha.length*.3)
  assert.ok(alpha.filter(a => a === 255).length > alpha.length*.15)
  assert.equal(alpha[0], 0)
  assert.notDeepEqual(colors.slice(0,3), colors.slice(3,6))
  const uv = high.getAttribute('uv'), normal = high.getAttribute('normal')
  let up = 0, down = 0, streamedNormals = 0
  for (let i = 0; i < uv.count; i++) {
    if (uv.getX(i) < 0) continue
    assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < .00001)
    up += normal.getY(i) > .35
    down += normal.getY(i) < -.35
    streamedNormals++
  }
  assert.equal(streamedNormals, 6 * 8 * 3)
  assert.ok(up > 0 && down > 0)

  const shared = new Set([map])
  for (const m of root.children) { shared.add(m.geometry); shared.add(m.material) }
  furniture.setQuality(root, 'fast')
  shared.add(tree.geometry)
  assert.equal(bush.visible, false)
  assert.equal(tree.material.map, null)
  assert.notEqual(tree.geometry, high)
  const fastRoot = new Group()
  furniture.attach(fastRoot, placement, 'fast')
  assert.equal(fastRoot.getObjectByName('Street trees').geometry, tree.geometry)
  assert.equal(fastRoot.getObjectByName('Street shrubs').visible, false)

  for (let i = 0; i < 5; i++) {
    furniture.setQuality(root, 'fast')
    furniture.setQuality(root, 'high')
  }
  assert.equal(root.getObjectByName('Street trees'), tree)
  assert.equal(tree.instanceMatrix, matrix)
  assert.equal(tree.geometry, high)
  assert.equal(bush.visible, true)
  assert.deepEqual(tree.instanceColor.array, colors)

  const calls = new Map()
  for (const resource of shared) resource.addEventListener('dispose', () => calls.set(resource, (calls.get(resource) ?? 0) + 1))
  for (const group of [root, fastRoot]) for (const mesh of group.children) mesh.dispose()
  assert.equal(calls.size, 0)
  furniture.dispose()
  assert.equal(calls.size, shared.size)
  assert.ok([...calls.values()].every(n => n === 1))
})
