import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { FurnitureSampler } = await server.ssrLoadModule('/src/workers/furniture.ts')

function rect(x0, z0, x1, z1) {
  return [{ x: x0, z: z0 }, { x: x1, z: z0 }, { x: x1, z: z1 }, { x: x0, z: z1 }]
}

function placements(buffer) {
  assert.ok(buffer instanceof Float32Array)
  assert.equal(buffer.length % 4, 0)
  return Array.from({ length: buffer.length / 4 }, (_, i) => ({
    x: buffer[4*i], z: buffer[4*i+1], yaw: buffer[4*i+2], scale: buffer[4*i+3],
  }))
}

function outsideBox({ x, z }, radius, x0, z0, x1, z1) {
  return Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)) >= radius - 1e-4
}

test('park groves fill the interior and protect polygon holes, roads and later water/building footprints', () => {
  const sampler = new FurnitureSampler(300)
  const outer = rect(5, 5, 295, 295), hole = rect(96, 80, 170, 170)
  sampler.park([outer, hole], true)
  sampler.roadway({ x: 0, z: 60 }, { x: 300, z: 60 }, 7)
  sampler.footprint([rect(42, 100, 84, 262)]) // building
  sampler.footprint([rect(177, 14, 241, 125)]) // water
  const data = sampler.finish()
  const trees = placements(data.trees), shrubs = placements(data.shrubs)
  const innerTrees = trees.filter(p => p.x > 40 && p.x < 260 && p.z > 40 && p.z < 260)
  assert.ok(innerTrees.length > 18)
  assert.ok(shrubs.length > 12)
  for (const [plants, size] of [[trees, 2], [shrubs, .85]]) {
    for (const p of plants) {
      const r = p.scale * size
      assert.ok(p.x >= 5+r && p.x <= 295-r && p.z >= 5+r && p.z <= 295-r)
      assert.ok(Math.abs(p.z-60) >= 7+r)
      for (const bounds of [[96,80,170,170], [42,100,84,262], [177,14,241,125]]) {
        assert.ok(outsideBox(p, r, ...bounds))
      }
    }
  }
  assert.deepEqual(sampler.finish(), data)
})

test('grade-level avenue verges grow clustered shrubs clear of the gutter and protected crossings', () => {
  const fixtures = (plant) => {
    const sampler = new FurnitureSampler(400)
    const a = { x: 0, z: 100 }
    sampler.roadway(a, { x: 400, z: 100 }, 8)
    sampler.street(a, 0, 1, 400, 0, 8, .36, 53, plant)
    sampler.roadway({ x: 163, z: 0 }, { x: 163, z: 400 }, 4)
    return sampler.finish()
  }
  const shrubs = placements(fixtures(true).shrubs)
  assert.ok(shrubs.length > 12)
  assert.ok(shrubs.some(p => shrubs.some(q => q !== p && Math.hypot(q.x-p.x, q.z-p.z) < 3)))
  assert.ok(shrubs.some(p => p.z > 100) && shrubs.some(p => p.z < 100))
  for (const p of shrubs) {
    assert.ok(Math.abs(p.z - 100) >= 8 + .85*p.scale)
    assert.ok(Math.abs(p.x - 163) >= 4 + .85*p.scale)
    assert.ok(p.scale >= .67 && p.scale <= 1.26)
  }
  assert.equal(fixtures(false).shrubs.length, 0) // no ground plantings on elevated decks
})

test('a clipped park keeps one owner per plant and the interior lattice survives a tile seam', () => {
  const sample = (offset, span) => {
    const sampler = new FurnitureSampler(span)
    sampler.park([rect(7-offset, 5, 191-offset, 92)], true)
    return sampler.finish()
  }
  const full = sample(0, 200), west = sample(0, 100), east = sample(100, 100)
  const ordered = (a, b) => a.x - b.x || a.z - b.z
  for (const kind of ['trees', 'shrubs']) {
    const withOffset = placements(east[kind]).map(p => ({ ...p, x: p.x + 100 }))
    const joined = [...placements(west[kind]), ...withOffset]
    const expected = placements(full[kind]).sort(ordered)
    assert.equal(joined.length, expected.length)
    joined.sort(ordered).forEach((p, i) => {
      assert.ok(Math.hypot(p.x - expected[i].x, p.z - expected[i].z) < 0.00003)
      assert.equal(p.yaw, expected[i].yaw)
      assert.equal(p.scale, expected[i].scale)
    })
    assert.equal(new Set(joined.map(p => p.x + ',' + p.z)).size, joined.length)
  }
})

test('large parks respect per-tile plant budgets while retaining groves across the visible region', () => {
  const sampler = new FurnitureSampler(1000)
  sampler.park([rect(-180, -150, 1230, 1210)], true)
  const { trees, shrubs } = sampler.finish()
  const rows = placements(trees)
  assert.equal(rows.length, 168)
  assert.ok(shrubs.length / 4 <= 240)
  const quadrants = new Set(rows.map(p => Number(p.x >= 500) + 2*Number(p.z >= 500)))
  assert.equal(quadrants.size, 4)
})
