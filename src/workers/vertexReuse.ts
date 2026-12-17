import type { MeshData } from '../map/types'

/** The road material needs the width for transverse wear, the lane count
 * and the surface class. Store millimetres and signed tags in two shorts.
 * Do not touch the physical width, vertex positions or longitudinal UVs. */
function roadProfiles(m:MeshData){
  const a=m.roadInfo
  if(!a||a instanceof Uint16Array)return
  const packed=new Uint16Array(a.length/3*2)
  for(let i=0,j=0;i<a.length;i+=3){
    const width=Math.round(a[i]*1000), lanes=a[i+1]+8, type=a[i+2]+2
    if(!(width>=0&&width<=65535&&lanes>=0&&lanes<64&&type>=0&&type<=7&&
         Number.isInteger(lanes)&&Number.isInteger(type)))return
    packed[j++]=width
    packed[j++]=128+type*64+lanes
  }
  m.roadInfo=packed
}

/** Drape and clipping split consecutive triangles at the same points. Weld
 * only identical full attribute tuples. Preserve UV, AO and normal seams,
 * even for coincident vertices. Near facade indices address four contiguous
 * vertices each and are moved as intact runs. */
export function reuseVertices(m:MeshData){
  roadProfiles(m)
  const {positions:p,colors:c,normals:n,indices,wallStarts,facade,uvs,roadInfo}=m
  const count=p.length/3
  if(count<256)return
  const stride=roadInfo instanceof Uint16Array?2:3
  const room=2**Math.ceil(Math.log2(count*1.45))
  const table=new Uint32Array(room)
  const target=new Uint32Array(count)
  const floats=new Uint32Array(p.buffer,p.byteOffset,p.length)
  const same=(a:number,b:number,len:number,v:ArrayLike<number>)=>{
    a*=len;b*=len
    for(let i=0;i<len;i++)if(v[a+i]!==v[b+i])return false
    return true
  }
  // The input lists are in emission order, before index sorting by cell.
  if(wallStarts)for(const a of wallStarts)target.fill(0xffffffff,a,a+4)
  let next=0
  for(let i=0;i<count;i++){
    if(target[i]===0xffffffff){target[i]=next++;continue}
    const j=i*3
    let key=Math.imul(floats[j],0x7feb352d)^Math.imul(floats[j+1],0x846ca68b)^Math.imul(floats[j+2],0x9e3779b1)
    key=(key^(key>>>16))&(room-1)
    let ref=table[key]-1
    while(ref!==-1){
      if(same(i,ref,3,p)&&same(i,ref,3,n)&&same(i,ref,3,c)&&
        (!uvs||same(i,ref,2,uvs))&&(!facade||same(i,ref,4,facade))&&
        (!roadInfo||same(i,ref,stride,roadInfo)))break
      key=(key+1)&(room-1)
      ref=table[key]-1
    }
    if(ref===-1){
      table[key]=i+1
      target[i]=next++
    }else target[i]=target[ref]
  }
  if(next>count*.984)return
  const repack=<T extends Float32Array|Int8Array|Uint8Array|Uint16Array>(source:T,length:number):T=>{
    const out=source.slice(0,next*length) as T
    for(let i=0,unique=0;i<count;i++)if(target[i]===unique){
      if(i!==unique)for(let j=0;j<length;j++)out[unique*length+j]=source[i*length+j]
      unique++
    }
    return out
  }
  for(let i=0;i<indices.length;i++)indices[i]=target[indices[i]]
  if(wallStarts)for(let i=0;i<wallStarts.length;i++)wallStarts[i]=target[wallStarts[i]]
  m.positions=repack(p,3)
  m.normals=repack(n,3)
  m.colors=repack(c,3)
  if(uvs)m.uvs=repack(uvs,2)
  if(facade)m.facade=repack(facade,4)
  if(roadInfo)m.roadInfo=repack(roadInfo,stride)
}
