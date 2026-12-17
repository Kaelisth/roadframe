import { signedArea, triangulate, type Point } from './clipping'
import { facet, type FacetBatch } from './facets'

const along=(a:Point,b:Point,t:number)=>({x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t})
type Edge=Point & {dx:number;dz:number;length:number}
function vector(a:Point,b:Point):Edge {
  const length=Math.hypot(a.x-b.x,a.z-b.z)
  return {...a,dx:(b.x-a.x)/length,dz:(b.z-a.z)/length,length}
}
function offset(a:Edge,u:number,v:number){
  return {x:a.x+a.dx*u+a.dz*v,z:a.z+a.dz*u-a.dx*v}
}

/** Country buildings keep the survey footprint intact, including recessed
 * entries and holes. Split the roof and fascia at a common geometric ridge.
 * A wall on a slope sits on a level sill, with a buried stone foundation. */
export function lodge(batch:FacetBatch,rings:Point[][],span:number,height:number,lower:number,japan:boolean,seed:number,verandas?:number[],datum=0) {
  const shell=rings.map((ring,i)=>(signedArea(ring)<0)!==(i>0)?[...ring].reverse():ring)
  const loops=shell.map(path=>path.map((p,i)=>vector(p,path[(i+1)%path.length])))
  const spine=loops[0].reduce((a,b)=>a.length<b.length?b:a)
  const cross=(a:Point)=>(a.x-spine.x)*spine.dz-(a.z-spine.z)*spine.dx
  const across=shell[0].map(cross),lo=Math.min(...across),hi=Math.max(...across)
  const mid=(hi+lo)*.5
  const rise=Math.min(height*.37,(hi-lo)*(japan?.22:.158))
  const plate=height-rise
  const top=(p:Point)=>height-rise*Math.abs(cross(p)-mid)/Math.max(.01,hi-mid)
  const roofColor=verandas?[0x535759,0x342f33,0x675349,0x49606e,0x3d494a,0x594640,0x6e6965][seed%7]:japan?0x475363:[0x544d4b,0x706458,0x53605c][seed%3]
  const wood=japan?0x523d31:0x614534
  const wall=verandas?[0xdbc9af,0xcabba5,0xe2dbc9,0xb7b5ab,0x9c7965,0xd6bc97,0x99725c,0xded3b9][seed%8]:japan?0xdeceb3:[0xc49064,0xb47d58,0xd8c0a3,0xbdb096][seed%4]
  const trim=japan?0x774b30:0xeddbb6
  const vertex=(p:Point,y:number,v=-1)=>({x:p.x,z:p.z,y,u:0,v})
  // Extended negative V ranges only occur on rural materials. Store
  // metres in both components so that walls and roofs wrap at real scale.
  const shingle=(p:Point)=>({...vertex(p,top(p),-640+cross(p)-mid),u:(p.x-spine.x)*spine.dx+(p.z-spine.z)*spine.dz})
  const face=(pts:ReturnType<typeof vertex>[],color:number)=>facet(batch,pts,color,span)
  const line=(a:Point,b:Point,f:(p:Point,q:Point)=>void)=>{
    const m=cross(a)-mid,n=cross(b)-mid
    if(m*n<0){
      const cut=along(a,b,m/(m-n))
      f(a,cut);f(cut,b)
    } else f(a,b)
  }
  const cover=(polygon:Point[])=>{
    // A triangle spanning the ridge must not form a flat bridge across it.
    const values=polygon.map(p=>cross(p)-mid)
    if(!values.some(d=>d<0) || !values.some(d=>d>0)){
      face(polygon.map(shingle),roofColor)
      return
    }
    for(const side of [-1,1]){
      const clip:Point[]=[]
      for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){
        if(values[i]*values[j]<0)clip.push(along(polygon[j],polygon[i],values[j]/(values[j]-values[i])))
        if(values[i]*side>=0)clip.push(polygon[i])
      }
      if(clip.length>=3)face(clip.map(shingle),roofColor)
    }
  }
  const {indices,points}=triangulate(shell)
  for(let i=0;i<indices.length;i+=3)cover([points[indices[i]],points[indices[i+2]],points[indices[i+1]]])
  const floor=Math.min(.31,.13*plate)
  const levels=Math.max(1,Math.min(verandas?12:4,Math.floor((plate-floor)/2.65)))
  const storey=(plate-floor)/levels
  const eave=Math.min(japan?.83:.48,spine.length*.14,(hi-lo)*.24)
  const deep=Math.min(-1.7,lower-1.23)
  let chimney=false
  for(const edges of loops) {
    const corners=edges.map((a,i)=>{
      const b=edges[(i+edges.length-1)%edges.length]
      const size=eave/Math.max(.58,1+a.dx*b.dx+a.dz*b.dz)
      return {x:a.x+(a.dz+b.dz)*size,z:a.z-(a.dx+b.dx)*size}
    })
    edges.forEach((a,i)=>{
      const next=(i+1)%edges.length
      const end=edges[next],outer=corners[i],far=corners[next]
      const course=(p:Point,y:number,start:number)=>({...vertex(p,y,y+start),u:(p.x-a.x)*a.dx+(p.z-a.z)*a.dz})
      if(verandas) {
        // Thousands of houses share a small reusable moving kit for
        // joinery. Preserve each measured footprint, gable and roof.
        const bays=Math.max(1,Math.min(32,Math.floor((a.length+.39)/2.19)))
        const pitch=a.length/bays
        const main=a===spine
        const trimCode=-2048-128*levels
        const uv=(p:Point,y:number)=>({
          ...vertex(p,y,trimCode+(y-floor)/storey),
          u:(a.length-(p.x-a.x)*a.dx-(p.z-a.z)*a.dz)/pitch+64*(seed%32)+(main?32:0),
        })
        line(a,end,(p,q)=>face([uv(p,deep),uv(p,top(p)),uv(q,top(q)),uv(q,deep)],wall))
        const mx=a.x+a.dx*a.length*.5,mz=a.z+a.dz*a.length*.5
        if(a.length>1.29 && mx>=0 && mz>=0 && mx<span && mz<span)
          verandas.push(mx,mz,a.dz,-a.dx,pitch,bays,datum+floor,storey,main?-levels:levels)
        return
      }
      const timber=japan?-1280:-896
      line(a,end,(p,q)=>face([course(p,floor,timber),course(p,top(p),timber),course(q,top(q),timber),course(q,floor,timber)],wall))
      face([course(a,deep,-1024),course(a,floor,-1024),course(end,floor,-1024),course(end,deep,-1024)],0x999083)
      // Opaque overhang, dark soffit and the vertical bargeboard. Draw the
      // underside separately: the buildings batch is single-sided.
      cover([a,end,far]);cover([a,far,outer])
      face([outer,far,end,a].map(p=>vertex(p,top(p)-.16)),wood)
      line(outer,far,(p,q)=>face([vertex(p,top(p)-.17),vertex(p,top(p)),vertex(q,top(q)),vertex(q,top(q)-.17)],wood))
      if(a.length<.45 || storey<1.1)return
      // Millwork is solid. Boards, recesses and mullion sides keep a
      // physical thickness, including when photographed at a grazing angle.
      const board=(left:number,right:number,low:number,high:number,near:number,out:number,tint:number,v=-1)=>{
        const l=offset(a,left,out),r=offset(a,right,out)
        const point=(p:Point,y:number)=>v===-1?vertex(p,y):{
          ...vertex(p,y,v+(y-low)/(high-low)),u:p===l?0:1,
        }
        face([point(l,low),point(l,high),point(r,high),point(r,low)],tint)
        if(near>=out)return
        const m=offset(a,left,near),n=offset(a,right,near)
        face([vertex(m,low),vertex(m,high),vertex(l,high),vertex(l,low)],tint)
        face([vertex(r,low),vertex(r,high),vertex(n,high),vertex(n,low)],tint)
        face([vertex(l,high),vertex(m,high),vertex(n,high),vertex(r,high)],tint)
        face([vertex(r,low),vertex(n,low),vertex(m,low),vertex(l,low)],tint)
      }
      const n=Math.min(16,Math.max(1,Math.floor((a.length+.38)/(japan?2.45:3.16))))
      const stride=a.length/n
      board(-.02,a.length+.02,floor-.08,floor+.07,-.04,.14,wood)
      board(0,a.length,plate-.24,plate-.08,-.03,.155,wood)
      if(spine===a && !japan && a.length>7 && height>3 && !chimney) {
        chimney=true
        const x=a.length*.24
        board(x-.5,x+.5,deep,height+.87,-.46,.41,0x876a5b)
        board(x-.56,x+.56,height+.85,height+1,-.54,.49,0x504948)
        // Close the back of the masonry that projects above the roof.
        const l=offset(a,x-.5,-.46),r=offset(a,x+.5,-.46)
        face([vertex(r,plate-.15),vertex(r,height+.95),vertex(l,height+.95),vertex(l,plate-.15)],0x826d60)
      }
      for(let k=0;k<levels;k++){
        const bottom=floor+storey*k
        if(k)board(0,a.length,bottom-.14,bottom+.035,-.03,.12,wood)
        for(let j=0;j<n;j++){
          const x=(j+.5)*stride
          if(japan||!j)board(j*stride-.066,j*stride+.069,bottom,bottom+storey-.175,-.02,.095,wood)
          if(spine===a && chimney && Math.abs(x-a.length*.24)<1.45)continue
          const door=spine===a && j===(n>>1) && !k
          if(stride<1.27)continue
          const half=door?.59:Math.min(1.12,stride*(japan?.38:.305))
          const l=x-half,r=x+half,h=bottom+Math.min(2.39,storey*.805),s=bottom+(door?.018:storey*.21)
          board(l-.078,r+.078,s-.063,h+.07,0,.071,trim)
          const lit=!door&&(seed+j+k*7+i*2)%5!==1
          board(l,r,s,h,.083,.083,door?wood:0x547181,door?-1:lit?-1536:-1792)
          if(door) {
            board(l+.18,r-.18,s+.87,h-.11,.092,.092,0x607d84,-1536)
            board(l-.16,r+.16,s-.16,s-.015,.05,.63,0x98927c)
            board(r-.16,r-.09,s+.71,s+.85,.09,.139,0xc5995b)
          } else {
            board(l-.14,r+.14,s-.09,s-.004,.03,.21,trim)
            for(const delta of japan?[-.5,0,.5]:[0]) {
              const at=x+delta*half
              board(at-.031,at+.031,s,h,.08,.121,trim)
            }
            board(l,r,s+(h-s)*.675,s+(h-s)*.716,.09,.135,trim)
          }
        }
      }
    })
  }
}
