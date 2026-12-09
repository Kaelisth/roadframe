import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { TileBuilder } = await server.ssrLoadModule('/src/workers/geometry.ts')
const id = { x: 0, y: 0, z: 15 }
const p = (x, z) => ({ x, z })
const road = { id: 'through-road', class: 'primary', width: 10 }

function records(buffer, stride) {
  const rows = []
  for (let i = 0; i < buffer.length; i += stride) rows.push(Array.from(buffer.subarray(i, i + stride)))
  return rows
}

test('clipped road triangles and painted marks retain signed transverse and cumulative metric UVs', () => {
  const builder = new TileBuilder(100)
  builder.road([p(-20, 50), p(120, 50)], road)
  const mesh = builder.finish(id, 'live').meshes.roads
  assert.equal(mesh.uvs.length, mesh.positions.length / 3 * 2)
  const vertices = records(mesh.positions, 3)
  for (let i = 0; i < vertices.length; i++) {
    const [x, , z] = vertices[i]
    assert.ok(Math.abs(mesh.uvs[2 * i] - (z - 45)) < 0.00001)
    assert.ok(Math.abs(mesh.uvs[2 * i + 1] - (x + 20)) < 0.00001)
  }
  assert.ok(vertices.some(([x]) => x === 0))
  assert.ok(vertices.some(([x]) => x === 100))
})

test('adjacent tiles keep matching facade grid phase and exactly one owner per roadside fixture', () => {
  function build(offset, span) {
    const b = new TileBuilder(span)
    b.building([[p(84 - offset, 10), p(113 - offset, 10), p(113 - offset, 25), p(84 - offset, 25)]], 24)
    b.road([p(-20 - offset, 50), p(220 - offset, 50)], road)
    return b.finish(id, 'mock')
  }
  const west = build(0, 100), east = build(100, 100), whole = build(0, 200)
  const edgeUV = (tile, x) => {
    const mesh = tile.meshes.buildings
    return records(mesh.positions, 3).flatMap(([px, y, z], i) =>
      px === x && mesh.normals[i * 3 + 1] === 0 ? [[z, y, mesh.uvs[i * 2], mesh.uvs[i * 2 + 1]]] : []).sort()
  }
  assert.equal(edgeUV(west, 100).length, 4)
  assert.deepEqual(edgeUV(west, 100), edgeUV(east, 0))
  const fixtures = records(west.furniture.lamps, 4).concat(records(east.furniture.lamps, 4).map(([x, z, yaw, y]) => [x+100, z, yaw, y]))
  assert.ok(fixtures.length >= 4)
  assert.deepEqual(fixtures, records(whole.furniture.lamps, 4))
  for (const [, z, yaw] of fixtures) {
    assert.ok(Math.abs(z - 50) > 5)
    assert.ok((50 - z) * Math.cos(yaw) > 0)
  }
})

test('street furniture avoids footprint interiors and unlit tunnels', () => {
  const b = new TileBuilder(120)
  b.road([p(0, 30), p(120, 30)], { ...road, tunnel: true, layer: -1 })
  b.road([p(0, 70), p(120, 70)], road)
  // Register the footprint after the road, like interleaved mock blocks.
  b.building([[p(0, 50), p(120, 50), p(120, 90), p(0, 90)]], 16)
  const data = b.finish(id, 'mock')
  assert.equal(data.furniture.lamps.length, 0)
  assert.equal(data.furniture.trees.length, 0)
})
