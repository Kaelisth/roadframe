import { DynamicDrawUsage, PlaneGeometry } from 'three'
import type { Grade } from '../map/grade'

/** The last row of quads fills the far field. Three's PlaneGeometry uses
 * exactly the same NE to SW diagonals as Grade.elevation and drape. */
export function hillside(grade?:Grade) {
  if(!grade)return new PlaneGeometry(7000,7000).rotateX(-Math.PI/2)
  const n=grade.n
  const g=new PlaneGeometry(1,1,n+2,n+2)
  const p=g.attributes.position
  const axis=(i:number)=> i===0?-12000:i===n+2?12000:(i-1-n/2)*grade.step
  for(let j=0;j<n+3;j++)for(let i=0;i<n+3;i++){
    const h=i>0&&j>0&&i<=n+1&&j<=n+1?grade.heights[(j-1)*(n+1)+i-1]:0
    p.setXYZ(j*(n+3)+i,axis(i),h,axis(j))
  }
  // Collapse runs of flat water into strips. Keep the regular sampling
  // grid for queries and every non-planar triangle's original diagonal.
  const indices:number[]=[]
  for(let j=0;j<n+2;j++){
    const row=j*(n+3)
    const flat=(i:number)=>p.getY(row+i)===0&&p.getY(row+n+3+i)===0
    for(let i=0;i<n+2;){
      let end=i+1
      // The station LOD can later reference every vertex, including
      // those on the level platform. Accumulate all of their normals
      // here or normalise(0) can black out the plaza in a Lambert pass.
      if(!grade.valley&&flat(i)&&flat(end))while(end<n+2&&flat(end+1))end++
      const a=row+i,b=a+n+3,d=row+end,c=d+n+3
      indices.push(a,b,d,b,c,d)
      i=end
    }
  }
  g.setIndex(indices)
  g.computeVertexNormals()
  g.translate((grade.lowX+grade.highX)*.5,0,(grade.lowZ+grade.highZ)*.5)
  // A regional mesh replaces the near grade outside 396 m. Submit only
  // the relevant lattice faces, without changing any terrain diagonal.
  // Keep a guard band for rear mirrors and avoid re-upload on every frame.
  const index=g.getIndex()!,full=index.array.slice()
  index.setUsage(DynamicDrawUsage)
  let oldX=NaN,oldZ=NaN,local=false
  const restrict=(x:number,z:number,active:boolean)=>{
    if(!active&&!local)return
    if(active&&local&&Math.abs(x-oldX)<126&&Math.abs(z-oldZ)<126)return
    local=active
    oldX=x;oldZ=z
    let count=0
    if(!active){index.array.set(full);count=full.length}
    else for(let j=0;j<full.length;j+=6){
      const a=full[j],c=full[j+4]
      if(p.getX(a)>x+586||p.getZ(a)>z+586||p.getX(c)<x-586||p.getZ(c)<z-586)continue
      for(let k=0;k<6;k++)index.array[count++]=full[j+k]
    }
    g.setDrawRange(0,count)
    index.clearUpdateRanges()
    if(count){index.addUpdateRange(0,count);index.needsUpdate=true}
  }
  g.userData.restrict=restrict
  if(grade.valley)stationLod(g,grade)
  g.name='Terrain · local ground'
  return g
}

/** A continuous four-to-one reduction outside the driving band. The low
 * resolution quads at the boundary use a fan to retain every point on
 * the higher-resolution edge. Do not change a diagonal under a car. */
function stationLod(g:PlaneGeometry,grade:Grade){
  const stride=grade.n+3,index=g.getIndex()!,last=grade.n+1
  const out=index.array
  let u=Infinity,v=Infinity
  const limit=4
  const id=(x:number,z:number)=>z*stride+x
  const close=(x:number,z:number)=>Math.max(Math.abs(x+2-u),Math.abs(z+2-v))<=32
  function restrict(x:number,z:number){
    const a=1+Math.round((x-grade.lowX)/(4*grade.step))*4
    const b=1+Math.round((z-grade.lowZ)/(4*grade.step))*4
    if(u===a&&v===b)return
    u=a;v=b
    let count=0
    const tri=(i:number,j:number,k:number)=>{
      out[count++]=i;out[count++]=j;out[count++]=k
    }
    const face=(i:number,j:number,r:number,d:number)=>{
      const k=id(i,j),top=id(i+r,j),bottom=id(i,j+d)
      tri(k,bottom,top);tri(bottom,id(i+r,j+d),top)
    }
    // The four edge strips are planar and shared by both resolutions.
    for(let k=0;k<=last;k++){
      face(k,0,1,1);face(k,last,1,1)
      if(k!==0&&k!==last){face(0,k,1,1);face(last,k,1,1)}
    }
    for(let j=1;j<last;j+=4)for(let i=1;i<last;i+=4){
      if(close(i,j)){
        for(let dz=0;dz<4;dz++)for(let dx=0;dx<4;dx++)face(i+dx,j+dz,1,1)
        continue
      }
      const left=close(i-4,j),right=close(i+4,j),top=close(i,j-4),bottom=close(i,j+4)
      if(!(left||right||top||bottom)){face(i,j,4,4);continue}
      const centre=id(i+2,j+2)
      const fan=(start:number,step:number,split:boolean)=>{
        const delta=split?1:limit
        for(let t=0;t<limit;t+=delta)tri(centre,start+t*step,start+(t+delta)*step)
      }
      fan(id(i,j),stride,left)
      fan(id(i,j+4),1,bottom)
      fan(id(i+4,j+4),-stride,right)
      fan(id(i+4,j),-1,top)
    }
    g.setDrawRange(0,count)
    index.clearUpdateRanges()
    index.addUpdateRange(0,count)
    index.needsUpdate=true
  }
  g.userData.restrict=restrict
  restrict(0,0)
}
