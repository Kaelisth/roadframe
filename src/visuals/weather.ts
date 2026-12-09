import {
  BufferGeometry, Float32BufferAttribute, LineBasicMaterial, LineSegments, Vector3, type Scene,
} from 'three'
import type { Quality } from './quality'

const volume = new Vector3(46, 31, 46)
const particles = { high: 768, fast: 288 } as const
const wrap = (n: number, span: number) => ((n % span) + span) % span

/** A single draw of alpha-blended streaks. Static seed buffers never leave
 * the GPU while the wind, fall and camera movement advance a bounded phase. */
export class RainField {
  readonly streaks: LineSegments<BufferGeometry, LineBasicMaterial>
  private readonly phase = new Vector3()
  private readonly previous = new Vector3()
  private anchored = false

  constructor(scene: Scene) {
    const geometry = new BufferGeometry()
    const positions = new Float32Array(particles.high * 6)
    const tips = new Float32Array(particles.high * 2)
    let seed = 0x3b529
    const sample = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed / 4294967296
    }
    for (let i = 0; i < particles.high; i++) {
      const j = i * 6
      positions[j] = positions[j + 3] = sample() * volume.x
      positions[j + 1] = positions[j + 4] = sample() * volume.y
      positions[j + 2] = positions[j + 5] = sample() * volume.z
      tips[i * 2 + 1] = .35 + sample() * .52
    }
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
    geometry.setAttribute('streakTip', new Float32BufferAttribute(tips, 1))
    const material = new LineBasicMaterial({
      color: 0xa8b7c7, transparent: true, opacity: .38, depthWrite: false,
    })
    material.onBeforeCompile = shader => {
      shader.uniforms.uRainPhase = { value: this.phase }
      shader.uniforms.uRainVolume = { value: volume }
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          uniform vec3 uRainPhase, uRainVolume;
          attribute float streakTip;
          varying float vRainOpacity;`)
        .replace('#include <begin_vertex>', `
          vec3 drop = mod(position + uRainPhase, uRainVolume) - uRainVolume * .5;
          vec3 edge = abs(drop) / (.5 * uRainVolume);
          float fade = 1.0 - smoothstep(.71, 1.0, max(max(edge.x, edge.y), edge.z));
          vRainOpacity = fade * smoothstep(.6, 2.4, length(drop));
          vec3 transformed = drop + vec3(-.14, 1., -.08) * streakTip;`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vRainOpacity;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vRainOpacity;')
    }
    this.streaks = new LineSegments(geometry, material)
    this.streaks.name = 'Local rain'
    this.streaks.visible = false
    this.streaks.frustumCulled = false
    this.setQuality('high')
    scene.add(this.streaks)
  }

  setEnabled(enabled: boolean) {
    if (enabled !== this.streaks.visible) this.anchored = false
    this.streaks.visible = enabled
  }

  setQuality(quality: Quality) {
    this.streaks.geometry.setDrawRange(0, particles[quality] * 2)
  }

  update(dt: number, eye: Vector3) {
    if (!this.streaks.visible) return
    if (!this.anchored) {
      this.previous.copy(eye)
      this.anchored = true
    }
    const step = Math.min(.1, Math.max(0, dt))
    this.phase.set(
      wrap(this.phase.x + 2.1 * step - (eye.x - this.previous.x), volume.x),
      wrap(this.phase.y - 15 * step - (eye.y - this.previous.y), volume.y),
      wrap(this.phase.z + 1.2 * step - (eye.z - this.previous.z), volume.z),
    )
    this.previous.copy(eye)
    this.streaks.position.copy(eye)
  }

  shift(dx: number, dz: number) {
    this.previous.x += dx
    this.previous.z += dz
    this.streaks.position.x += dx
    this.streaks.position.z += dz
  }

  dispose() {
    this.streaks.removeFromParent()
    this.streaks.geometry.dispose()
    this.streaks.material.dispose()
  }
}
