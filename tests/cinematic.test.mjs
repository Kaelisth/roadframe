import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { UnsignedByteType, WebGLRenderTarget } from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { CinematicPost } = await server.ssrLoadModule('/src/visuals/cinematicPass.ts')

test('cinematic passes precede ACES output, resize with DPR, and release all resources on every bypass', t => {
  const oldImage = Object.getOwnPropertyDescriptor(globalThis, 'Image')
  globalThis.Image = class {}
  t.after(() => {
    if (oldImage) Object.defineProperty(globalThis, 'Image', oldImage)
    else delete globalThis.Image
  })
  const composer = new EffectComposer({ getPixelRatio: () => 1.5 }, new WebGLRenderTarget(64, 32))
  const output = new OutputPass()
  composer.addPass(output)
  const post = new CinematicPost(composer, output)
  for (let cycle = 0; cycle < 3; cycle++) {
    post.setActive(true)
    post.setActive(true)
    const [smaa, grade, last] = composer.passes
    assert.equal(composer.passes.length, 3)
    assert.equal(last, output)
    assert.equal(output.needsSwap, false)
    assert.ok(smaa instanceof SMAAPass)
    assert.equal(grade.material.name, 'Roadframe cinematic')
    composer.setSize(117, 95)
    assert.equal(smaa._weightsRT.width, 175)
    assert.equal(smaa._edgesRT.height, 142)
    assert.equal(smaa._edgesRT.texture.type, UnsignedByteType)
    assert.equal(smaa._materialEdges.uniforms.resolution.value.x, 1 / 175)

    function motion(kmh) {
      post.setSpeed(kmh / 3.6)
      return grade.uniforms.uMotion.value
    }
    assert.equal(motion(0), 0)
    assert.equal(motion(45), 0)
    assert.ok(motion(50) > 0 && motion(50) < motion(80))
    assert.equal(motion(120), 1)
    assert.equal(motion(145), 1)
    assert.equal(motion(-82.5), .5)

    const resources = [smaa._weightsRT, smaa._edgesRT, smaa._areaTexture, smaa._searchTexture,
      smaa._materialWeights, smaa._materialEdges, smaa._materialBlend, grade.material, composer.writeBuffer]
    const disposals = resources.map(() => 0)
    resources.forEach((resource, i) => resource.addEventListener('dispose', () => disposals[i]++))
    post.setActive(false)
    post.setActive(false)
    assert.deepEqual(composer.passes, [output])
    assert.ok(disposals.every(count => count === 1))
    assert.equal(smaa._areaTexture.image.onload, null)
    assert.equal(smaa._searchTexture.image.onload, null)
  }
  post.dispose()
  output.dispose()
  composer.dispose()
})

test('the bloom bright extractor rejects non-finite HDR input before the blur pyramid', async () => {
  const { protectHighlights } = await server.ssrLoadModule('/src/visuals/cinematicPass.ts')
  const { UnrealBloomPass } = await import('three/addons/postprocessing/UnrealBloomPass.js')
  const bloom = new UnrealBloomPass()
  try {
    protectHighlights(bloom)
    const shader = bloom.materialHighPassFilter.fragmentShader
    const extraction = shader.indexOf('luminance(')
    assert.ok(extraction > shader.indexOf('texture2D('))
    assert.match(shader.slice(0,extraction), /isnan\(\s*texel\s*\)/)
    assert.match(shader.slice(0,extraction), /isinf\(\s*texel\s*\)/)
    assert.match(shader.slice(0,extraction), /clamp\(\s*texel/)
  } finally {
    bloom.dispose()
  }
})
