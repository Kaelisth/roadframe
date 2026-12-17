import {
  BufferAttribute,DynamicDrawUsage,Frustum,Matrix4,type Mesh,type Camera,
} from 'three'
import type { HeadlandMesh } from '../map/terrainDecode'

type Patch={
  loX:number;loY:number;loZ:number;hiX:number;hiY:number;hiZ:number
  start:number;end:number;active:boolean
}

/** Conservative visibility for the irregular 41 km surveys. Each source
 * triangle belongs to exactly one patch. Patches own full triangle bounds,
 * not merely the area of their cells, including very long skyline faces.
 * One persistent GPU index allocation, one draw even on browsers without
 * WEBGL_multi_draw. The shared survey and its collision indices stay intact. */
export class TerrainView {
  private readonly bins:Patch[]=[]
  private readonly index:BufferAttribute
  private readonly ordered:Uint16Array|Uint32Array
  private readonly f=new Frustum()
  private readonly matrix=new Matrix4()
  constructor(data:HeadlandMesh,absolute:number) {
    const {indices,vertices:v}=data
    this.ordered=indices.slice()
    const groups=new Map<number,number>()
    const group=new Uint16Array(indices.length/3)
    // Sparse 192 m boxes along roads and a coarser belt for the horizon.
    for(let j=0;j<indices.length;j+=3){
      const k=indices[j]*3,x=v[k],z=v[k+2]
      const r=Math.max(Math.abs(x),Math.abs(z))
      const pitch=r<=4480?192:r<=7400?640:1664
      const cell=Math.floor(x/pitch)+512*Math.floor(z/pitch)+pitch*65536
      let i=groups.get(cell)
      if(i===undefined){
        i=this.bins.length
        groups.set(cell,i)
        this.bins.push({loX:Infinity,loY:Infinity,loZ:Infinity,hiX:-Infinity,hiY:-Infinity,hiZ:-Infinity,
          start:0,end:0,active:false})
      }
      const p=this.bins[i]
      group[j/3]=i
      p.end+=3
      for(let m=j;m<j+3;m++){
        const a=indices[m]*3
        p.loX=Math.min(p.loX,v[a]);p.hiX=Math.max(p.hiX,v[a])
        p.loY=Math.min(p.loY,v[a+1]);p.hiY=Math.max(p.hiY,v[a+1])
        p.loZ=Math.min(p.loZ,v[a+2]);p.hiZ=Math.max(p.hiZ,v[a+2])
      }
    }
    let start=0
    for(const p of this.bins){
      const count=p.end
      p.start=p.end=start
      start+=count
      p.loY-=.12
      // In the outer transition the driver can leave the surveyed region.
      // The vertex shader blends into the drivable apron in that case.
      // Enclose both absolute and morphed heights, for all possible focuses.
      if(Math.max(-p.loX,p.hiX,-p.loZ,p.hiZ)>=absolute){
        p.loY=Math.min(p.loY,-2050)
        p.hiY=Math.max(p.hiY,2050)
      }
    }
    for(let j=0;j<indices.length;j+=3){
      const p=this.bins[group[j/3]]
      this.ordered[p.end++]=indices[j]
      this.ordered[p.end++]=indices[j+1]
      this.ordered[p.end++]=indices[j+2]
    }
    this.index=new BufferAttribute(indices.slice(),1).setUsage(DynamicDrawUsage)
  }
  attach(mesh:Mesh){
    mesh.geometry.setIndex(this.index)
    mesh.geometry.setDrawRange(0,0)
  }
  prepare(mesh:Mesh,camera:Camera) {
    // The sky shader compresses projective Z past the city's far plane.
    // Only use the four lateral half-spaces of the actual render camera,
    // including wide, mirrored and cube face projections.
    this.matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld)
    this.f.setFromProjectionMatrix(this.matrix)
    let changed=false
    for(const p of this.bins){
      let visible=true
      for(let i=0;i<4;i++){
        const {normal:n,constant:c}=this.f.planes[i]
        if(n.x*(n.x>0?p.hiX:p.loX)+n.y*(n.y>0?p.hiY:p.loY)+n.z*(n.z>0?p.hiZ:p.loZ)+c< -1.2){
          visible=false;break
        }
      }
      if(p.active!==visible){changed=true;p.active=visible}
    }
    if(!changed)return
    const out=this.index.array
    let count=0,first=-1,end=0
    // Coalesce adjacent blocks before copying; no face-by-face allocation
    // or triangle sorting in a moving camera.
    const copy=()=>{
      if(first<0)return
      out.set(this.ordered.subarray(first,end),count)
      count+=end-first;first=-1
    }
    for(const p of this.bins){
      if(!p.active){copy();continue}
      if(first<0)first=p.start
      end=p.end
    }
    copy()
    mesh.geometry.setDrawRange(0,count)
    if(!count)return
    this.index.clearUpdateRanges()
    this.index.addUpdateRange(0,count)
    this.index.needsUpdate=true
  }
}
