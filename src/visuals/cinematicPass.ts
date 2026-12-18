import { contactShade } from './contactShade'
import { UnsignedByteType, type PerspectiveCamera, type ShaderMaterial, type Texture, type WebGLRenderTarget } from 'three'
import type { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import type { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import type { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js'

/** A single NaN or half-float overflow can black out the entire image after
 * five bloom levels. Sanitize during extraction, before the first
 * convolution. No extra render target, fullscreen pass or GPU readback. */
export function protectHighlights(bloom: UnrealBloomPass) {
  const extractor = bloom.materialHighPassFilter
  extractor.fragmentShader = extractor.fragmentShader.replace('float v = luminance(', `
    if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.);
    texel = clamp(texel, 0., 256.);
    float v = luminance(`)
}

const filmShader = {
  name: 'Roadframe cinematic',
  uniforms: { tDiffuse: { value: null }, uMotion: { value: 0 } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uMotion;
    varying vec2 vUv;
    void main() {
      vec2 radial = vUv - vec2(.5, .49);
      float radius = length(radial);
      vec4 color = texture2D(tDiffuse, vUv);
      if (uMotion > 0.0 && radius > .25) {
        vec2 span = radial * (.014 * uMotion * smoothstep(.25, .66, radius));
        color.rgb = .50 * color.rgb
                  + .30 * texture2D(tDiffuse, vUv - .5 * span).rgb
                  + .20 * texture2D(tDiffuse, vUv - span).rgb;
      }
      float light = dot(color.rgb, vec3(.2126, .7152, .0722));
      float contrast = 1.0 + .042 * (light - .18) / (light + .18);
      float vignette = 1.0 - .075 * smoothstep(.31, .71, radius);
      gl_FragColor = vec4(color.rgb * contrast * vignette, 1.);
    }`,
}

/** Three r180's SMAA edge and blend weights are normalized masks. Using RGBA8
 * here halves their memory and also keeps High usable on LDR-only WebGL 2. */
class CitySMAAPass extends SMAAPass {
  // r180 stores these handles under underscored names; its .d.ts still lists the former names.
  declare private readonly _edgesRT: WebGLRenderTarget
  declare private readonly _weightsRT: WebGLRenderTarget
  declare readonly _materialBlend: ShaderMaterial
  declare private readonly _areaTexture: Texture
  declare private readonly _searchTexture: Texture

  constructor() {
    super()
    this._edgesRT.texture.type = UnsignedByteType
    this._weightsRT.texture.type = UnsignedByteType
  }

  override setSize(width: number, height: number) {
    super.setSize(Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height)))
  }

  override dispose() {
    // A fast toggle can retire this pass before its two embedded LUT images decode.
    this._areaTexture.image.onload = null
    this._searchTexture.image.onload = null
    super.dispose()
  }
}

/** Optional passes run in linear light, before the composer's final ACES/sRGB output. */
export class CinematicPost {
  private active?: { smaa: CitySMAAPass; grade: ShaderPass; contact?: ReturnType<typeof contactShade> }

  constructor(private readonly composer: EffectComposer, private readonly output: OutputPass,
    private readonly camera?: PerspectiveCamera) {
    // Output writes straight to the canvas. Keeping read/write stable lets us
    // free the unused ping-pong attachment when the two optional passes leave.
    output.needsSwap = false
  }

  setActive(enabled: boolean) {
    if (enabled === !!this.active) return
    if (!enabled) {
      this.dispose()
      this.composer.writeBuffer.dispose()
      return
    }
    const smaa = new CitySMAAPass()
    const grade = new ShaderPass(filmShader)
    grade.material.depthTest = grade.material.depthWrite = false
    const at = this.composer.passes.indexOf(this.output)
    this.composer.insertPass(smaa, at)
    this.composer.insertPass(grade, at + 1)
    const contact = this.camera && contactShade(this.composer.readBuffer,smaa._materialBlend,this.camera)
    this.active = { smaa, grade, contact }
  }

  get coach(){return this.active?.contact?.coach}

  setGlass(seconds:number,side:number,speed:number) {
    const contact=this.active?.contact
    contact?.glass.value.set(seconds,side,Math.min(1,Math.abs(speed)/33))
    return !!contact
  }
  setFocus(metres:number,aperture:number) {
    const contact=this.active?.contact
    if(!contact) return
    contact.focus.value=Math.max(.75,metres)
    contact.aperture.value=Math.max(0,Math.min(1,aperture/100))
  }

  setSpeed(metresPerSecond: number) {
    if (!this.active) return
    const t = Math.max(0, Math.min(1, (Math.abs(metresPerSecond) * 3.6 - 45) / 75))
    this.active.grade.uniforms.uMotion.value = t * t * (3 - 2 * t)
    if (this.active.contact) this.active.contact.strength.value = 1-.24*t
  }

  dispose() {
    if (!this.active) return
    const { smaa, grade, contact } = this.active
    contact?.dispose()
    this.composer.removePass(smaa)
    this.composer.removePass(grade)
    smaa.dispose()
    grade.dispose()
    this.active = undefined
  }
}
