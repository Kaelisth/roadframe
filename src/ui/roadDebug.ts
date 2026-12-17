import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, LineBasicMaterial,
  LineSegments, type Scene,
} from 'three'
import type { RoadIndex } from '../map/roadIndex'
import { elevated } from '../map/eastRiver'
import { roadSurfaceY } from '../map/roadSurface'

const radius = 100
const maxSegments = 2048
const verticesPerSegment = 6

/** Each nearby centerline segment and its two car-center limits share one draw. */
export class RoadDebug {
  private lines?: LineSegments<BufferGeometry, LineBasicMaterial>
  private lastRevision = -1
  private lastX = Infinity
  private lastZ = Infinity

  constructor(
    private readonly scene: Scene,
    private readonly index: RoadIndex,
    private readonly halfCarWidth: number,
  ) {}

  get enabled() { return this.lines !== undefined }

  setEnabled(enabled: boolean) {
    if (enabled === this.enabled) return
    if (!enabled) {
      this.dispose()
      return
    }

    const count = maxSegments * verticesPerSegment
    const positions = new BufferAttribute(new Float32Array(count * 3), 3)
    positions.setUsage(DynamicDrawUsage)
    const colors = new Float32Array(count * 3)
    const center = new Color('#48deea')
    const edge = new Color('#ff9254')
    for (let i = 0; i < count; i++) {
      const color = i % verticesPerSegment < 2 ? center : edge
      color.toArray(colors, i * 3)
    }
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', positions)
    geometry.setAttribute('color', new BufferAttribute(colors, 3))
    geometry.setDrawRange(0, 0)
    this.lines = new LineSegments(geometry, new LineBasicMaterial({ vertexColors: true, depthWrite: false }))
    this.lines.name = 'Road corridor debug'
    this.lines.frustumCulled = false
    this.scene.add(this.lines)
    this.invalidate()
  }

  invalidate() { this.lastRevision = -1 }

  update(x: number, z: number,grade?:import('../map/grade').Grade) {
    if (!this.lines) return
    if (this.lastRevision === this.index.revision && Math.hypot(x - this.lastX, z - this.lastZ) < 8) return
    this.lastX = x
    this.lastZ = z
    this.lastRevision = this.index.revision

    const hits = this.index.query(x, z, radius)
    if (hits.length > maxSegments) hits.sort((a, b) => a.distance - b.distance)
    const geometry = this.lines.geometry
    const positions = geometry.getAttribute('position') as BufferAttribute
    let vertex = 0
    next:for (const hit of hits) {
      if (vertex >= maxSegments * verticesPerSegment) break
      const ax = x - hit.ax
      const az = z - hit.az
      const along = ax * hit.tx + az * hit.tz
      const across = az * hit.tx - ax * hit.tz
      const chord = Math.sqrt(Math.max(0, radius * radius - across * across))
      // Trim even very long lines to the local inspection area.
      const from = Math.max(0, along - chord)
      const to = Math.min(Math.hypot(hit.bx - hit.ax, hit.bz - hit.az), along + chord)
      if (to <= from) continue
      const half = Math.max(0, hit.width / 2 - this.halfCarWidth)
      const y = roadSurfaceY(hit.line.roadClass, hit.line.layer) + 0.022
      const a=hit.ax+hit.tx*from,b=hit.az+hit.tz*from,dx=hit.tx*(to-from),dz=hit.tz*(to-from)
      const cuts=new Set([0,1])
      const offsets=[0,half,-half]
      if(grade)for(const off of offsets) grade.breaks(a-hit.tz*off,b+hit.tx*off,dx,dz,cuts)
      const t=[...cuts].sort((a,b)=>a-b)
      for(let i=1;i<t.length;i++){
        if(vertex>=maxSegments*verticesPerSegment)break next
        for (const off of offsets)for (let j=i-1;j<=i;j++) {
          const px=a-hit.tz*off+dx*t[j],pz=b+hit.tx*off+dz*t[j]
          positions.setXYZ(vertex++,px,y+(grade?.elevation(px,pz)??0)+elevated(hit.crossing,px,pz),pz)
        }
      }
    }

    geometry.setDrawRange(0, vertex)
    if (vertex > 0) {
      positions.clearUpdateRanges()
      positions.addUpdateRange(0, vertex * 3)
      positions.needsUpdate = true
    }
    this.lines.visible = vertex > 0
  }

  show(visible:boolean) {
    if (this.lines) this.lines.visible=visible && this.lines.geometry.drawRange.count>0
  }

  dispose() {
    if (!this.lines) return
    this.lines.removeFromParent()
    this.lines.geometry.dispose()
    this.lines.material.dispose()
    this.lines = undefined
  }
}
