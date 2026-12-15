import type { CameraRig } from './cameraRig'

/** Direct manipulation is confined to the empty drive canvas. The HUD owns
 * separate pointers, so two pedals, steering and an orbit cannot steal focus. */
export class OrbitInput {
  private readonly events = new AbortController()
  private pointer?: number
  private lastX = 0
  private lastY = 0

  constructor(private canvas: HTMLCanvasElement, private rig: CameraRig) {
    const signal = this.events.signal
    canvas.addEventListener('pointerdown', e => {
      if (this.pointer !== undefined || !rig.canOrbit || e.button !== 0) return
      this.pointer = e.pointerId
      this.lastX = e.clientX
      this.lastY = e.clientY
      canvas.setPointerCapture(e.pointerId)
      canvas.dataset.orbit = 'held'
    }, {signal})
    canvas.addEventListener('pointermove', e => {
      if (e.pointerId !== this.pointer || !rig.canOrbit) return
      const step = 5.2 / Math.max(400,Math.min(1260,canvas.clientWidth))
      rig.orbit((this.lastX - e.clientX) * step, (e.clientY - this.lastY)*step)
      this.lastX = e.clientX
      this.lastY = e.clientY
    }, {signal})
    for (const event of ['pointerup','pointercancel','lostpointercapture'] as const) {
      canvas.addEventListener(event, e => {
        if (e.pointerId === this.pointer) this.release()
      },{signal})
    }
    canvas.addEventListener('dblclick', () => rig.resetOrbit(), {signal})
    window.addEventListener('blur', () => this.release(), {signal})
  }
  update() {
    if (!this.rig.canOrbit) this.release()
    const status = this.rig.canOrbit ? this.pointer == null ? 'ready' : 'held' : undefined
    if (this.canvas.dataset.orbit === status) return
    if (status) this.canvas.dataset.orbit = status
    else delete this.canvas.dataset.orbit
  }
  release() {
    const id = this.pointer
    if (id === undefined) return
    this.pointer = undefined
    if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id)
  }
  dispose() {
    this.release()
    delete this.canvas.dataset.orbit
    this.events.abort()
  }
}
