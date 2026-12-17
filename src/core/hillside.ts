import { PlaneGeometry } from 'three'
import { GRADE_N, type Grade } from '../map/grade'

/** The last row of quads fills the far field. Three's PlaneGeometry uses
 * exactly the same NE to SW diagonals as Grade.elevation and drape. */
export function hillside(grade?:Grade) {
  if(!grade)return new PlaneGeometry(7000,7000).rotateX(-Math.PI/2)
  const n=GRADE_N
  const g=new PlaneGeometry(1,1,n+2,n+2)
  const p=g.attributes.position
  const axis=(i:number)=> i===0?-12000:i===n+2?12000:(i-1-n/2)*grade.step
  for(let j=0;j<n+3;j++)for(let i=0;i<n+3;i++){
    const h=i>0&&j>0&&i<=n+1&&j<=n+1?grade.heights[(j-1)*(n+1)+i-1]:0
    p.setXYZ(j*(n+3)+i,axis(i),h,axis(j))
  }
  g.computeVertexNormals()
  g.name='Terrain · local ground'
  return g
}
