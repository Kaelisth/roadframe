export type Quality = 'high' | 'fast'

/** Keep post-processing attachments bounded even on 4K / high-DPI tablets.
 * HUD and instruments always use CSS pixels and retain their own resolution. */
export function pixelRatio(quality: Quality, width: number, height: number, device: number, scale: number, maxTexture: number) {
  width = Math.max(1,width)
  height = Math.max(1,height)
  const pixels = quality==='high' ? 4_194_304 : 1_638_400
  const native = Math.min(device || 1,quality==='high' ? 1.5 : 1.25,
    Math.sqrt(pixels/(width*height)),maxTexture/Math.max(width,height))
  // Small portrait viewports used to fall below 0.15 MP on the lowest
  // adaptive tier. Preserve a readable windscreen without supersampling
  // beyond either the requested DPR or the texture and memory ceilings.
  const floor=Math.min(native,Math.sqrt(327_680/(width*height)))
  return Math.max(1/Math.min(width,height),floor,native*scale)
}

const scales = [1,.86,.73,.62] as const

/** Driving load changes much faster than a GPU should resize its targets.
 * Downshift after a sustained slow window, recover on longer fast windows,
 * and ignore page suspension, shader compilation and isolated network hitches.
 */
export class ResolutionBudget {
  private tier = 0
  private idle = 0
  private samples = 0
  private seconds = 0
  private slow = 0
  private fast = 0
  private cooldown = 0

  get scale() { return scales[this.tier] }

  private change(next: number) {
    this.slow = this.fast = this.seconds = this.samples = this.idle = 0
    const moved = this.tier !== next
    this.tier = next
    if (moved) this.cooldown = 1.2
    return moved
  }
  reset() { this.cooldown = 0; this.change(0) }

  track(seconds: number, driving: boolean) {
    if (!(seconds > 0 && seconds < .35)) return false
    if (!driving) {
      this.samples = this.slow = this.seconds = this.fast = 0
      this.idle += seconds
      return this.tier > 0 && this.idle >= 1.9 && this.change(0)
    }
    this.idle = 0
    if (this.cooldown > 0) { this.cooldown -= seconds; return false }
    this.seconds += seconds
    if (seconds > 1/36) this.slow++
    if (seconds < 1/53) this.fast++
    this.samples++
    if (this.seconds < .95 || this.samples < 16) return false
    if (this.slow/this.samples > .57 && this.tier<scales.length-1) return this.change(this.tier+1)
    if (this.seconds < 2.8 && this.slow/this.samples < .15) return false
    if (this.fast/this.samples > .89 && this.tier>0) return this.change(this.tier-1)
    return this.change(this.tier)
  }
}
