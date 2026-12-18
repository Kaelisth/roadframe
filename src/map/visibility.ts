import { BufferAttribute, DynamicDrawUsage, InstancedMesh, type BufferGeometry, type Group, type PerspectiveCamera, Vector3 } from 'three'
import type { MeshData } from './types'

const rangeForShadows = 115

/** The secondary wet-road camera shares the same XZ frustum. A small overscan
 * keeps a margin for head bob, reflections, and fast turns between updates. */
export class StreetView {
  buildingRange=470
  private readonly direction = new Vector3()
  private readonly last = new Vector3(Infinity, Infinity, Infinity)
  private forwardX = 0
  private forwardZ = 0
  private slope = 0
  private range = 0
  private wide = false
  private elevated = false
  private sightHeight = 0
  private optics = 1
  private localX = 0
  private localZ = 0
  private localScale = 1
  private lastAspect = 0
  private lastFov = 0
  private pitch = 0
  private roll = 0

  invalidate() { this.last.x = Infinity }

  update(camera: PerspectiveCamera, fog: number,height=camera.position.y) {
    camera.getWorldDirection(this.direction)
    const horizontal = Math.hypot(this.direction.x, this.direction.z)
    const dx = this.direction.x / (horizontal || 1), dz = this.direction.z / (horizontal || 1)
    const range = Math.max(90, Math.min(camera.far, 2.25 / fog))
    const elevated = height > 1150
    if (camera.position.distanceToSquared(this.last) < 36 && dx*this.forwardX+dz*this.forwardZ > .999 &&
        Math.abs(camera.fov-this.lastFov) < 2 && camera.aspect === this.lastAspect &&
        this.range === range && Math.abs(this.direction.y-this.pitch)<.025 && Math.abs(camera.matrixWorld.elements[1]-this.roll)<.023 && elevated === this.elevated) return false
    this.pitch = this.direction.y
    this.roll = camera.matrixWorld.elements[1]
    this.last.copy(camera.position)
    this.lastAspect = camera.aspect
    this.lastFov = camera.fov
    this.forwardX = dx
    this.forwardZ = dz
    this.range = range
    this.elevated = elevated
    const half = Math.tan(camera.fov * Math.PI / 360)
    this.sightHeight = Math.max(0,height)
    this.optics = Math.max(.72,Math.min(1.78,.54/half))
    const depth = horizontal - half * Math.abs(this.direction.y)
    // The X/Z projection of a horizontal frustum does not widen when
    // crossing a bridge. Keep the full circle only when looking steeply
    // up or down or when the camera is rolled (e.g. tilted photo shots).
    this.wide = depth < .25 || Math.abs(this.roll) > .05
    this.slope = half * camera.aspect / Math.max(.25,depth) * 1.17 + .1
    return true
  }

  inTile(root: Group) {
    this.localScale = root.scale.x
    this.localX = (this.last.x-root.position.x)/this.localScale
    this.localZ = (this.last.z-root.position.z)/this.localScale
  }

  touchesLightVolume(size: number) {
    const x = Math.max(0,-this.localX,this.localX-size)
    const z = Math.max(0,-this.localZ,this.localZ-size)
    return x*x+z*z < rangeForShadows**2
  }

  /** A slant range matters from above, especially for signs and people.
   * Use optical size, so telephoto photographs keep the extra detail.
   * Do not remove local shadow casters or the full-window inspection rig. */
  fixture(x:number,z:number,pad:number,limit:number,shadow:boolean){
    if(this.elevated)return true
    if(this.sightHeight>38 && Number.isFinite(limit)){
      const range=limit*Math.max(1,this.optics)+pad
      const dx=(x-this.localX)*this.localScale,dz=(z-this.localZ)*this.localScale
      if(dx*dx+dz*dz+this.sightHeight**2>range*range)return false
    }
    return this.includes(x,z,pad,limit,shadow)
  }

  includes(x: number, z: number, radius: number, maxDistance = Infinity, shadow = true) {
    if (this.elevated) return true
    const dx = (x-this.localX)*this.localScale, dz = (z-this.localZ)*this.localScale
    const limit = Math.min(maxDistance, this.range) + radius + 12
    if (dx*dx + dz*dz > limit*limit) return false
    if (this.wide || (shadow && dx*dx+dz*dz < (rangeForShadows + radius)**2)) return true
    const pad = radius + 14
    const forward = dx*this.forwardX + dz*this.forwardZ
    if (forward < -pad) return false
    return Math.abs(dx*this.forwardZ-dz*this.forwardX) <= (forward+pad)*this.slope + pad
  }
}

/** A tile retains one draw per material. Rebuild only the compacted index
 * prefix when the set of visible blocks changes. GPU vertex buffers stay put. */
export class BlockWindow {
  private readonly visible: Uint8Array
  private readonly index: BufferAttribute
  private initialized = false
  private readonly shadow: boolean

  constructor(private readonly geometry: BufferGeometry, private readonly source: Uint32Array, private readonly bounds: Float32Array, cast = true) {
    this.shadow = cast
    this.visible = new Uint8Array(bounds.length / 6)
    this.index = new BufferAttribute(new Uint32Array(source.length), 1).setUsage(DynamicDrawUsage)
    this.geometry.setIndex(this.index)
  }

  update(view: StreetView) {
    const b = this.bounds
    let changed = !this.initialized
    for (let i = 0; i < b.length; i += 6) {
      const active = Number(view.includes((b[i]+b[i+2])*.5, (b[i+1]+b[i+3])*.5,
        .5 * Math.hypot(b[i+2]-b[i],b[i+3]-b[i+1]), this.shadow ? view.buildingRange : Infinity, this.shadow))
      changed ||= this.visible[i/6] !== active
      this.visible[i/6] = active
    }
    if (!changed) return
    this.initialized = true
    let count = 0
    for (let i = 0; i < b.length; i += 6) {
      if (!this.visible[i/6]) continue
      const start = b[i+4], length = b[i+5]
      this.index.array.set(this.source.subarray(start,start+length), count)
      count += length
    }
    this.geometry.setDrawRange(0, count)
    if (count) upload(this.index, count)
  }
}

function upload(attribute: BufferAttribute, count: number) {
  attribute.clearUpdateRanges()
  attribute.addUpdateRange(0, count)
  attribute.needsUpdate = true
}

class InstanceWindow {
  private readonly matrices: Float32Array
  private readonly colors?: Float32Array
  private readonly visible: Uint8Array
  private readonly distance: number

  constructor(private readonly mesh: InstancedMesh) {
    this.matrices = new Float32Array(mesh.instanceMatrix.array)
    if (mesh.instanceColor) this.colors = new Float32Array(mesh.instanceColor.array)
    this.visible = new Uint8Array(mesh.count).fill(1)
    this.distance = mesh.name === 'Pedestrians' ? 94 :
      mesh.name === 'Signal gantries' ? 217 : mesh.name === 'Street shrubs' ? 210 : mesh.name === 'Street trees' ? 340 : Infinity
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.instanceColor?.setUsage(DynamicDrawUsage)
  }

  update(view: StreetView) {
    const { mesh, matrices, colors } = this
    let changed = false
    let count = 0
    for (let i = 0; i < this.visible.length; i++) {
      const from = 16*i
      const active = Number(view.fixture(matrices[from+12], matrices[from+14], mesh.name === 'Pedestrians' ? 19 : 7, this.distance, mesh.castShadow))
      changed ||= this.visible[i] !== active
      this.visible[i] = active
      if (!active) continue
      if (changed) {
        mesh.instanceMatrix.array.set(matrices.subarray(from,from+16),16*count)
        if (colors && mesh.instanceColor) mesh.instanceColor.array.set(colors.subarray(i*3,i*3+3),count*3)
      }
      count++
    }
    mesh.count = count
    if (count && changed) {
      upload(mesh.instanceMatrix,16*count)
      if (mesh.instanceColor) upload(mesh.instanceColor,3*count)
    }
  }
}

export class TileVisibility {
  constructor(private readonly side: number) {}
  private readonly batches: (BlockWindow | InstanceWindow)[] = []

  index(geometry: BufferGeometry, data: MeshData, cast: boolean) {
    if (data.blocks) this.batches.push(new BlockWindow(geometry, data.indices, data.blocks, cast))
    else geometry.setIndex(new BufferAttribute(data.indices, 1))
  }

  furniture(root: Group) {
    for (const child of root.children) {
      if (child instanceof InstancedMesh) this.batches.push(new InstanceWindow(child))
    }
  }

  update(view: StreetView, root: Group) {
    view.inTile(root)
    const near = view.touchesLightVolume(this.side)
    for (const child of root.children) {
      child.castShadow = near && (child.name === 'buildings' || child.name === 'Street trees' || child.name === 'Streetlight posts' || child.name === 'Signal gantries')
    }
    for (const batch of this.batches) batch.update(view)
    // Three still submits a zero-count indexed mesh. Mask empty batches
    // instead of overriding source/quality toggles on object.visible.
    for (const object of root.children) {
      if (object instanceof InstancedMesh) object.layers.mask = object.count ? 3 : 0
      else if ('geometry' in object) {
        const active = (object.geometry as BufferGeometry).drawRange.count !== 0
        // Preserve the surface bit installed by TileStream. Auxiliary
        // rear and bend cameras see layer 2; wet reflection cameras
        // use layer 1 alone so a road can never reflect itself.
        object.layers.mask = active ? (object.name === 'buildings' ? 3 : 5) : 0
      }
    }
  }
}
