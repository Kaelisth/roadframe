import type { Grade } from './grade'
import type { HeadlandMesh } from './terrainDecode'

/** In the coastal survey a small cliff can run between two grade-grid
 * samples. Raycast against the rendered triangle rather than the car's
 * smoothed road profile. The index is shared by tree, rock and grass plots.
 * Coordinates in this module are fixed survey metres, including on rebases. */
const columns=128
const cache=new WeakMap<HeadlandMesh,ReturnType<typeof cells>>()

function cells({vertices:v,indices:t}:HeadlandMesh) {
  // CSR adjacency: two typed arrays, no long-lived arrays per triangle.
  // Only the planted part of a regional mesh needs a lookup table.
  const broad=Math.abs(v[2])>2048
  const extent=broad?4096:2048
  const bin=(x:number)=>Math.min(columns-1,Math.max(0,(x+extent)>>(broad?6:5)))
  const offsets=new Uint32Array(columns**2+1)
  let faces:Uint32Array|undefined
  for(let step=0;step<2;step++){
    for(let i=0;i<t.length;i+=3){
      const a=t[i]*3,b=t[i+1]*3,c=t[i+2]*3
      if(broad && (Math.min(v[a],v[b],v[c])>extent || Math.max(v[a],v[b],v[c])< -extent ||
          Math.min(v[a+2],v[b+2],v[c+2])>extent || Math.max(v[a+2],v[b+2],v[c+2])< -extent))continue
      const left=bin(Math.min(v[a],v[b],v[c])),right=bin(Math.max(v[a],v[b],v[c]))
      const top=bin(Math.min(v[a+2],v[b+2],v[c+2])),bottom=bin(Math.max(v[a+2],v[b+2],v[c+2]))
      for(let z=top;z<=bottom;z++)for(let x=left;x<=right;x++){
        const id=x+z*columns
        if(faces)faces[--offsets[id]]=i
        else offsets[id]++
      }
    }
    if(!faces){
      for(let i=1;i<offsets.length;i++)offsets[i]+=offsets[i-1]
      faces=new Uint32Array(offsets[columns**2])
    }
  }
  return {offsets,faces:faces!,bin,extent}
}

export function onCliff(mesh:HeadlandMesh,x:number,z:number){
  let index=cache.get(mesh)
  if(!index){index=cells(mesh);cache.set(mesh,index)}
  const {faces,offsets,bin,extent}=index
  if(Math.abs(x)>extent || Math.abs(z)>extent)return
  const id=bin(x)+columns*bin(z)
  const {vertices:p,indices:t}=mesh
  for(let j=offsets[id];j<offsets[id+1];j++){
    const i=faces[j],a=3*t[i],b=3*t[i+1],c=3*t[i+2]
    const ax=p[a],az=p[a+2],u=p[b]-ax,v=p[b+2]-az,w=p[c]-ax,s=p[c+2]-az
    const dx=x-ax,dz=z-az,det=u*s-w*v
    if(Math.abs(det)<.00001)continue
    const m=(dx*s-dz*w)/det,n=(dz*u-dx*v)/det
    if(m>=-1e-7 && n>=-1e-7 && m+n<=1.0000001)
      return p[a+1]+m*(p[b+1]-p[a+1])+n*(p[c+1]-p[a+1])
  }
}

/** Match the TIN → clipmap transition in landscape.ts. The tiny
 * road-bed bias is covered by buried roots, never by steering physics. */
export function foothold(grade:Grade,x:number,z:number,high:boolean){
  if(grade.relief?.volcano)return onCliff(grade.relief.volcano,x,z)??grade.ground(x,z)
  if(grade.relief?.alps)return onCliff(grade.relief.alps,x,z)??grade.ground(x,z)
  if(grade.relief?.mesas)return onCliff(grade.relief.mesas,x,z)??grade.ground(x,z)
  const mesh=grade.relief?.coast
  const radius=Math.max(Math.abs(x),Math.abs(z))
  if(!high||!mesh||radius>=1696)return grade.ground(x,z)
  const sampled=onCliff(mesh,x,z)
  if(sampled==null)return grade.ground(x,z)
  if(radius<=1450)return sampled
  const t=(radius-1450)/246
  return sampled+(grade.ground(x,z)-sampled)*t*t*(3-2*t)
}
