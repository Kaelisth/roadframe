import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { PerspectiveCamera, UnsignedByteType, WebGLRenderTarget } from 'three'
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
  const post = new CinematicPost(composer, output,new PerspectiveCamera())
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

    const uniform=smaa._materialBlend.uniforms.uWindshield.value
    assert.equal(uniform.x,-1)
    assert.equal(post.setGlass(.44,-1,-74),true)
    assert.deepEqual(uniform.toArray(),[.44,-1,1])
    assert.ok(smaa._materialBlend.fragmentShader.includes('street.rgb=rainOnGlass'))
    assert.ok(composer.readBuffer.depthTexture?.isDepthTexture)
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
    assert.equal(post.setGlass(.94,1,12),false)
    assert.equal(composer.readBuffer.depthTexture,null)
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

test('street bloom keeps five scales in eight draws, restores renderer state and frees its reduction material', async () => {
  const { StreetBloom } = await server.ssrLoadModule('/src/visuals/bloom.ts')
  const { Vector2 } = await import('three')
  const bloom = new StreetBloom(new Vector2(1,1),.3,.38,1)
  const input = new WebGLRenderTarget(803,549), output = new WebGLRenderTarget(803,549)
  const draws = []
  let target, fail=false, released=0
  const device = {
    autoClear:true,
    setRenderTarget(t) { target=t },
    render(mesh) {
      if(fail) throw new Error('interrupted')
      const {sourceMap,delta} = mesh.material.uniforms
      draws.push({target,source:sourceMap?.value,step:delta?.value.clone()})
    },
  }
  bloom.reduce.addEventListener('dispose',()=>released++)
  try {
    bloom.setSize(803,549)
    bloom.render(device,output,input,.01,false)
    assert.equal(draws.length,8)
    assert.equal(draws[0].target,bloom.renderTargetBright)
    for (let i=0;i<5;i++) {
      assert.equal(draws[i+1].target,bloom.renderTargetsVertical[i])
      assert.equal(draws[i+1].source,draws[i].target.texture)
      assert.ok(draws[i+1].step.x>0 && draws[i+1].step.y>0)
    }
    assert.equal(draws[6].target,bloom.renderTargetsHorizontal[0])
    assert.equal(draws[7].target,input)
    assert.equal(device.autoClear,true)
    fail=true
    assert.throws(()=>bloom.render(device,output,input,.02,false), /interrupted/)
    assert.equal(device.autoClear,true)
  } finally {
    input.dispose()
    output.dispose()
    bloom.dispose()
  }
  assert.equal(released,1)
})

test('small-screen AA reuses the final output pass and bypasses on High without extra textures',async()=>{
  const {fitRoadAA}=await server.ssrLoadModule('/src/visuals/roadAA.ts')
  const output=new OutputPass()
  const fit=fitRoadAA(output)
  const {fragmentShader,uniforms}=output.material
  assert.equal(uniforms,output.uniforms)
  assert.match(fragmentShader,/uniform vec2 uFastTexel/)
  assert.match(fragmentShader,/gl_FragColor.rgb=roadAA/)
  assert.deepEqual(uniforms.uFastTexel.value.toArray(),[0,0])
  fit(true,388,830)
  assert.deepEqual(uniforms.uFastTexel.value.toArray(),[1/388,1/830])
  fit(true,1920,1080)
  assert.deepEqual(uniforms.uFastTexel.value.toArray(),[1/1920,1/1080])
  fit(false,1920,1080)
  assert.deepEqual(uniforms.uFastTexel.value.toArray(),[0,0])
  output.dispose()
})
