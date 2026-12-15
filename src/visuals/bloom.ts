import { ShaderMaterial, Vector2, type WebGLRenderer, type WebGLRenderTarget } from 'three'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import type { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'

/** Keep Three's high-pass, five bloom bands, tint composite and final blend.
 * Blur in two dimensions as we reduce each band. This saves five framebuffer
 * switches, an intermediate texture per band and a full read of its pixels. */
export class StreetBloom extends UnrealBloomPass {
  // r180's TypeScript declaration still names the quad fsQuad.
  declare private readonly _fsQuad: FullScreenQuad
  private readonly reduce = new ShaderMaterial({
    name:'Bloom · downsample',
    uniforms:{ sourceMap:{value:null}, delta:{value:new Vector2()}, finest:{value:false} },
    vertexShader: this.compositeMaterial.vertexShader,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      uniform sampler2D sourceMap;
      uniform vec2 delta;
      uniform bool finest;
      vec3 sampleAt(vec2 offset) {
        return texture2D(sourceMap,vUv+offset).rgb;
      }
      vec3 corners(vec2 d) {
        return sampleAt(d) + sampleAt(-d) +
               sampleAt(vec2(d.x,-d.y)) + sampleAt(vec2(-d.x,d.y));
      }
      void main() {
        vec3 centre = sampleAt(vec2(0.));
        vec2 x = vec2(delta.x,0.), y = vec2(0.,delta.y);
        vec3 sides = sampleAt(x)+sampleAt(-x)+sampleAt(y)+sampleAt(-y);
        vec3 outer = corners(delta);
        vec3 light;
        if (finest) {
          // Gaussian radius 3. Each off-centre bilinear tap interpolates
          // coefficients one and two. The 3x3 product covers all 25 texels.
          const float c = .22254894;
          const float s = (1.-c)*.5;
          light = c*c*centre + c*s*sides + s*s*outer;
        } else {
          // A normalized 13-tap tent with overlapping footprints prevents
          // a one-pixel brake light from blinking during reduction.
          light = .125*(centre+corners(delta*.5)) + .0625*sides + .03125*outer;
        }
        gl_FragColor = vec4(light,1.);
      }`,
    depthWrite:false, depthTest:false,
  })

  override render(renderer:WebGLRenderer, write:WebGLRenderTarget, read:WebGLRenderTarget, dt:number, mask:boolean) {
    if (mask || this.renderToScreen) return super.render(renderer,write,read,dt,mask)
    const quad = this._fsQuad
    const autoClear = renderer.autoClear
    try {
      renderer.autoClear = false
      const extract = this.materialHighPassFilter
      extract.uniforms.tDiffuse.value = read.texture
      extract.uniforms.luminosityThreshold.value = this.threshold
      quad.material = extract
      renderer.setRenderTarget(this.renderTargetBright)
      quad.render(renderer)

      let input = this.renderTargetBright
      const u = this.reduce.uniforms
      quad.material = this.reduce
      for (let i=0;i<this.nMips;i++) {
        const target = this.renderTargetsVertical[i]
        u.sourceMap.value = input.texture
        u.finest.value = i===0
        const radius = i===0 ? 1.45843 : 1.6*(i+1)
        u.delta.value.set(radius/target.width,radius/target.height)
        this.reduce.uniformsNeedUpdate = true
        renderer.setRenderTarget(target)
        quad.render(renderer)
        input = target
      }

      const composite = this.compositeMaterial
      composite.uniforms.bloomStrength.value = this.strength
      composite.uniforms.bloomRadius.value = this.radius
      composite.uniforms.bloomTintColors.value = this.bloomTintColors
      quad.material = composite
      renderer.setRenderTarget(this.renderTargetsHorizontal[0])
      quad.render(renderer)

      this.blendMaterial.uniforms.tDiffuse.value = this.renderTargetsHorizontal[0].texture
      quad.material = this.blendMaterial
      renderer.setRenderTarget(read)
      quad.render(renderer)
    } finally {
      renderer.autoClear = autoClear
    }
  }

  override dispose() {
    // Three r180 releases its blend and blur materials, leaving the extractor to us.
    this.materialHighPassFilter.dispose()
    this.reduce.dispose()
    super.dispose()
  }
}
