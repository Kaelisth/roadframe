import { CanvasTexture, LinearFilter, Mesh, Vector2, Vector3, type Material, type Object3D } from 'three'
import type { LocalFrame } from '../core/geo'
import type { CenterlineEvent } from './stream'
import type { PhotoStream } from './google3dTiles'

const resolution = 1536
const tileKey = ({ x, y }: { x: number; y: number }) => `${x}/${y}`

/** Photogrammetry is a continuous terrain-and-building mesh. Cut only that
 * mesh over the resident driving corridors so hills cannot overpaint asphalt. */
export class PhotoRoadMask {
  private readonly canvas = document.createElement('canvas')
  private readonly ctx: CanvasRenderingContext2D
  private readonly texture: CanvasTexture
  private readonly window = new Vector3()
  private readonly cells = new Map<string, Extract<CenterlineEvent, { type: 'load' }>>()
  private readonly unsubscribe: () => void
  private dirty = true
  private centerKey = ''

  constructor(private readonly frame: LocalFrame, stream: PhotoStream, private readonly scale: Vector2) {
    this.canvas.width = this.canvas.height = resolution
    const ctx = this.canvas.getContext('2d', { alpha: false })
    if (!ctx) throw new Error('No canvas for road coverage')
    this.ctx = ctx
    this.texture = new CanvasTexture(this.canvas)
    this.texture.flipY = false
    this.texture.generateMipmaps = false
    this.texture.minFilter = this.texture.magFilter = LinearFilter
    this.unsubscribe = stream.onCenterlines(event => {
      if (event.type === 'load') this.cells.set(tileKey(event.tile), event)
      else this.cells.delete(tileKey(event.tile))
      this.dirty = true
    })
  }

  update(x: number, z: number) {
    const center = this.frame.tileAt(x, z), size = this.frame.tileSize(center.z)
    const origin = this.frame.tilePosition(center)
    this.window.set(origin.x - size, origin.z - size, 1 / (size * 3))
    const key = tileKey(center)
    if (!this.dirty && key === this.centerKey) return
    this.dirty = false
    this.centerKey = key
    const { ctx } = this
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = 'black'
    ctx.fillRect(0, 0, resolution, resolution)
    const pixels = resolution * this.window.z
    ctx.strokeStyle = 'white'
    ctx.lineCap = ctx.lineJoin = 'round'
    for (const { tile, lines } of this.cells.values()) {
      const t = this.frame.tileTransform(tile)
      ctx.setTransform(pixels * t.scale, 0, 0, pixels * t.scale, (t.x - this.window.x) * pixels, (t.z - this.window.y) * pixels)
      for (const { width, points } of lines) {
        if (points.length < 4) continue
        // Include railings, the outer kerb and sidewalk; the remaining margin
        // covers one texel at low latitudes and antialiased mask edges.
        ctx.lineWidth = width + 6.4
        ctx.beginPath()
        ctx.moveTo(points[0], points[1])
        for (let p = 2; p < points.length; p += 2) ctx.lineTo(points[p], points[p + 1])
        ctx.stroke()
      }
    }
    this.texture.needsUpdate = true
  }

  apply(scene: Object3D) {
    const patched = new Set<Material>()
    scene.traverse(part => {
      if (!(part instanceof Mesh)) return
      const materials = Array.isArray(part.material) ? part.material : [part.material]
      for (const mat of materials as Material[]) {
        if (patched.has(mat)) continue
        patched.add(mat)
        mat.polygonOffset = true
        mat.polygonOffsetFactor = 1
        mat.polygonOffsetUnits = 1
        const original = mat.onBeforeCompile.bind(mat)
        mat.onBeforeCompile = (shader, renderer) => {
          original(shader, renderer)
          shader.uniforms.rfPhotoRoads = { value: this.texture }
          shader.uniforms.rfPhotoWindow = { value: this.window }
          shader.uniforms.rfPhotoScale = { value: this.scale }
          shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>
            uniform vec2 rfPhotoScale;
            varying vec2 rfPhotoXZ;`)
            .replace('#include <project_vertex>', `#include <project_vertex>
              vec4 photoWorld = modelMatrix * vec4(transformed, 1.0);
              rfPhotoXZ = photoWorld.xz * rfPhotoScale;
              vec2 correction = rfPhotoXZ - photoWorld.xz;
              mvPosition.xyz += mat3(viewMatrix) * vec3(correction.x, 0., correction.y);
              gl_Position = projectionMatrix * mvPosition;`)
          shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
            uniform sampler2D rfPhotoRoads;
            uniform vec3 rfPhotoWindow;
            varying vec2 rfPhotoXZ;`)
            .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
              vec2 roadUv = (rfPhotoXZ - rfPhotoWindow.xy) * rfPhotoWindow.z;
              if (all(greaterThanEqual(roadUv, vec2(0.))) && all(lessThanEqual(roadUv, vec2(1.)))
                && texture2D(rfPhotoRoads, roadUv).r > .28) discard;`)
        }
        mat.customProgramCacheKey = () => 'roadframe-photo-mask-v1'
        mat.needsUpdate = true
      }
    })
  }

  dispose() {
    this.unsubscribe()
    this.cells.clear()
    this.texture.dispose()
    this.canvas.width = this.canvas.height = 0
  }
}
