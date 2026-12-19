import type { MeshData } from '../map/types'
import type { TileBuilder } from './geometry'

/** Reconcile the two north-facing cornices with the Route 3 parapet.
 * Taper only the street side, leaving the adjoining rear lots and all
 * elevations unchanged. The exact same survey correction is applied to
 * plan outlines, the plain fallback and UV-mapped facade vertices. */
export function adjustCornice(id:number,phase:number){
  const amount=id===303&&phase===1054?2.03:id===286&&phase===3452?1.61:0
  if(amount)return (x:number,z:number)=>z+amount*Math.min(1,Math.max(0,(281-z-.426*x)/11.6))
}

interface Record3D {
  x:Int16Array; y:Int16Array; z:Int16Array
  u:Uint16Array; v:Uint16Array; triangles:Uint16Array
  height:number; cut:number; storeys:number
}
interface Draw extends Record3D {
  cx:number; cz:number; step:number; phase:number; datum:number
}
const ATLAS=2560*16
const fail=()=>{throw Error('Damaged Shibuya envelope')}

/**
 * MLIT PLATEAU 2025 LoD2. Each record is a building, occasionally cut
 * into two or more adjacent z15 packets. XZ are Shibuya ground metres.
 * The street floor is still the profile used by the shops, doors,
 * signs, pedestrian plans and collision map. Render the original survey
 * from its lintel up, including penthouses, folds and service recesses.
 */
export class ShibuyaShells {
  private records=new Map<number,Record3D>()
  private draws:Draw[]=[]
  private corners=0

  constructor(raw:ArrayBuffer) {
    const src=new Uint16Array(raw),n=src[0]
    if(!n||n>643)fail()
    let p=1
    for(let i=0;i<n;i++){
      const id=src[p++],count=src[p++],faces=src[p++]
      const cut=src[p++]/64,height=src[p++]/64,storeys=src[p++]
      if(id>=643||this.records.has(id)||count<3||!faces||cut<=0||cut>=height||
          storeys>63||height>320||p+count*5+faces*3>src.length)fail()
      const signed=()=>new Int16Array(raw,2*p,count)
      const x=signed();p+=count
      const y=signed();p+=count
      const z=signed();p+=count
      const u=src.subarray(p,p+count);p+=count
      const v=src.subarray(p,p+count);p+=count
      const triangles=src.subarray(p,p+faces*3);p+=faces*3
      for(let k=0;k<count;k++){
        if(y[k]<cut*64||y[k]>height*64||u[k]>ATLAS||v[k]>ATLAS||!!u[k]!==!!v[k])fail()
      }
      for(let k=0;k<triangles.length;k++)if(triangles[k]>=count)fail()
      this.records.set(id,{x,y,z,u,v,triangles,height,cut,storeys})
    }
    if(p!==src.length)fail()
  }

  has(id:number){ return this.records.has(id) }

  take(id:number,cx:number,cz:number,step:number,phase:number,builder:TileBuilder,datum=0,floor=0){
    const r=this.records.get(id)
    if(!r)return
    this.records.delete(id)
    // The station branches in the building layer are watertight
    // ground-to-roof solids. Their lower bound is actually a skywalk
    // or rail viaduct (bridge layer). Retain each survey vertex and its
    // roof height, changing only the vertical span of these two parcels.
    let y=r.y
    if(floor>r.cut && floor<r.height){
      const factor=(r.height-floor)/(r.height-r.cut)
      y=r.y.map(h=>Math.round(64*floor+(h-r.cut*64)*factor))
    }
    const adjust=adjustCornice(id,phase)
    const z=adjust?r.z.map((v,i)=>Math.round(64*adjust(r.x[i]/64,v/64))):r.z
    this.draws.push({...r,y,z,cx,cz,step,phase,datum})
    this.corners+=r.triangles.length
    if(r.height>=65){
      const top=r.y.indexOf(r.height*64)
      if(top>=0){
        const x=cx+r.x[top]*step/64,z=cz+r.z[top]*step/64
        builder.beacon({x,z},r.height+datum-(builder.grade?.elevation(x,z)??0))
      }
    }
    return r.cut
  }

  /** Keep all existing near-wall runs as an untouched prefix. Append
   * directly into typed buffers, then let the shared vertex welder join
   * coplanar neighbours with identical normals, window and atlas UVs. */
  append(mesh:MeshData){
    if(!this.corners)return 0
    const base=mesh.positions.length/3, size=base+this.corners
    const compact=mesh.normals instanceof Int8Array
    const pos=new Float32Array(size*3),idx=new Uint32Array(mesh.indices.length+this.corners)
    const normal=compact?new Int8Array(size*3):new Float32Array(size*3)
    const color=compact?new Uint8Array(size*3):new Float32Array(size*3)
    const uv=new Float32Array(size*2),facade=new Uint16Array(size*4)
    pos.set(mesh.positions);normal.set(mesh.normals);color.set(mesh.colors)
    if(mesh.facade)facade.set(mesh.facade)
    if(mesh.uvs)uv.set(mesh.uvs)
    idx.set(mesh.indices)
    let next=base,element=mesh.indices.length
    for(const {cx,cz,step,x,y,z,u,v,triangles,height,storeys,phase,datum} of this.draws){
      for(let j=0;j<triangles.length;j+=3){
        const a=triangles[j],b=triangles[j+1],c=triangles[j+2]
        const dx=x[b]-x[a],dy=y[b]-y[a],dz=z[b]-z[a]
        const ex=x[c]-x[a],ey=y[c]-y[a],ez=z[c]-z[a]
        const nx=dy*ez-dz*ey,ny=dz*ex-dx*ez,nz=dx*ey-dy*ex
        const len=Math.sqrt(nx*nx+ny*ny+nz*nz)
        if(!len)fail()
        const sx=compact?Math.round(127*nx/len):nx/len
        const sy=compact?Math.round(127*ny/len):ny/len
        const sz=compact?Math.round(127*nz/len):nz/len
        // Dominant axis, rather than a tangent derived from each small
        // quantised face. The window rhythm survives long narrow triangles
        // and is invariant under both tile clipping and origin shifts.
        const east=Math.abs(nx)>Math.abs(nz)
        const sign=east?-Math.sign(nx):Math.sign(nz)
        for(let k=0;k<3;k++){
          const h=triangles[j+k],i=next++,w=i*3
          idx[element++]=i
          const metres=y[h]/64
          pos[w]=cx+x[h]*(step/64);pos[w+1]=metres+datum;pos[w+2]=cz+z[h]*(step/64)
          normal[w]=sx;normal[w+1]=sy;normal[w+2]=sz
          const light=.58+.25*Math.min(1,metres/22)+.17*metres/height
          color[w]=color[w+1]=color[w+2]=compact?Math.round(light*255):light
          // Both coordinates in [-14,-13]. Exactly (-13,-13) marks
          // unphotographed surfaces. UVs start at the upper left.
          uv[i*2]=-13-u[h]/ATLAS;uv[i*2+1]=-13-v[h]/ATLAS
          facade[i*4]=32768+Math.round(sign*(east?z[h]:x[h])*.5)
          facade[i*4+1]=storeys*1024+256+Math.round(datum*16)
          facade[i*4+2]=Math.round(height*32)
          facade[i*4+3]=phase
        }
      }
    }
    mesh.positions=pos;mesh.indices=idx;mesh.normals=normal;mesh.colors=color
    mesh.uvs=uv;mesh.facade=facade
    return this.draws.length
  }
}
