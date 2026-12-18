import type { Grade } from '../map/grade'

type Mesh={ramp?:Map<number,(x:number,z:number)=>number>;suspended?:Set<number>;finish?:(i:number)=>number|undefined;positions:number[];normals:number[];indices:number[];cut:(a:number,b:number,t:number)=>number}

/**
 * Intersect every triangle with the same three line families that form the
 * terrain. Merely raising the endpoints of a long strip would leave its
 * markings, kerb tops and intersections at different heights. Attributes
 * are interpolated in the flat chart before applying the lift.
 */
export function drape(batch:Mesh,grade:Grade) {
  const {positions:p,normals:n,indices}=batch
  const result:number[]=[]
  const ux:number[]=[],uz:number[]=[]
  const eps=1e-6
  const pos=(i:number)=>{
    ux[i]=(p[i*3]-grade.lowX)/grade.step
    uz[i]=(p[i*3+2]-grade.lowZ)/grade.step
  }
  for(let i=0;i*3<p.length;i++)pos(i)
  let scale=1
  function component(i:number,k:number) {
    return scale*(k===0?ux[i]:k===1?uz[i]:ux[i]+uz[i])
  }
  function piece(tri:number[],k:number) {
    if(tri.length<3)return
    for(;k<3;k++){
      let low=Infinity,high=-Infinity
      for(let i=0;i<tri.length;i++){
        const f=component(tri[i],k)
        if(f<low)low=f
        if(f>high)high=f
      }
      if(k!==2 && (high<=eps-grade.apron || low>=(grade.n+grade.apron)*scale-eps))break
      const first=Math.floor(low+eps)+1,last=Math.ceil(high-eps)-1
      if(first>last)continue
      const cut=(first+last)>>1
      const left:number[]=[],right:number[]=[]
      let prev=tri[tri.length-1],u=component(prev,k)-cut
      for(const i of tri) {
        const v=component(i,k)-cut
        if((v>eps&&u< -eps)||(v< -eps&&u>eps)){
          const j=batch.cut(prev,i,u/(u-v))
          pos(j)
          left.push(j);right.push(j)
        }
        if(v<=eps) left.push(i)
        if(v>=-eps)right.push(i)
        prev=i;u=v
      }
      piece(left,k)
      piece(right,k)
      return
    }
    for(let i=2;i<tri.length;i++)result.push(tri[0],tri[i-1],tri[i])
  }
  // A level plaza can cross dozens of grid lines. Only subdivide it if
  // one of the supporting lattice points has a nonzero elevation. Testing
  // just the three vertices would miss crests inside a long road segment.
  function flat(a:number,b:number,c:number) {
    const x=Math.floor(Math.min(ux[a],ux[b],ux[c])),z=Math.floor(Math.min(uz[a],uz[b],uz[c]))
    const r=Math.ceil(Math.max(ux[a],ux[b],ux[c])),s=Math.ceil(Math.max(uz[a],uz[b],uz[c]))
    if(x<0||r>grade.n||z<0||s>grade.n)return false
    for(let j=z;j<=s;j++){
      const row=j*(grade.n+1)
      for(let i=x;i<=r;i++)if(grade.heights[row+i]!==0)return false
    }
    return true
  }
  for(let j=0;j<indices.length;j+=3){
    const a=indices[j],b=indices[j+1],c=indices[j+2]
    // Metal beams have their own longitudinal tessellation. Splitting
    // every 9 cm flange at all three terrain line families would dwarf
    // the entire asphalt mesh on a mountain pass.
    if(batch.suspended?.has(a)){result.push(a,b,c);continue}
    const kind=batch.finish?.(a)
    if(grade.relief && (kind===3 || kind===2 || kind===4)){result.push(a,b,c);continue}
    if(grade.precision>1)scale=grade.inSwitchbacks(
      Math.min(ux[a],ux[b],ux[c]),Math.min(uz[a],uz[b],uz[c]),
      Math.max(ux[a],ux[b],ux[c]),Math.max(uz[a],uz[b],uz[c]))?(kind===2?2:grade.precision):1
    if(scale===1){
      const i=Math.floor(ux[a]),j=Math.floor(uz[a]),k=Math.floor(ux[a]+uz[a])
      if((i===Math.floor(ux[b])&&i===Math.floor(ux[c])&&
          j===Math.floor(uz[b])&&j===Math.floor(uz[c])&&
          k===Math.floor(ux[b]+uz[b])&&k===Math.floor(ux[c]+uz[c]))||
          (grade.valley&&flat(a,b,c))){
        result.push(a,b,c)
        continue
      }
    }
    piece([a,b,c],0)
  }
  indices.length=result.length
  for(let j=0;j<result.length;j++)indices[j]=result[j]
  for(let i=0;i<p.length;i+=3) {
    const x=p[i],z=p[i+2]
    if(batch.suspended?.has(i/3))continue
    const ramp=batch.ramp?.get(i/3)
    if(ramp){
      p[i+1]+=ramp(x,z)
      continue
    }
    p[i+1]+=grade.elevation(x,z)
    if(!n[i+1])continue
    const nx=n[i]-n[i+1]*grade.rise(x,z,1,0,6)
    const nz=n[i+2]-n[i+1]*grade.rise(x,z,0,1,6)
    const norm=1/Math.sqrt(nx*nx+n[i+1]*n[i+1]+nz*nz)
    n[i]=nx*norm
    n[i+1]*=norm
    n[i+2]=nz*norm
  }
}
