import type { Camera, Scene, Vector3, WebGLRenderer } from 'three'
import type { LocalFrame } from '../core/geo'
import type { TileStream } from './stream'

export interface Google3dState {
  status: 'off' | 'loading' | 'ready' | 'unavailable'
  attribution: string
}

export type PhotoStream = Pick<TileStream, 'onCenterlines' | 'setBuildingsVisible' | 'grade'>

export interface PhotoLayer {
  update(car: Vector3): void
  rebase(): void
  dispose(): void
}

export interface PhotoOptions {
  scene: Scene
  camera: Camera
  renderer: WebGLRenderer
  frame: LocalFrame
  stream: PhotoStream
  key: string
  signal: AbortSignal
  onVisibility(ready: boolean, attribution: string): void
  onProgress(): void
  onFailure(): void
}

async function loadLayer(options: PhotoOptions): Promise<PhotoLayer> {
  // Keep tiles traversal, glTF/Draco and the mask out of the default driving bundle.
  const { createPhotoLayer } = await import('./googleTilesLayer')
  if (options.signal.aborted) throw new Error('Tile work cancelled')
  options.onProgress()
  return createPhotoLayer(options)
}

export class Google3dTiles {
  private key = ''
  private request?: AbortController
  private layer?: PhotoLayer
  private idleTimer?: ReturnType<typeof setTimeout>
  private coverageDeadline?: ReturnType<typeof setTimeout>
  private disposed = false
  private state: Google3dState = { status: 'off', attribution: '' }

  constructor(private readonly scene: Scene, private readonly camera: Camera, private readonly renderer: WebGLRenderer,
    private readonly frame: LocalFrame, private readonly stream: PhotoStream,
    private readonly onChange: (state: Google3dState) => void, private readonly load = loadLayer) {}

  private publish(status: Google3dState['status'], attribution = '') {
    if (this.state.status === status && this.state.attribution === attribution) return
    if ((this.state.status === 'ready') !== (status === 'ready')) this.stream.setBuildingsVisible(status !== 'ready')
    this.state = { status, attribution }
    this.onChange(this.state)
  }

  private clearTimers() {
    clearTimeout(this.idleTimer)
    clearTimeout(this.coverageDeadline)
  }

  private release() {
    this.clearTimers()
    this.request?.abort()
    this.request = undefined
    this.layer?.dispose()
    this.layer = undefined
    this.key = ''
  }

  async enable(input: string) {
    if (this.disposed) return
    this.release()
    this.key = input.trim()
    if (!this.key) { this.publish('unavailable'); return }
    const request = new AbortController()
    this.request = request
    const fail = () => {
      if (request !== this.request) return
      this.release()
      this.publish('unavailable')
    }
    const progress = () => {
      if (this.request !== request || this.state.status !== 'loading') return
      clearTimeout(this.idleTimer)
      this.idleTimer = setTimeout(fail, 25_000)
    }
    const waitForCoverage = () => {
      // Slow downloads/decodes can progress across many frames. Only actual
      // progress extends the idle timer, never this coverage period's deadline.
      this.coverageDeadline = setTimeout(fail, 90_000)
      progress()
    }
    this.publish('loading')
    waitForCoverage()
    try {
      const layer = await this.load({ scene: this.scene, camera: this.camera, renderer: this.renderer,
        frame: this.frame, stream: this.stream, key: this.key, signal: request.signal,
        onFailure: fail, onProgress: progress,
        onVisibility: (ready, attribution) => {
          if (request !== this.request) return
          const lostCoverage = !ready && this.state.status === 'ready'
          if (ready) this.clearTimers()
          this.publish(ready ? 'ready' : 'loading', ready ? attribution : '')
          if (lostCoverage) waitForCoverage()
        },
      })
      if (this.request === request) this.layer = layer
      else layer.dispose()
    } catch { fail() }
  }

  disable() {
    this.release()
    this.publish('off')
  }

  /** Start a fresh geographic session, dropping both old credits and data immediately. */
  teleport() { if (this.key) void this.enable(this.key) }
  rebase() { this.layer?.rebase() }
  update(car: Vector3) {
    if (!this.layer) return
    try { this.layer.update(car) }
    catch {
      this.release()
      this.publish('unavailable')
    }
  }
  dispose() { this.disposed = true; this.disable() }
}
