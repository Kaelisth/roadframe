import { rails,lights } from '../../data/norway/fixtures.json'
import { fv64,strait } from '../../map/fv64'
import type { Sheets,Point } from '../harbour/fabric'
import { random } from '../harbour/fabric'
import type { Structure } from '../structure'
import { at,axisYaw } from './bridges'

const silver=0x9da8af,edge=0xb6bbbe,base=0x77828b,bolt=0x545c60
const profile=[
  [-.007,.397,base],[-.076,.464,edge],[-.076,.49,silver],
  [-.013,.553,base],[-.076,.615,edge],[-.076,.643,silver],[-.009,.709,edge],[.008,.709,edge],
] as const

type Rail=typeof rails[number]
function line(row:Rail,detail:Sheets,fit:Structure){
  const {start,end,side,clearance:q}=row
  const bridge=row.kind==='bridge',wood=row.kind==='wood',stone=row.kind==='stone'
  const count=Math.max(1,Math.round((end-start)/row.pitch))
  const pitch=(end-start)/count
  function edgeAt(s:number){
    const w=fv64().at(s).width*.5
    if(bridge)return Math.max(w+.251,s>6450&&s<6495?3.84:3.563)
    const p=Math.max(0,Math.min(q.length-1,(s-start)/(end-start)*(q.length-1)))
    const i=Math.floor(p)
    const m=(q[i]+((q[i+1]??q[i])-q[i])*(p-i))*.01
    return Math.max(w+.29,m)
  }
  function post(s:number,w:number,i:number){
    const yaw=axisYaw(s)
    function box(x:number,h:number,width:number,height:number,depth:number,tint:number,glow=0){
      fit.box(...at(s,(w+x)*side,h),width,height,depth,tint,glow,0,yaw)
    }
    if(stone){
      box(.0,.152,.513+random(i)*.27,.949+random(i+4)*.37,.536,0x827e74)
      return
    }
    if(bridge){
      // Welded stanchion, concrete shoe and crash-bar spacer.
      box(.043,.702,.083,1.04,.116,base)
      box(.021,.217,.296,.085,.273,bolt)
      box(-.046,.61,.126,.17,.294,silver)
    } else if(wood) {
      fit.post(...at(s,(w+.112)*side,.026),.166,1.49,
        [0x806956,0x8b735a,0x64584d][i%3])
      box(.021,.55,.142,.183,.139,base)
    } else {
      box(.063,.116,.094,1.207,.102,base)
      box(.017,.104,.139,1.206,.019,0x8a9092)
    }
    if(i%Math.ceil(20/pitch)===0){
      // Two different retroreflectors. A white bar to the right and
      // a pair of white dots on the opposite side.
      const h=bridge?.93:.801
      const inset=bridge?-.068:-.092
      box(inset,h,.054,.237,.135,0x202528)
      box(inset+.018,h-.088,.05,.062,.192,base)
      for(const dir of [-1,1]){
        const along=s+dir*.03
        if(side*dir<0){
          fit.box(...at(along,side*(w+inset),h),.012,.148,.084,0xfff2ca,1.99,0,yaw)
        }else for(const atY of [h-.045,h+.045])
          fit.box(...at(along,side*(w+inset),atY),.012,.048,.065,0xf0eddb,1.52,0,yaw)
      }
    }
  }
  for(let i=0;i<=count;i++){
    const s=start+i*pitch,t=s+pitch
    const w=edgeAt(s)
    post(s,w,i)
    if(i===count||stone)continue
    const next=edgeAt(t)
    const n=bridge?-.165:0
    const dh=bridge?.058:0
    function p(far:boolean,d:number,h:number):Point{
      return at(far?t:s,((far?next:w)+d)*side,h)
    }
    // Roll-formed double corrugation. Preserve all lips as solid
    // silhouettes at driver eye height. Bolts are shaded in metre UVs.
    for(let k=1;k<profile.length;k++){
      const [x,h]=profile[k-1],[u,v,color]=profile[k]
      detail.quad(p(false,x+n,h+dh),p(false,u+n,v+dh),p(true,u+n,v+dh),p(true,x+n,h+dh),
        color,2,pitch,pitch,v,0,h,.853)
    }
    if(bridge){
      for(const [rise,thick] of [[1.215,.106],[.865,.051],[.385,.055]]){
        fit.beam(p(false,-.02,rise),p(true,-.02,rise),thick,thick*.89,edge)
      }
      for(let k=1;k<6;k++) {
        const fraction=k/6,s0=s+fraction*pitch
        const offset=side*(w+(next-w)*fraction+.027)
        fit.box(...at(s0,offset,.774),.026,.845,.026,base,0,0,axisYaw(s0))
      }
    }
  }
}

/** The surveyed paved width ends at the seam. Close the asphalt edge
 * to the 1 m TIN with a rolled lip and a compacted gravel shoulder.
 * Nothing is added over a bridge or to the driveable corridor. */
export function shoulders(dst:Sheets) {
  const path=fv64()
  const colours=[0x807a73,0x655e5a,0x786b61,0x554f49]
  for(let j=1;j<path.rows.length;j++){
    const a=path.rows[j-1],b=path.rows[j]
    if(strait((a.s+b.s)*.5))continue
    for(const side of [1,-1]){
      const first=side>0?a:b,last=side>0?b:a
      const p=(q:typeof a,d:number,h:number)=>at(q.s,side*(q.width*.5+d),h)
      const dip=(s:number)=>-.041-.028*random((s*2)|0)
      const u=dip(first.s),v=dip(last.s)
      const slab=(x:number,y:number,z:number,w:number,t:number,r:number,c:number,tag:number)=>{
        dst.quad(p(first,x,y),p(first,w,t),p(last,w,r),p(last,x,z),c,18,tag,last.s,w,first.s,x)
      }
      slab(.307,-.014,-.014,.408,u,v,0x3d3936,0)
      slab(.408,u,v,.966,-.091,-.091,0x918679,1)
      slab(.966,-.091,-.091,1.41,-.301,-.301,0x807567,2)
      // Tiny broken chips clustered along the shoulder. Five vertices
      // and four hard-edged silhouettes each, in the rail batch.
      const seed=(side>0?63591:416308)+j*51
      if(random(seed+47)<.60)continue
      const centre=a.s+.33+random(seed+45)*1.82
      for(let i=0;i<4;i++){
        const h=seed+i*8,s=centre+(random(h+1)-.5)*.57
        const x=.506+random(h+2)*.358
        const width=path.at(s).width*.5
        const lateral=side*(width+x),r=.028+.079*random(h+3)**2.3
        const y=(u+v)*.5-.066*(x-.408)
        const c=colours[Math.floor(4*random(h+4))]
        const m=dst.vertices
        const corner=(ds:number,d:number,height:number,shade:number)=>{
          const v3=at(s+ds,lateral+d,y+height)
          dst.point(v3,[ds*.544/r,.789,d*.544/r],c,v3[0],v3[2],19,0,shade)
        }
        corner(-r,-r*.424,-.028,.58)
        corner(-.419*r,r*.773,-.027,.62)
        corner(.967*r,r*.548,-.031,.72)
        corner(.399*r,-r*.941,-.028,.49)
        corner((random(h+5)-.38)*r,.115*r,r*(.21+.311*random(h+6)),1.21)
        for(let k=0;k<4;k++){dst.index(m+k);dst.index(m+(k+1)%4);dst.index(m+4)}
      }
    }
  }
}

export function barriers(detail:Sheets,fit:Structure){
  shoulders(detail)
  for(const row of rails)line(row,detail,fit)
  for(const [s,d,timber] of lights) {
    const side=Math.sign(d)
    const foot=at(s,d,0),tip=at(s,d,8.74)
    fit.rod([foot[0],foot[1]-1.37,foot[2]],tip,timber?.187:.119,timber?0x725e46:0x939ba2)
    const neck=at(s,d-side*1.33,9.31),lamp=at(s,d-side*2.09,9.39)
    fit.rod(tip,neck,.08,edge)
    fit.rod(neck,lamp,.081,edge)
    fit.box(...lamp,.327,.169,.707,base,0,0,axisYaw(s))
    fit.box(lamp[0],lamp[1]-.088,lamp[2],.291,.07,.669,0xffcf85,5.4,0,axisYaw(s))
  }
}
