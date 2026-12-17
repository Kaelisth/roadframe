import { bayBuildings, type BayBuilding } from '../workers/bayBlocks'
import { signedArea, triangulate, type Point } from '../workers/clipping'
import type { FacetVertex } from '../workers/facets'
import type { Building } from '../workers/manhattan'

/** Silhouettes are built once outside the worker-owned tile window. Keep
 * steps that read at distance, omit aerials, trim, arch reveals and sills. */
export function outline(house:BayBuilding):Building{
  const {id,year,datum,height,levels}=house
  const vertices:FacetVertex[]=[],faces:number[]=[],pairs:number[]=[]
  const point=({x,z}:Point,y:number)=>vertices.push({x,z,y:y+datum,u:0,v:0})-1
  const extrude=(loops:Point[][],bottom:number,top:number)=>{
    const {points,indices}=triangulate(loops)
    const base=vertices.length
    for(const p of points)point(p,bottom)
    for(const p of points)point(p,top)
    const cap=base+points.length
    for(let k=0;k<indices.length;k+=3)faces.push(cap+indices[k],cap+indices[k+2],cap+indices[k+1])
    let at=0
    for(const ring of loops){
      const reverse=(signedArea(ring)<0)!==(ring!==loops[0])
      for(let j=0;j<ring.length;j++){
        const first=at+j,last=at+(j+1)%ring.length
        pairs.push(base+(reverse?last:first),cap+(reverse?first:last))
      }
      at+=ring.length
    }
  }
  const lot=levels[0].rings[0]
  const xs=lot.map(p=>p.x),zs=lot.map(p=>p.z)
  const x=(Math.min(...xs)+Math.max(...xs))*.5
  const z=(Math.min(...zs)+Math.max(...zs))*.5
  function box(w:number,d:number,angle:number,u=0,v=0){
    const c=Math.cos(angle),s=Math.sin(angle)
    return [[1,1],[-1,1],[-1,-1],[1,-1]].map(([a,b])=>({
      x:x+c*(u+a*w/2)-s*(v+b*d/2),z:z+s*(u+a*w/2)+c*(v+b*d/2),
    }))
  }
  let crown=height
  if(id===200506||id===2545){
    const pyramid=id===2545,n=pyramid?4:20
    if(pyramid)crown=260
    const rings=pyramid?[[-6,37],[19,35],[198,7.65],[260,.33]]:[[-6,27],[93,28],[206,25.4],[293,22.9],[326.1,20.4]]
    for(const [y,r] of rings){
      for(let j=0;j<n;j++){
        const angle=j*Math.PI*2/n+.625
        const b=pyramid?r:r*(1+.044*Math.cos(4*angle))
        point({x:x+Math.cos(angle)*b,z:z+Math.sin(angle)*b},y)
      }
    }
    for(let i=1;i<rings.length;i++)for(let j=0;j<n;j++){
      const a=(i-1)*n+j,b=(i-1)*n+(j+1)%n
      faces.push(a,a+n,b+n,a,b+n,b)
    }
    const cap=(rings.length-1)*n
    for(let i=1;i<n-1;i++)faces.push(cap,cap+i+1,cap+i)
    if(pyramid)for(const s of [-1,1])extrude([box(10,7,-.16,s*10,0)],128,207)
  }else if(id===200585){
    extrude([box(201,44,.942)],-6,17.3)
    extrude([box(15,15,.942,1,12)],17.3,52)
    extrude([box(9,9,.942,1,12)],52,65)
  }else if(id===1889){
    crown=48
    extrude([box(30,89,-1.738,-.9,5)],-19,26)
    for(const s of [-1,1])extrude([box(11,12,-1.738,s*12.58-.9,40.5)],0,44.9)
  }else{
    for(const {rings,bottom,top} of levels)extrude(rings,bottom||-Math.min(17,datum+1.4),top)
  }
  return {bin:id,year,top:datum+crown,eave:datum+height,measured:true,modelled:id===200506,
    vertices,sides:Uint16Array.from(pairs),roof:Uint16Array.from(faces),plots:[]}
}

export function* bayline(buffer:ArrayBuffer,span:number) {
  for(const house of bayBuildings(buffer,span)){
    if(house.height>=29 || house.id===1889 || (house.height>=17&&house.datum>=51))
      yield outline(house)
  }
}
