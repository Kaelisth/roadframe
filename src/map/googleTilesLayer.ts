import { OrthographicCamera, Raycaster, Vector2, Vector3, type Object3D } from 'three'
import { TilesRenderer } from '3d-tiles-renderer/three'
import type { Tile } from '3d-tiles-renderer/core'
import type { PhotoLayer, PhotoOptions } from './google3dTiles'
import { googleTileRoot, GoogleTileSession } from './googleTileSession'
import { photoDecoders } from './photoDecoders'
import { photoFrame } from './photoFrame'
import { PhotoRoadMask } from './photoRoadMask'

type LoadedTile = Tile & { engineData?: { metadata?: { asset?: { copyright?: string } } } }
const streetSamples = [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]] as const
const groundBias = .38

/** Called only after a user applies a key. Preflight the credential before
 * creating GPU objects, GLTF decoders or asking the OSM layer to hide. */
export async function createPhotoLayer(options: PhotoOptions): Promise<PhotoLayer> {
  const { signal } = options
  const transport = new GoogleTileSession(options.key, signal)
  const root = await transport.read(googleTileRoot)
  if (signal.aborted || root instanceof ArrayBuffer) throw new Error('No current tileset')
  options.onProgress()
  const tiles = new TilesRenderer(googleTileRoot)
  const cleanup: Array<() => void> = []
  const disposeResources = () => {
    tiles.group.removeFromParent()
    try { tiles.dispose() }
    finally { for (const release of cleanup.splice(0).reverse()) release() }
  }
  try {
    const maskScale = new Vector2()
    const mask = new PhotoRoadMask(options.frame, options.stream, maskScale)
    cleanup.push(() => mask.dispose())
    cleanup.push(photoDecoders(tiles.manager, options.renderer))
    return startTraversal(options, transport, root, tiles, maskScale, mask, disposeResources)
  } catch (error) { disposeResources(); throw error }
}

function startTraversal(options: PhotoOptions, transport: GoogleTileSession, root: object, tiles: TilesRenderer,
  maskScale: Vector2, mask: PhotoRoadMask, disposeResources: () => void): PhotoLayer {
  const { signal, camera, renderer, scene, frame, onVisibility, onFailure } = options
  tiles.errorTarget = 12
  tiles.loadSiblings = false
  tiles.loadAncestors = false
  // Capturing a keyed Response.url in the loader would also make it possible
  // for library diagnostics to echo the token. Return parsed, unkeyed content.
  tiles.registerPlugin({ name: 'Roadframe Google session',
    async fetchData(url: string, request: RequestInit) {
      if (url === googleTileRoot) return root
      try {
        const body = await transport.read(url, request.signal)
        if (!request.signal?.aborted) options.onProgress()
        return body
      } catch {
        if (!signal.aborted && !request.signal?.aborted) onFailure()
        throw new DOMException('Tile work cancelled', 'AbortError')
      }
    },
  })
  const coverage = new Map<Object3D, string>()
  let coverageDirty = true, anchored = false, stopped = false
  let elevation = 0, targetElevation = 0, nextSample = 0, lastUpdate = 0
  const sampledHere = new Vector2(Infinity, Infinity)
  const ray = new Raycaster()
  ray.ray.direction.set(0, -1, 0)
  ray.far = 20000
  // At high-altitude destinations the perspective camera starts BELOW the data.
  // A short-lived narrow overhead view requests fine surface tiles from above.
  const probe = new OrthographicCamera(-64, 64, 64, -64, .1, 20000)
  probe.up.set(0, 0, -1)
  tiles.setCamera(camera)
  tiles.setCamera(probe)
  tiles.setResolution(probe, 256, 256)
  tiles.group.name = 'Photorealistic city'
  tiles.group.matrixAutoUpdate = false
  tiles.group.visible = false
  scene.add(tiles.group)

  const align = () => {
    photoFrame(frame, elevation + groundBias, tiles.group.matrix, maskScale)
    tiles.group.matrixWorldNeedsUpdate = true
    tiles.group.updateMatrixWorld(true)
  }
  const rebase = () => {
    align()
    sampledHere.set(Infinity, Infinity)
  }
  rebase()
  tiles.addEventListener('load-tileset', options.onProgress)
  tiles.addEventListener('load-model', ({ scene: model }) => {
    mask.apply(model)
    options.onProgress()
  })
  tiles.addEventListener('load-error', () => { if (!signal.aborted) queueMicrotask(onFailure) })
  tiles.addEventListener('tile-visibility-change', ({ scene: model, tile, visible }) => {
    // Globe overviews can briefly traverse the local frustum while fine tiles
    // download. Only urban-scale content may replace procedural buildings.
    const detailed = tile.geometricError <= 24
    model.visible = detailed
    if (visible && detailed) {
      coverage.set(model, (tile as LoadedTile).engineData?.metadata?.asset?.copyright ?? '')
    } else coverage.delete(model)
    coverageDirty = true
  })

  function streetElevation(car: Vector3): number | undefined {
    const heights: number[] = []
    for (const [dx, dz] of streetSamples) {
      ray.ray.origin.set((car.x + dx) / maskScale.x, 10000, (car.z + dz) / maskScale.y)
      let nearest = Infinity
      for (const model of coverage.keys()) {
        const hits = ray.intersectObject(model, true)
        if (hits.length) nearest = Math.min(nearest, hits[0].distance)
      }
      // Where surveyed relief exists the rendered deck already includes
      // elevation. Estimate only the difference of the vertical datums.
      const land=options.stream.grade?.elevation(car.x+dx,car.z+dz)??0
      if (Number.isFinite(nearest)) heights.push(elevation + groundBias + ray.ray.origin.y - nearest-land)
    }
    // A passing tree, canopy or traffic scan on one ray should not lift the
    // reference street. Negative ellipsoid heights (e.g. NYC) are valid.
    heights.sort((a, b) => a - b)
    return heights[Math.floor(heights.length * .25)]
  }
  let ready = false
  return {
    rebase,
    update(car) {
      if (stopped) return
      camera.updateMatrixWorld()
      if (!anchored) {
        probe.position.set(car.x, 9600, car.z)
        probe.lookAt(car.x, 0, car.z)
        probe.updateMatrixWorld()
      }
      tiles.setResolutionFromRenderer(camera, renderer)
      tiles.update()
      if (stopped) return
      mask.update(car.x, car.z)
      const time = performance.now()
      const moved = Math.hypot(sampledHere.x - car.x, sampledHere.y - car.z) >= 30
      if (coverage.size && time >= nextSample && (!anchored || moved)) {
        const height = streetElevation(car)
        // Retry until a street sample exists; eventually the coverage watchdog
        // restores procedural data if the provider has no usable local surface.
        if (height !== undefined) {
          targetElevation = height
          sampledHere.set(car.x, car.z)
          if (!anchored) {
            elevation = height
            align()
            anchored = true
            tiles.deleteCamera(probe)
          }
        }
        nextSample = time + (anchored ? 900 : 220)
      }
      // On a sloping street the real terrain changes while OSM roads stay
      // planar. Ease subsequent street-height corrections between samples.
      const dt = Math.min(.15, Math.max(0, (time - lastUpdate) / 1000))
      lastUpdate = time
      if (anchored && Math.abs(targetElevation - elevation) > .005) {
        elevation += (targetElevation - elevation) * (1 - Math.exp(-3 * dt))
        align()
      }
      const nextReady = anchored && coverage.size > 0
      tiles.group.visible = nextReady
      if (coverageDirty || ready !== nextReady) {
        ready = nextReady
        coverageDirty = false
        const credits = new Set<string>()
        if (ready) for (const line of coverage.values()) {
          for (const name of line.split(';')) if (name.trim()) credits.add(name.trim())
        }
        onVisibility(ready, [...credits].join('; '))
      }
    },
    dispose() {
      if (stopped) return
      stopped = true
      disposeResources()
      coverage.clear()
    },
  }
}
