import { pageMesh,pageFittings } from '../pages'
import type { Group,Camera } from 'three'
import { circuit,tunnelEntry,tunnelExit,type Section } from '../../map/harbour'
import { Structure } from '../structure'
import { coating,mount,Sheets,type Point } from './fabric'
import { raceday } from './trackFinish'
import { sponsors } from './panels'
import { Crowd } from './spectators'
import { stands } from './stands'
import { square } from './square'
import { pitBuilding } from './pits'

const white=0xf0ece4,steel=0xb9bdbf,cobalt=0x31424b,red=0xba162a
const charcoal=0x27313b,frost=0xe2e4e3,amber=0xfcb343
const heading=(p:Section)=>Math.atan2(-p.tx,-p.tz)
export function pt(p:Section,d:number,r:number,forward=0):Point {
  return [p.x-p.tz*d+p.tx*forward,p.y+r,p.z+p.tx*d+p.tz*forward]
}
export function cross(s:number,d:number,r:number):Point {
  const p=circuit().at(s,d,r)
  return [p.x,p.y,p.z]
}
const placements=[
  [140,1],[242,0],[335,13],[516,12],[783,4],[909,2],[1045,6],[1139,7],[1224,3],[1281,0],
  [1352,10],[1442,8],[1506,1],[1870,3],[2037,11],[2140,5],[2305,4],[2397,0],[2539,7],
  [2606,9],[2729,1],[2877,12],[2957,3],[3046,4],[3142,2],[3251,8],[3400,1],
]
const spans=[
  [47,0],[148,1],[367,13],[652,3],[940,6],[1079,2],[1188,11],[1368,7],[1494,8],
  [1978,12],[2204,4],[2343,10],[2488,9],[2631,5],[2767,1],[2861,13],[3108,8],[3208,1],
] as const
function border(b:Sheets,mesh:Sheets,a:Section,c:Section,left:number,right:number,
  d:number,h:number,top:number,paint:number,mode=0,id=0,span=1,foot=0) {
  const sign=d<0?-1:1
  const from=pt(a,sign*(a.width*.5+Math.abs(d)),h)
  const to=pt(c,sign*(c.width*.5+Math.abs(d)),h)
  const lo=-sign*left/span,hi=-sign*right/span
  const A=pt(a,sign*(a.width*.5+Math.abs(d)-foot),top)
  const B=pt(c,sign*(c.width*.5+Math.abs(d)-foot),top)
  if(mode===2){
    mesh.quad(from,A,B,to,paint,mode,id,hi,top,lo,h)
    return
  }
  b.quad(from,A,B,to,paint,mode,id,hi,1,lo,0)
}

function gantry(b:Sheets,metal:Structure,s:number,style:number,grid=false) {
  const p=circuit().at(s)
  const r=p.width*.5+1.11,bottom=5.93,top=grid?8.04:7.62
  const at=(d:number,y:number,a=0)=>pt(p,d,y,a)
  for(const side of [-r,r]){
    for(const j of [-.53,.53]){
      metal.beam(at(side,-1.76,j),at(side,top+.05,j),.21,.21,cobalt)
      metal.beam(at(side+.647*(-Math.sign(side)),bottom,j),at(side,bottom-1.2,j),.14,.14,steel)
    }
    for(let i=0;i<7;i++){
      metal.beam(at(side,i,-.53),at(side,i+.69,.53),.081,.081,steel)
      metal.beam(at(side,i,.53),at(side,i+.69,-.53),.081,.081,steel)
    }
    b.quad(at(side-.31,.62,-.737),at(side-.31,bottom,-.737),
      at(side+.31,bottom,-.737),at(side+.31,.62,-.737),style%2?charcoal:red)
  }
  for(const j of [-.62,.62])for(const h of [bottom,top])metal.beam(at(-r,h,j),at(r,h,j),.135,.126,steel)
  for(let i=0;i<13;i++){
    const l=-r+2*r*i/13,m=l+2*r/13
    metal.beam(at(l,bottom,-.6),at(m,bottom,.6),.073,.074,steel)
    metal.beam(at(l,bottom,.6),at(m,top,.6),.098,.098,frost)
    metal.beam(at(l,top,.6),at(m,bottom,.6),.097,.095,frost)
  }
  b.quad(at(-r-.21,bottom,-.708),at(-r-.21,top,-.708),at(r+.21,top,-.708),at(r+.21,bottom,-.708),
    white,3,style)
  b.quad(at(r,bottom,.49),at(r,top,.49),at(-r,top,.49),at(-r,bottom,.49),charcoal,3,1)
  if(grid){
    for(let i=0;i<5;i++){
      const x=(i-2)*.745
      metal.box(...at(x,5.21,-.18),.69,1.445,.66,0x14191d,0,0,heading(p))
    }
    b.quad(at(-1.86,4.473,-.538),at(-1.86,5.961,-.538),
      at(1.86,5.961,-.538),at(1.86,4.473,-.538),0x171719,7,0,5,2)
    for(const sign of [-1,1]){
      metal.box(...at(sign*3.31,5.63),2.61,.15,.67,0xfdf1cf,2.4,0,heading(p))
      metal.beam(at(sign*r,top),at(sign*r,top+2.74),.066,.066,steel)
      metal.post(...at(sign*r,top+2.82),.166,.195,0xff3023,3.1)
    }
  }
}

function tunnel(b:Sheets,metal:Structure,p:Section,q:Section) {
  const at=(d:number,y:number)=>pt(p,d,y)
  const to=(d:number,y:number)=>pt(q,d,y)
  const s=p.s,t=q.s
  const seam=s%10<1.76
  const light=0xfde5bc
  function strip(x:number,y:number,dx:number,dy:number,color:number,mode=0,id=0) {
    b.quad(at(x,y),at(dx,dy),to(dx,dy),to(x,y),color,mode,id,t,dy,s,y)
  }
  strip(-5.77,5.81,5.77,5.81,0x3d4145)
  strip(-10.75,6.285,10.75,6.285,0x8c8b81,5)
  for(const k of [-1,1]){
    strip(k*10.74,6.28,k*6.81,4.635,0xcbb49e,5)
    strip(k*5.52,5.81,k*6.8,4.635,0x77766d,4)
    const window=k<0&&((s>1528&&s<1571)||(s>1720&&s<1852))&&!seam
    if(!window)strip(k*6.81,-.71,k*6.81,4.71,0xaaa49a,4)
    else{
      strip(k*6.81,3.91,k*6.81,4.73,0xabaaa7,4)
      strip(k*6.81,-.33,k*6.81,1.07,0x656969)
      strip(k*6.86,1.09,k*6.86,3.88,0x5e796f,9)
    }
    strip(k*4.24,5.527,k*4.75,5.527,0x252827)
    strip(k*4.62,5.42,k*4.38,5.42,light,8,2.15)
    strip(k*1.74,5.67,k*2.06,5.67,0x716c63)
    strip(k*6.24,1.023,k*6.27,1.104,0xe6b569,8,1.54)
    if(seam){
      metal.beam(at(k*6.71,.595),at(k*6.71,4.67),.19,.39,cobalt)
      metal.beam(at(k*6.71,4.61),at(k*5.47,5.73),.17,.34,cobalt)
      metal.beam(at(k*4.42,4.83),at(k*5.43,4.83),.117,.19,0xf9f5d7,2.14)
    }
  }
  if(seam)metal.beam(at(-5.6,5.7),at(5.6,5.7),.21,.33,0x56544a)
}

function portal(b:Sheets,metal:Structure,s:number,out:boolean){
  const p=circuit().at(s)
  const at=(d:number,h:number,f=0)=>pt(p,d,h,out?f:-f)
  const concrete=0xc8b8a4
  for(const x of [-7.78,7.78]){
    metal.box(...at(x,3.23),1.98,8.95,3.81,concrete,0,1.18,heading(p))
    metal.box(...at(x,2.56,2),1.07,4.91,.24,0x40555b,0,0,heading(p))
    metal.box(...at(x,2.62,2.16),.173,4.86,.083,0xf3c779,1.21,0,heading(p))
    metal.beam(at(Math.sign(x)*6.75,4.61,1.37),at(Math.sign(x)*5.69,5.86,1.37),.356,1.,concrete)
  }
  metal.box(...at(0,6.826),18.63,2.217,4.31,concrete,0,.84,heading(p))
  metal.box(...at(0,7.99),19.25,.171,4.91,white,0,0,heading(p))
  const k=out?-1:1
  b.quad(at(-k*7.03,5.982,2.27),at(-k*7.03,7.722,2.27),at(k*7.03,7.722,2.27),at(k*7.03,5.982,2.27),white,3,8)
  for(let j=-8;j<=8;j+=2)metal.post(...at(j,8.61),.071,1.08,steel)
  for(const y of [8.42,9.12])metal.beam(at(-8,y),at(8,y),.06,.06,cobalt)
}

function streetLights(t:Structure){
  const lap=circuit()
  for(let i=0;i<112;i++){
    const s=i*lap.length/112+12
    if(s>tunnelEntry-4&&s<tunnelExit+6)continue
    if(spans.some(([at])=>Math.abs(s-at)<2.1))continue
    const p=lap.at(s),side=(i&1)?1:-1
    const point=(h:number,d:number,y=0)=>pt(p,(p.width*.5+d)*side,h,y)
    const u=point(6.47,1.34),v=point(7.71,.612),tip=point(8.14,-1.25)
    t.beam(point(-1.05,1.34),u,.172,.172,cobalt)
    t.beam(u,v,.149,.15,steel)
    t.beam(v,tip,.119,.127,steel)
    t.beam(point(6.56,1.256),point(8.019,-.746),.065,.06,cobalt)
    t.box(...point(8.15,-1.47),1.217,.208,.528,0x526166,0,0,heading(p))
    t.box(...point(7.99,-1.47),1.042,.165,.454,i%4?0xffe4bd:0xfbfbff,4.53,0,heading(p))
    t.box(...point(8.286,-1.44),.812,.124,.426,cobalt,0,0,heading(p))
  }
}

/** The rectangular numbers face oncoming cars. Chevron boards along
 * the outside of each apex face across the track towards the exit. */
function brakingMarks(b:Sheets,metal:Structure){
  const lap=circuit()
  const corners=[[215,1,3],[765,-1,2],[892,1,1],[1122,1,2],[1250,-1,1],[1347,1,1],[1433,1,1],
    [2086,-1,4],[2365,-1,2],[2522,1,1],[2693,1,2],[2911,1,2],[3000,1,1]] as const
  for(const [station,sign,count] of corners){
    for(let j=0;j<count;j++){
      const s=station-50*(j+1)
      const p=lap.at(s)
      const side=-sign,d=side*(p.width*.5+.984)
      const at=(l:number,h:number,k=0)=>pt(p,d+l,h,k)
      const low=4.38,top=5.534
      metal.beam(at(0,1.021),at(0,top+.21),.089,.088,cobalt)
      const face=side*.38
      const left=Math.min(-face*4,-face),right=Math.max(-face*4,-face)
      for(const y of [low,top])metal.beam(at(0,y),at(-face*4,y),.09,.084,steel)
      b.quad(at(left,low,-.083),at(left,top,-.083),at(right,top,-.083),at(right,low,-.083),white,14,j)
      b.quad(at(right,low,.064),at(right,top,.064),at(left,top,.064),at(left,low,.064),cobalt)
    }
    for(let k=-2;k<=2;k++){
      const s=station+k*(station===1250?2.1:3.23)
      const p=lap.at(s)
      const across=-sign*(p.width*.5+.43)
      const at=(f:number,h:number)=>pt(p,across,h,f*sign)
      b.quad(at(-.44,1.12),at(-.44,2.01),at(.44,2.01),at(.44,1.12),white,14,sign===1?4:5)
    }
  }
}

export function temporaryWorks(){
  const b=new Sheets(172032),fences=new Sheets(28672),steelwork=new Structure()
  const lap=circuit()
  for(let i=0;i<lap.rows.length;i++){
    const p=lap.rows[i],q=lap.rows[(i+1)%lap.rows.length]
    const a=p.s,c=q.s||lap.length,s=(a+c)*.5
    const bore=s>tunnelEntry-1&&s<tunnelExit+1
    const easy=Math.abs(p.bend)<.032
    const [end,style]=placements.find(([bound])=>s<bound)!
    for(const k of [-1,1]){
      const line=(h:number,y:number,offset:number,color:number,mode=0,id=0,span=1,lean=0)=>
        border(b,fences,p,q,a,c,k*offset,h,y,color,mode,id,span,lean)
      const armco=easy||Math.sign(p.bend)===k
      const sponsor=!bore&&(s<193||s>2930||!armco||s<end-34)
      line(-.786,1.056,.62,armco?steel:0xe1d6c4,armco?1:0)
      const offset=k*(p.width*.5+.705),x=k*(q.width*.5+.705)
      b.quad(pt(p,offset-.105*k,1.057),pt(p,offset+.32*k,1.057),pt(q,x+.32*k,1.057),pt(q,x-.105*k,1.057),steel)
      if(sponsor){
        const low=k<0?1.046:s>140&&s<3108?1.04:.117
        const period=Math.round((s<196&&k>0?6.3:8.5)*100)/100
        const sid=k<0?style:style===1?8:style===0?1:(style+3)%13
        line(low,low+.951,.56,white,3,sid,period)
      }
      if(bore)continue
      // Bevelled, ribbed concrete on the inside of the corner, just
      // beyond the legal paint edge. It never protrudes under the tyres.
      if(Math.max(p.bend*k,q.bend*k)>.009){
        const toe=(r:Section,n:number,l:number)=>pt(r,k*(r.width*.5+n),l)
        const h=(r:Section)=>.023+.069*Math.min(1,Math.max(0,r.bend*k*61))
        b.quad(toe(p,.051,.006),toe(p,.192,h(p)),toe(q,.192,h(q)),toe(q,.051,.006),white,15,0,c,1,a)
        b.quad(toe(p,.192,h(p)),toe(p,.578,h(p)+.022),toe(q,.578,h(q)+.022),toe(q,.192,h(q)),white,15,0,c,3,a,1)
      }
      const reduced=k<0&&((s>308&&s<576)||(s>1891&&s<2286)||(s>2390&&s<2447)||(s>2649&&s<2696))
      const height=reduced?2.44:3.71
      line(1.04,height,.94,0x444e59,2)
      line(height,height+.057,.944,cobalt)
      if(!reduced){
        line(height+.057,height+.612,.946,cobalt,2,0,1,.411)
        line(height+.58,height+.64,.547,steel)
      }
      if((i&1)===0){
        const u=k*(p.width*.5+.991)
        steelwork.beam(pt(p,u,.97),pt(p,u,height+.119),.089,.079,cobalt)
        if(!reduced)steelwork.beam(pt(p,u,height+.063),pt(p,u-.445*k,height+.62),.079,.073,cobalt)
      }
      if((i%12)===0){
        const rail=k*(p.width*.5+.587)
        steelwork.box(...pt(p,rail,.587),.047,.38,.117,amber,1.12,0,heading(p))
      }
      const sidewalk=k*(p.width*.5+3.91),next=k*(q.width*.5+3.91)
      b.quad(pt(p,offset,.121),pt(p,sidewalk,.121),pt(q,next,.121),pt(q,x,.121),0xb2aba0,5,0,c,2.91,a)
    }
    if(bore)tunnel(b,steelwork,p,q)
  }
  for(const [s,style] of spans)gantry(b,steelwork,s,style,s===47)
  portal(b,steelwork,tunnelEntry,false)
  portal(b,steelwork,tunnelExit,true)
  streetLights(steelwork)
  brakingMarks(b,steelwork)
  pitBuilding(b,steelwork)
  square(b,steelwork)
  const crowd=new Crowd()
  stands(b,steelwork,crowd)
  return {b,fences,steelwork,crowd}
}

export function raceFurniture(root:Group,night:{value:number},clock:{value:number},
  packageData:import('./fabrication').Assembly){
  const atlas=sponsors(),start={value:-1}
  const mat=coating('Racing stripes, galvanised steel and woven wire',night,raceday(atlas,start,clock),true)
  const {meshes:[barriers,fence],seats,components}=packageData
  const crowd=Crowd.seats(seats!)
  const steelwork=Structure.components(components!)
  crowd.join(root,night,clock)
  const poles=steelwork.join(root,true)
  const batches=poles.batches.map(pageFittings)
  let fine=true
  const body=mount(root,barriers,mat,'Harbour · guard rails and gallery')
  const cage=mount(root,fence,mat,'Harbour · catch fence',false,false)
  pageMesh(body,55,679,239)
  pageMesh(cage,37,263,88)
  return {
    crowd,
    prepareView(camera:Camera){for(const select of batches)select(camera,fine)},
    update(high:boolean,lights:number){
      fine=high
      start.value=lights
      poles.light(night.value)
    },
    dispose(){
      body.geometry.dispose()
      cage.geometry.dispose()
      mat.dispose()
      crowd.dispose()
      poles.dispose()
      atlas.dispose()
      root.remove(body,cage)
    },
  }
}
