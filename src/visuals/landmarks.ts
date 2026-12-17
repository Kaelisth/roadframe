import { Mesh, MeshDepthMaterial, RGBADepthPacking, type Scene } from 'three'
import { WORLD_SIZE, type LocalFrame } from '../core/geo'
import { landmarkSites, type LandmarkSite } from '../map/landmarkFootprints'
import { buildLandmark } from './landmarkModels'

/** One owner per visible monument. The short exit hysteresis avoids building
 * and destroying the same GPU mesh every frame at the edge of the city. */
export class Landmarks {
  private anchors: { site: LandmarkSite; x: number; z: number; scale: number }[] = []
  private readonly depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking })
  private active?: ReturnType<typeof buildLandmark>
  private activeSite?: LandmarkSite
  private night = 1
  private enabled = true
  private x = 0
  private z = 0
  private disposed = false

  constructor(private readonly scene: Scene, private readonly frame: LocalFrame) { this.rebase() }

  rebase() {
    const refScale = this.frame.tileSize(0)
    this.anchors = landmarkSites.map(site => ({
      site, ...this.frame.toLocal(site.lon, site.lat),
      // Horizontal metre compensation is identical to the surrounding tile.
      scale: refScale / (WORLD_SIZE * Math.cos(site.lat * Math.PI / 180)),
    }))
    const anchor = this.anchors.find(a => a.site === this.activeSite)
    if (this.active && anchor) {
      this.active.root.position.set(anchor.x, 0, anchor.z)
      this.active.root.scale.set(anchor.scale, 1, anchor.scale)
    }
  }

  setGrade(grade?:import('../map/grade').Grade) {
    const root=this.active?.root
    if(root)root.position.y=grade?.elevation(root.position.x,root.position.z)??0
  }
  setNightFactor(factor: number) {
    this.night = Math.min(1, Math.max(0, factor))
    this.active?.lighting(this.night)
  }

  setEnabled(enabled: boolean) {
    if (this.disposed || enabled === this.enabled) return
    this.enabled = enabled
    this.update(this.x, this.z)
  }

  update(x: number, z: number) {
    if (this.disposed) return
    this.x = x
    this.z = z
    const anchor = this.enabled && this.anchors.find(a => {
      const range = a.site === this.activeSite ? 1480 : 1400
      return (a.x - x) ** 2 + (a.z - z) ** 2 < range * range
    })
    const site = anchor ? anchor.site : undefined
    if (site === this.activeSite) return
    this.active?.dispose()
    this.active = undefined
    this.activeSite = site
    if (anchor) {
      this.active = buildLandmark(anchor.site)
      this.active.root.position.set(anchor.x, 0, anchor.z)
      this.active.root.scale.set(anchor.scale, 1, anchor.scale)
      this.active.root.traverse(part => {
        part.layers.enable(1)
        if (part instanceof Mesh) part.customDepthMaterial = this.depth
        part.castShadow = part.receiveShadow = true
      })
      this.active.lighting(this.night)
      this.scene.add(this.active.root)
    }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.depth.dispose()
    this.active?.dispose()
    this.active = undefined
    this.activeSite = undefined
    this.anchors = []
  }
}
