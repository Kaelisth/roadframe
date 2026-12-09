import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { Box3, Raycaster, Scene, Vector3 } from 'three'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { LocalFrame } = await server.ssrLoadModule('/src/core/geo.ts')
const { landmarkSites, landmarkFootprints, overlapsLandmark } = await server.ssrLoadModule('/src/map/landmarkFootprints.ts')
const { Landmarks } = await server.ssrLoadModule('/src/visuals/landmarks.ts')
const { TileBuilder } = await server.ssrLoadModule('/src/workers/geometry.ts')

test('each geodetic monument keeps its scale and anchor through rebase, disposes previous models and obeys the photo layer', () => {
  const scene = new Scene(), frame = new LocalFrame(), models = new Landmarks(scene, frame)
  let built = 0, released = 0
  for (const site of landmarkSites) {
    frame.reset(site.lon + .002, site.lat - .001)
    models.rebase()
    models.update(0, 0)
    const anchor = frame.toLocal(site.lon, site.lat)
    const root = scene.getObjectByName('Landmark · ' + site.id)
    assert.ok(root && scene.children.length === 1)
    assert.deepEqual(root.position.toArray(), [anchor.x, 0, anchor.z])
    assert.ok(root.children.length >= 1 && root.children.length <= 3)
    const height = new Box3().setFromObject(root).max.y
    const expected = { tokyo: 40, 'san-francisco': 260, 'new-york': 444, paris: 49 }[site.id]
    assert.ok(Math.abs(height - expected) < 1)
    for (const mesh of root.children) {
      built += 2
      mesh.geometry.addEventListener('dispose', () => released++)
      mesh.material.addEventListener('dispose', () => released++)
      assert.ok(mesh.geometry.index.count > 0)
    }
    frame.rebaseIfNeeded(2100, 0)
    models.rebase()
    const afterShift = frame.toLocal(site.lon,site.lat)
    models.update(afterShift.x,afterShift.z)
    assert.equal(scene.children[0], root)
    assert.deepEqual(root.position.toArray(), [afterShift.x,0,afterShift.z])
  }
  models.setEnabled(false)
  assert.equal(scene.children.length,0)
  assert.equal(built, released)
  models.setEnabled(true)
  assert.equal(scene.children.length,1)
  models.update(9000,0)
  assert.equal(scene.children.length,0)
  models.update(0,0)
  models.dispose()
  models.update(0,0)
  assert.equal(scene.children.length,0)
})

test('Paris has two physically open arcades, continuous solid piers, and an upper vault', () => {
  const site = landmarkSites.find(s => s.id === 'paris')
  const frame = new LocalFrame(site.lon,site.lat), scene = new Scene(), models = new Landmarks(scene, frame)
  models.update(0,0)
  scene.updateMatrixWorld()
  const turn = v => v.applyAxisAngle(new Vector3(0,1,0), site.yaw)
  const ray = (x,y,z,dx,dz) => {
    const from = turn(new Vector3(x,y,z)).add(new Vector3(site.east,0,site.south))
    return new Raycaster(from,turn(new Vector3(dx,0,dz)),0,90).intersectObjects(scene.children,true)
  }
  assert.equal(ray(0,8,32,0,-1).length,0)
  assert.equal(ray(35,7,0,-1,0).length,0)
  assert.ok(ray(14,7,32,0,-1).length)
  assert.ok(ray(0,30.6,32,0,-1).length)
  models.dispose()
})

test('only genuine footprint overlaps suppress OSM geometry, preserving neighbouring buildings and courtyard holes', () => {
  for (const site of landmarkSites) {
    const frame = new LocalFrame(site.lon,site.lat)
    const id = frame.tileAt(0,0), size = frame.tileGroundSize(id), masks = landmarkFootprints(id,size)
    assert.equal(masks.length,1)
    const mask = masks[0]
    const transform = frame.tileTransform(id)
    assert.ok(Math.abs(transform.x + transform.scale*mask.x - site.east) < 1e-6)
    assert.ok(Math.abs(transform.z + transform.scale*mask.z - site.south) < 1e-6)
    const rect = (x,z,w,h) => [{x:x-w,z:z-h},{x:x+w,z:z-h},{x:x+w,z:z+h},{x:x-w,z:z+h}]
    const centered = rect(mask.x,mask.z,2,2)
    const scale = (ring,r) => ring.map(p=>({x:mask.x+(p.x-mask.x)*r,z:mask.z+(p.z-mask.z)*r}))
    assert.ok(overlapsLandmark(mask,[centered]))
    assert.equal(overlapsLandmark(mask,[rect(mask.x+mask.extentX+10,mask.z,1,1)]),false)
    assert.equal(overlapsLandmark(mask,[scale(mask.ring,2),scale(mask.ring,1.1)]),false)
    const builder = new TileBuilder(size,id)
    builder.building([centered],40)
    assert.equal(builder.finish(id,'live').meshes.buildings,undefined)
  }
})

test('the Mock street grid routes around each reserved block while surrounding intersections remain connected', async () => {
  const { generateMock } = await server.ssrLoadModule('/src/map/mock.ts')
  for (const site of landmarkSites) {
    const frame = new LocalFrame(site.lon,site.lat)
    const id = frame.tileAt(0,0), span = frame.tileGroundSize(id)
    const [mask] = landmarkFootprints(id,span)
    const graph = new Map()
    const key = p => p.x.toFixed(5) + '/' + p.z.toFixed(5)
    const link = (a,b) => {
      if (!graph.has(a)) graph.set(a,new Set())
      graph.get(a).add(b)
    }
    generateMock({
      area() {}, building() {},
      road([a,b], spec) {
        const k = spec.width*.5
        const west = Math.min(a.x,b.x)-k, east = Math.max(a.x,b.x)+k
        const north = Math.min(a.z,b.z)-k, south = Math.max(a.z,b.z)+k
        assert.equal(overlapsLandmark(mask,[[{x:west,z:north},{x:east,z:north},{x:east,z:south},{x:west,z:south}]]),false)
        link(key(a),key(b)); link(key(b),key(a))
      },
    }, id.x,id.y,id.z,span)
    assert.ok(graph.size > 20)
    const seen = new Set(), queue = [graph.keys().next().value]
    while (queue.length) {
      const p = queue.pop()
      if (seen.has(p)) continue
      seen.add(p)
      for (const next of graph.get(p)) queue.push(next)
    }
    assert.equal(seen.size,graph.size)
  }
})
