import {
  DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, type Group, type Scene,
} from 'three'

// These prototypes need only their final world matrices and optional tints.
// Walk cycles and storefront lettering use tile-local coordinates as seeds,
// so keep those two on their source tiles.
const shared = new Set([
  'Streetlight posts','Streetlight lenses','Signal gantries',
  'Street trees','Street shrubs','Rooftop beacons',
])

/** Join only the visible prefixes at a tile seam. No extra GPU object for
 * the common single-tile view. The original cells keep ownership of their
 * transforms and the prototypes keep ownership of geometry and material. */
class SeamBatch {
  readonly sources: InstancedMesh[] = []
  private output?: InstancedMesh
  private readonly last = new Float64Array(9*6)
  private previous = 0

  private allocate(scene:Scene, source:InstancedMesh, count:number) {
    this.dispose()
    const capacity = Math.max(32,2**Math.ceil(Math.log2(count)))
    const mesh = new InstancedMesh(source.geometry,source.material,capacity)
    mesh.name = 'Shared · '+source.name
    mesh.layers.enable(1)
    mesh.frustumCulled = false // StreetView already culled the individual instances.
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    if (source.instanceColor) {
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(DynamicDrawUsage)
    }
    scene.add(mesh)
    this.output = mesh
    return mesh
  }

  flush(scene:Scene) {
    const sources = this.sources
    if (sources.length < 2) {
      if (this.output) this.output.visible = false
      this.previous = sources.length
      return
    }
    const first = sources[0]
    let count=0, cast=false, changed=this.previous!==sources.length
    for (let j=0; j<sources.length; j++) {
      const item=sources[j], root=item.parent!
      count+=item.count
      cast ||= item.castShadow
      // Only the joined mesh participates in the camera and shadow passes.
      item.layers.mask = 0
      const i=6*j, prev=this.last
      if (prev[i]!==item.id || prev[i+1]!==item.instanceMatrix.version ||
          prev[i+2]!==item.count || prev[i+3]!==root.position.x ||
          prev[i+4]!==root.position.z || prev[i+5]!==root.scale.x) {
        changed = true
        prev[i]=item.id
        prev[i+1]=item.instanceMatrix.version
        prev[i+2]=item.count
        prev[i+3]=root.position.x
        prev[i+4]=root.position.z
        prev[i+5]=root.scale.x
      }
    }
    const out=this.output && this.output.instanceMatrix.count>=count ? this.output : this.allocate(scene,first,count)
    this.previous = sources.length
    out.geometry = first.geometry
    out.material = first.material
    out.customDepthMaterial = first.customDepthMaterial
    out.visible = true
    out.castShadow = cast
    out.count = count
    if (!changed) return

    const matrices=out.instanceMatrix.array
    let offset=0
    for (const item of sources) {
      const root=item.parent!, s=root.scale.x, x=root.position.x, z=root.position.z
      const end=offset+item.count
      matrices.set(item.instanceMatrix.array.subarray(0,item.count*16),offset*16)
      // Tile transforms are translation times diag(scale,1,scale). Preserve
      // vertical measurements and apply the same horizontal scale as roads.
      for (let i=offset*16;i<end*16;i+=16) {
        matrices[i]*=s
        matrices[i+2]*=s
        matrices[i+4]*=s
        matrices[i+6]*=s
        matrices[i+8]*=s
        matrices[i+10]*=s
        matrices[i+12]=x+matrices[i+12]*s
        matrices[i+14]=z+matrices[i+14]*s
      }
      if (out.instanceColor && item.instanceColor) {
        out.instanceColor.array.set(item.instanceColor.array.subarray(0,item.count*3),offset*3)
      }
      offset=end
    }
    for (const attr of [out.instanceMatrix,out.instanceColor]) {
      if (!attr) continue
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,attr.itemSize*count)
      attr.needsUpdate = true
    }
  }

  dispose() {
    this.output?.removeFromParent()
    this.output?.dispose()
    this.output=undefined
    this.previous=0
  }
}

export class StreetBatches {
  private readonly groups = new Map<string,SeamBatch>()

  collect(root:Group) {
    for (const item of root.children) {
      if (!(item instanceof InstancedMesh) || !shared.has(item.name) || !item.visible || !item.count) continue
      let group=this.groups.get(item.name)
      if (!group) this.groups.set(item.name,group=new SeamBatch())
      group.sources.push(item)
    }
  }

  flush(scene:Scene) {
    for (const group of this.groups.values()) {
      group.flush(scene)
      group.sources.length=0 // never retain a tile through the next streaming update
    }
  }

  dispose() {
    for (const group of this.groups.values()) group.dispose()
    this.groups.clear()
  }
}
