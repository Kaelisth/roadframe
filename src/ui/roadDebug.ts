import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, LineBasicMaterial,
  LineSegments, type Scene,
} from 'three'
import { forkEdges, forkOffset } from '../map/fork'
import { connected } from '../vehicle/roadConstraint'
import { exposed, pavedStrips } from '../vehicle/junction'
import type { RoadHit, RoadIndex } from '../map/roadIndex'
import { elevated } from '../map/eastRiver'
import { roadSurfaceY } from '../map/roadSurface'

const radius = 100
const maxSegments = 2048
const verticesPerSegment = 6
const centre = new Color('#48deea')
const limit = new Color('#ff9254')

/** Each nearby centerline segment and its two car-center limits share one draw. */
export class RoadDebug {
  private lines?: LineSegments<BufferGeometry, LineBasicMaterial>
  private plan?:{layer:number;axes:Path2D;edges:Path2D}
  private lastRevision = -1
  private lastX = Infinity
  private lastZ = Infinity

  constructor(
    private readonly scene: Scene,
    private readonly index: RoadIndex,
    private readonly halfCarWidth: number,
    private readonly mapLayer?: () => number,
  ) {}

  get enabled() { return !!(this.lines || this.plan) }

  setEnabled(enabled: boolean) {
    if (enabled === this.enabled) return
    if (!enabled) {
      this.dispose()
      return
    }

    if(this.mapLayer){
      this.plan={layer:this.mapLayer(),axes:new Path2D(),edges:new Path2D()}
      this.invalidate()
      return
    }
    const count = maxSegments * verticesPerSegment
    const positions = new BufferAttribute(new Float32Array(count * 3), 3)
    positions.setUsage(DynamicDrawUsage)
    const colors = new BufferAttribute(new Float32Array(count * 3),3)
    colors.setUsage(DynamicDrawUsage)
    const geometry = new BufferGeometry()
    geometry.setAttribute('position', positions)
    geometry.setAttribute('color', colors)
    geometry.setDrawRange(0, 0)
    this.lines = new LineSegments(geometry, new LineBasicMaterial({ vertexColors: true, depthWrite: false }))
    this.lines.name = 'Road corridor debug'
    this.lines.frustumCulled = false
    this.scene.add(this.lines)
    this.invalidate()
  }

  invalidate() { this.lastRevision = -1 }

  update(x: number, z: number,grade?:import('../map/grade').Grade) {
    if (!this.enabled) return
    const layer=this.mapLayer?.()
    if (this.plan?.layer===layer && this.lastRevision === this.index.revision && Math.hypot(x - this.lastX, z - this.lastZ) < 8) return
    this.lastX = x
    this.lastZ = z
    this.lastRevision = this.index.revision

    const nearby = this.index.query(x,z,radius+26)
      .filter(hit=>layer===undefined||hit.line.layer===layer)
      .sort((a,b)=>a.distance-b.distance).slice(0,maxSegments)
    const hits = pavedStrips(nearby)
    const half=this.halfCarWidth
    if(layer!==undefined){
      // In plan view a second deck would draw an imaginary wall across
      // the current street. Use the same exposed edges as the 3D overlay,
      // cached as paths in the floating frame. No WebGL or pixel reads.
      const axes=new Path2D(),edges=new Path2D()
      trace(hits,x,z,half,(_,a,b,c,d,color)=>{
        const path=color===centre?axes:edges
        path.moveTo(a,b)
        path.lineTo(c,d)
      })
      this.plan={layer,axes,edges}
      return
    }
    if(!this.lines)return
    const geometry = this.lines.geometry
    const positions = geometry.getAttribute('position') as BufferAttribute
    const colors = geometry.getAttribute('color') as BufferAttribute
    let vertex = 0
    function segment(hit:RoadHit,ax:number,az:number,bx:number,bz:number,color:Color){
      const dx=bx-ax,dz=bz-az
      if(dx*dx+dz*dz<1e-8)return
      const y=roadSurfaceY(hit.line.roadClass,hit.line.layer)+.044
      const cuts=new Set([0,1])
      grade?.breaks(ax,az,dx,dz,cuts)
      const t=[...cuts].sort((a,b)=>a-b)
      for(let i=1;i<t.length;i++){
        if(vertex+2>positions.count)return
        for(let j=i-1;j<=i;j++){
          const px=ax+dx*t[j],pz=az+dz*t[j]
          colors.setXYZ(vertex,color.r,color.g,color.b)
          positions.setXYZ(vertex++,px,y+(grade?.elevation(px,pz)??0)+elevated(hit.crossing,px,pz),pz)
        }
      }
    }
    trace(hits,x,z,half,segment)
    geometry.setDrawRange(0, vertex)
    if (vertex > 0) {
      positions.clearUpdateRanges()
      positions.addUpdateRange(0, vertex * 3)
      positions.needsUpdate = true
      colors.clearUpdateRanges()
      colors.addUpdateRange(0,vertex*3)
      colors.needsUpdate = true
    }
    this.lines.visible = vertex > 0
  }

  drawPlan(g:CanvasRenderingContext2D,zoom:number){
    if(!this.plan)return
    g.save()
    g.lineCap='round'
    g.lineJoin='round'
    for(const path of [this.plan.edges,this.plan.axes]){
      const edge=path===this.plan.edges
      if(!edge)g.setLineDash([1.7,1.25])
      g.lineWidth=(edge?3.5:2.8)/zoom
      g.strokeStyle='#101e2dbd'
      g.stroke(path)
      g.lineWidth=(edge?1.85:1.4)/zoom
      g.strokeStyle=edge?'#ff9254':'#53edfc'
      g.stroke(path)
    }
    g.restore()
  }

  show(visible:boolean) {
    if (this.lines) this.lines.visible=visible && this.lines.geometry.drawRange.count>0
  }

  dispose() {
    this.plan=undefined
    if (!this.lines) return
    this.lines.removeFromParent()
    this.lines.geometry.dispose()
    this.lines.material.dispose()
    this.lines = undefined
  }
}

type Stroke = (hit:RoadHit,ax:number,az:number,bx:number,bz:number,color:Color)=>void

function trace(hits:RoadHit[],x:number,z:number,half:number,segment:Stroke){
  const corners=new Map<string,{nx:number;nz:number}>()
  // Two uncovered kerbs meet at a re-entrant corner. The centre of the
  // car passes around that corner on a radius of half a vehicle width.
  function rounded(h:RoadHit,px:number,pz:number,nx:number,nz:number){
    const key=`${h.line.layer}/${Math.round(px*100)}/${Math.round(pz*100)}`
    const prev=corners.get(key)
    if(!prev){corners.set(key,{nx,nz});return}
    const sweep=Math.atan2(prev.nx*nz-prev.nz*nx,prev.nx*nx+prev.nz*nz)
    if(Math.abs(sweep)<.03||Math.abs(sweep)>3.08)return
    const a=Math.atan2(prev.nz,prev.nx),n=Math.ceil(Math.abs(sweep)/.24)
    let u=px-half*prev.nx,v=pz-half*prev.nz
    for(let i=1;i<=n;i++){
      const b=a+sweep*i/n,c=px-half*Math.cos(b),d=pz-half*Math.sin(b)
      segment(h,u,v,c,d,limit)
      u=c;v=d
    }
  }
  let onFork=false
  for(const hit of hits){
    if(hit.distance>radius)break
    const {ax,az,tx,tz,width,length}=hit
    const along=(x-ax)*tx+(z-az)*tz,across=(z-az)*tx-(x-ax)*tz
    const chord=Math.sqrt(Math.max(0,radius*radius-across*across))
    const from=Math.max(0,along-chord),to=Math.min(length,along+chord)
    if(to<=from)continue
    segment(hit,ax+tx*from,az+tz*from,ax+tx*to,az+tz*to,centre)
    if(hit.fork){
      const {x:u,z:v,k}=hit.fork
      if(!onFork)for(const edge of forkEdges){
        const inset=forkOffset(edge,-half/k)
        for(let j=1;j<inset.length;j++){
          const [a,b]=inset[j-1],[c,d]=inset[j]
          segment(hit,u+a*k,v+b*k,u+c*k,v+d*k,limit)
        }
      }
      onFork=true
      continue
    }
    const roads=hits.filter(q=>{
      if(hit===q)return false
      if(Math.abs(hit.distance-q.distance)>(width+q.width)*.5+(to-from)+q.length)return false
      return connected(hit,q,x,z,half,Infinity)
    })
    for(const sign of [-1,1]){
      const nx=-tz*sign,nz=tx*sign
      const u=ax+nx*width*.5,v=az+nz*width*.5
      exposed(hit,roads,u,v,tx,tz,nx,nz,from,to,(lo,hi)=>{
        if(hi-lo<.002)return
        const a=u+tx*lo,b=v+tz*lo,c=u+tx*hi,d=v+tz*hi
        segment(hit,a-nx*half,b-nz*half,c-nx*half,d-nz*half,limit)
        if(lo>from+.001)rounded(hit,a,b,nx,nz)
        if(hi<to-.001)rounded(hit,c,d,nx,nz)
      })
    }
  }
}
