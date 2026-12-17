import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, ShaderLib, SRGBColorSpace, Vector3 } from 'three'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { TileMaterials } = await server.ssrLoadModule('/src/visuals/materials.ts')
const { LocalFrame } = await server.ssrLoadModule('/src/core/geo.ts')

test('the 512px albedo and unit normals resolve the same aggregate, including the repeating edges', () => {
  const materials = new TileMaterials(16)
  try {
    const { map, normalMap } = materials.roads
    for (const texture of [map, normalMap]) {
      assert.equal(texture.image.width, 512)
      assert.equal(texture.image.height, 512)
      assert.equal(texture.wrapS, RepeatWrapping)
      assert.equal(texture.wrapT, RepeatWrapping)
      assert.equal(texture.generateMipmaps, true)
      assert.equal(texture.minFilter, LinearMipmapLinearFilter)
      assert.equal(texture.anisotropy, 8)
    }
    assert.equal(map.colorSpace, SRGBColorSpace)
    assert.equal(normalMap.colorSpace, NoColorSpace)
    const channel = (tex, x, y, c) => tex.image.data[(((y+512)%512)*512+(x+512)%512)*4+c]
    let aligned = 0, slopes = 0
    // Across each border the gradient still points downhill on the same grains.
    for (let i = 0; i < 512; i++) {
      for (const [x, y, axis] of [[0,i,0],[511,i,0],[i,0,1],[i,511,1]]) {
        const dx = axis === 0 ? 1 : 0, dy = axis === 1 ? 1 : 0
        const d = channel(map,x+dx,y+dy,1) - channel(map,x-dx,y-dy,1)
        const n = channel(normalMap,x,y,axis)-127.5
        if (Math.abs(d)>8 && Math.abs(n)>3) { slopes++; if (n*d<0) aligned++ }
        const xyz = [0,1,2].map(c => channel(normalMap,x,y,c)/127.5-1)
        assert.ok(Math.abs(Math.hypot(...xyz)-1)<.007)
      }
    }
    assert.ok(slopes > 800)
    assert.ok(aligned/slopes > .88)
  } finally { materials.dispose() }
})

test('High/Fast swaps one shared road shader and releases both texture objects when destroyed in Fast', () => {
  const materials = new TileMaterials(4)
  const road = materials.roads, color = road.map, normal = road.normalMap
  const released = new Set()
  for (const resource of [color, normal, road]) resource.addEventListener('dispose', () => released.add(resource))
  materials.setWetness(.85)
  const wet = road.roughness
  for (let i=0; i<4; i++) {
    materials.setQuality('fast')
    assert.equal(materials.forGroup('roads'),road)
    assert.equal(road.normalMap,null)
    assert.equal(road.map,color)
    const version = road.version
    materials.setQuality('fast')
    assert.equal(road.version,version)
    materials.setQuality('high')
    assert.equal(road.normalMap,normal)
    assert.equal(road.roughness,wet)
  }
  assert.equal(released.size,0)
  materials.setQuality('fast')
  materials.dispose()
  assert.equal(released.size,3)
})

test('puddle chart is fixed to the same ground after a rebase across the date line', () => {
  const frame = new LocalFrame(179.995,35.65), materials = new TileMaterials(1)
  const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }
  materials.roads.onBeforeCompile(shader)
  const wrap = x => (x % 8192 + 8192) % 8192
  const at = (lon,lat) => {
    const p = frame.toLocal(lon,lat), chart = shader.uniforms.uRoadChart.value
    return [wrap(chart.x + chart.z*p.x),wrap(chart.y + chart.z*p.z)]
  }
  materials.setRoadFrame(frame)
  const before = at(-179.998,35.67)
  const far = frame.toLocal(-179.967,35.672)
  assert.ok(frame.rebaseIfNeeded(far.x,far.z))
  materials.setRoadFrame(frame)
  const after = at(-179.998,35.67)
  assert.ok(Math.hypot(before[0]-after[0],before[1]-after[1])<1e-6)
  const left = new Vector3(1,2,3), right = new Vector3(4,5,6)
  materials.setCarReflection(left,right,1.5)
  left.setScalar(0)
  assert.deepEqual(shader.uniforms.uTailLeft.value.toArray(),[1,2,3])
  assert.equal(shader.uniforms.uTailStrength.value,1)
  assert.equal(shader.uniforms.uQuadOptics.value,false)
  materials.setCarReflection(left,right,.5,true)
  assert.equal(shader.uniforms.uQuadOptics.value,true)
  materials.setCarReflection(left,right,.1)
  assert.equal(shader.uniforms.uQuadOptics.value,false)
  materials.dispose()
})

test('rain impacts have a bounded clock, pause in place and never animate dry-weather puddles', () => {
  const materials = new TileMaterials(1)
  const shader = { uniforms: {}, vertexShader: ShaderLib.standard.vertexShader, fragmentShader: ShaderLib.standard.fragmentShader }
  materials.roads.onBeforeCompile(shader)
  const phase=shader.uniforms.uRainPhase
  assert.equal(phase.value,-1)
  materials.advanceRain(.05,true)
  const first=phase.value
  assert.ok(first>0 && first<1)
  materials.advanceRain(0,true)
  assert.equal(phase.value,first)
  for (let i=0;i<10000;i++) materials.advanceRain(.05,true)
  assert.ok(phase.value>=0 && phase.value<64)
  materials.advanceRain(.01,false)
  assert.equal(phase.value,-1)
  materials.dispose()
})
