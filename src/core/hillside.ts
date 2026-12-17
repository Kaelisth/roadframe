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
      if(flat(i)&&flat(end))while(end<n+2&&flat(end+1))end++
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
  g.name='Terrain · local ground'
  return g
}
