import { fv64,spans } from '../../map/fv64'
import { Sheets,type Point } from '../harbour/fabric'
import { signs,Structure } from '../structure'

type Span=(typeof spans)[number]
const edge=0xb0afa7,light=0xd1ccc1,slab=0x9ea3a3,wet=0x5c615f
const steel=0x7e8588,black=0x2b3237
const repeat=[4,8,4,3,2,2,5]

export function at(s:number,side:number,h:number):Point {
  const p=fv64().at(s,side,h)
  return [p.x,p.y,p.z]
}
export function axisYaw(s:number){
  const p=fv64().at(s)
  return Math.atan2(-p.tz,p.tx)
}

/** NVDB records the two abutments and maximum clear span. Distribute the
 * shorter approach spans symmetrically. Pier sections and girders are
 * representative of the recorded structural system, not as-built details. */
export function supports(bridge:Span){
  const n=repeat[spans.indexOf(bridge)],p:number[]=[]
  const duration=bridge.end-bridge.start
  if(n===2)return [(bridge.start+bridge.end)/2]
  const middle=bridge.main*duration/bridge.length
  const lateral=(duration-(n-2)*middle)*.5
  for(let i=0;i<n-1;i++)p.push(bridge.start+lateral+i*middle)
  return p
}

function member(g:Sheets,s:number,w:number,h:number,point:number){
  const a=at(s,-w,h),b=at(s,w,h)
  g.quad(a,[a[0],a[1]+point,a[2]],[b[0],b[1]+point,b[2]],b,slab,1,.25,w*2,point)
}

function crossing(g:Sheets,fit:Structure,b:Span){
  const lower=0x73797b,long=b.main>120,wide=b.main>32
  const foot=supports(b)
  const half=b.width*.5+.096
  const length=b.end-b.start
  const count=Math.ceil(length/2.5)
  const haunch=(s:number)=>{
    let gap=Infinity
    for(const center of foot)gap=Math.min(gap,Math.abs(s-center))
    if(long)return 2.06+4.66*Math.max(0,1-gap/64.7)**2.63
    return wide?1.7+.57*Math.max(0,1-gap/15.2)**2:1.29
  }
  for(let i=0;i<count;i++){
    const s=b.start+i*length/count,t=b.start+(i+1)*length/count
    // Sweep the soffit through transverse bank as well as vertical grade.
    function face(x:number,y:number,u:number,v:number,tint:number,mode=1,shade=.75){
      g.quad(at(s,x,y),at(s,u,v),at(t,u,v),at(t,x,y),tint,mode,i,
        t,Math.max(.25,Math.hypot(x-u,y-v)),s,0,shade)
    }
    for(const dir of signs){
      const out=dir*half,lip=out-dir*.391
      face(out,-.431,out,.189,edge)
      face(lip,.18,out,.189,light)
      face(lip,-.084,lip,.18,edge)
      face(out,-.431,out-.173*dir,-.453,slab)
      face(out-.173*dir,-.453,out-.194*dir,-.414,black)
      face(out-.194*dir,-.414,2.012*dir,-.654,slab)
      if(wide){
        const y0=haunch(s),y1=haunch(t)
        const p=dir*(long?1.921:1.66)
        g.quad(at(s,p,-y0),at(s,2.023*dir,-.611),at(t,2.023*dir,-.611),
          at(t,p,-y1),slab,1,i,t,y0-.61,s,0,.58)
      }
    }
    if(wide){
      const w=long?1.921:1.66
      g.quad(at(s,-w,-haunch(s)),at(s,w,-haunch(s)),at(t,w,-haunch(t)),at(t,-w,-haunch(t)),
        lower,1,i,t,w*2,s,0)
    }else{
      face(-2.03,-.654,2.03,-.654,lower)
      for(const offset of [-2.36,-.788,.788,2.36]){
        const k=offset
        for(const dir of signs){
          face(k+dir*.13,-.472,k+dir*.13,-1.078,slab)
          face(k+dir*.13,-1.078,k+dir*.293,-1.152,lower)
          face(k+dir*.293,-1.152,k+dir*.293,-1.29,edge)
        }
        face(k-.293,-1.29,k+.293,-1.29,lower)
      }
    }
  }
  for(const s of foot){
    const pier=fv64().at(s),base=pier.y-haunch(s)
    const belt=long?2.024:1.08
    function pierSlice(a:number,c:number,w:number,d:number,topW:number,topD:number,tint:number,mid=0){
      // Chamfered concrete with a wider, tide-stained foundation.
      function ring(y:number,width:number,depth:number){
        const k=depth*.125,l=width*.107
        return [[-depth*.5,-width*.5+l],[-depth*.5,width*.5-l],
          [-depth*.5+k,width*.5],[depth*.5-k,width*.5],
          [depth*.5,width*.5-l],[depth*.5,-width*.5+l],
          [depth*.5-k,-width*.5],[-depth*.5+k,-width*.5]]
          .map(([x,z]):Point=>[pier.x+pier.tx*x-pier.tz*(z+mid),y,pier.z+pier.tz*x+pier.tx*(z+mid)])
      }
      const lo=ring(a,w,d),hi=ring(c,topW,topD)
      for(let j=0;j<8;j++){
        const k=(j+1)%8
        const u=Math.hypot(lo[j][0]-lo[k][0],lo[j][2]-lo[k][2])
        g.quad(lo[j],hi[j],hi[k],lo[k],tint,1,j,u,c,0,a,.777)
      }
      g.quad(hi[1],hi[2],hi[7],hi[0],tint)
      g.quad(hi[2],hi[3],hi[6],hi[7],tint)
      g.quad(hi[3],hi[4],hi[5],hi[6],tint)
    }
    if(wide){
      pierSlice(-4,.58,long?7.89:5.3,belt+2.4,long?7.89:5.3,belt+2.4,wet)
      pierSlice(.57,1.112,long?7.65:5.15,belt+1.98,long?6.23:4.3,belt+1.72,edge)
      pierSlice(1.09,base+.23,long?4.86:3.15,belt*1.42,long?3.78:3.21,belt,slab)
      pierSlice(base-.82,base+.2,3.8,belt,4.18,belt+.35,edge)
    }else{
      for(const d of signs){
        const v=at(s,d*1.85,0)
        fit.post(v[0],(base-3.7)*.5,v[2],1.16,base+3.8,slab)
        fit.post(v[0],.02,v[2],1.32,1.24,wet)
      }
      pierSlice(base-1.,base+.09,5.47,1.35,6.32,1.42,slab)
    }
  }
  for(const s of [b.start,b.end]){
    const sign=s===b.start?-1:1
    const pos=fv64().at(s)
    member(g,s,b.width*.5,-7.35,7.22)
    for(const facing of signs){
      const x=half*facing
      g.quad(at(s,x,-7.3),at(s,x,-.422),at(s+sign*3.65,x,-.11),at(s+sign*3.65,x,-5.17),slab,1,1,3.65,7,0,0,.55)
    }
    fit.box(pos.x,pos.y-1.369,pos.z,.72,2.04,b.width-.05,slab,0,0,axisYaw(s))
  }
  if(long){
    // Small navigation fixtures below the navigable opening, visible
    // from the two headlands as well as reflected in the channel.
    for(const dir of signs){
      for(const shift of [-38,0,38]){
        const s=.5*(b.start+b.end)+shift
        const p=at(s,dir*(half+.044),-.213)
        const yaw=axisYaw(s)
        fit.box(...p,1.36,.942,.154,black,0,0,yaw)
        const lamp=at(s,dir*(half+.139),-.093)
        fit.box(...lamp,.403,.403,.094,shift===0?0xffedd4:shift*dir>0?0x38f69a:0xff3431,8.4,0,yaw)
      }
    }
  }
}

/** Parallel steel cantilevers at the fishing bridge. Their projecting
 * observation bays are distinct from the carriageway and its barriers. */
function fishing(g:Sheets,fit:Structure){
  for(const dir of signs) {
    const width=(s:number)=>.86+.83*Math.max(0,Math.cos((s-3163)*Math.PI/19.6))**2
    for(let i=0;i<50;i++) {
      const s=3143+i*2,t=s+2
      const x=dir*(5.1-width(s)*.42),x1=dir*(5.1-width(t)*.42)
      const z=dir*(5.57+width(s)),z1=dir*(5.57+width(t))
      g.quad(at(s,x,-.13),at(s,z,-.13),at(t,z1,-.13),at(t,x1,-.13),0xa39885,7,1,t,z,s,x)
      g.quad(at(s,z,-.51),at(s,z,-.13),at(t,z1,-.13),at(t,z1,-.51),steel,2,0,t,.38,s)
      if(i%3===1)fit.beam(at(s,dir*1.72,-1.63),at(s,z,-.38),.26,.3,steel)
      for(const [u,v] of [[x,x1],[z,z1]]) {
        fit.beam(at(s,u,-.21),at(s,u,.991),.073,.074,steel)
        fit.beam(at(s,u,.95),at(t,v,.95),.093,.096,0xb0a692)
        fit.beam(at(s,u,.365),at(t,v,.365),.061,.061,steel)
      }
    }
  }
}

export function bridges(g:Sheets,fit:Structure) {
  // A recessed wearing course is visible beyond the resident texture
  // detail. It continues over every far embankment and on both decks.
  const rows=fv64().rows
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i],w=.5*a.width+.32,v=.5*b.width+.32
    g.quad(at(a.s,-w,-.05),at(a.s,w,-.05),at(b.s,v,-.05),at(b.s,-v,-.05),0x53565a,5,0,b.s,w,a.s,-w)
  }
  for(const span of spans)crossing(g,fit,span)
  fishing(g,fit)
}
