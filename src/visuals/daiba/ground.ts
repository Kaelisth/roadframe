import { type Sheets, type Point,random } from '../harbour/fabric'
import { type Structure, signs } from '../structure'
import type { Clearance } from './piers'

export function survey(raw:ArrayBuffer){
  if(raw.byteLength<20||new DataView(raw).getUint32(0)!==0x4a504e31)throw Error('Missing street survey')
  const counts=new Uint32Array(raw,4,4)
  let offset=20
  const groups=[6,4,7,4].map((stride,i)=>{
    const view=new Int16Array(raw,offset,counts[i]*stride)
    offset+=view.byteLength
    return view
  })
  if(offset!==raw.byteLength)throw Error('Incomplete street survey')
  const [trees,quays,roads,parking]=groups
  return {trees,quays,roads,parking}
}
const metal=0x4d6171,silver=0x9bb2bf,tar=0x38414b,sea=0x616c79,ochre=0xf1be59

function line(raw:Int16Array,i:number){
  const x=raw[i]/8,z=raw[i+1]/8
  const dx=raw[i+2]/8-x,dz=raw[i+3]/8-z,d=Math.hypot(dx,dz)
  const tx=dx/d,tz=dz/d
  const at=(s:number,v:number,h:number):Point=>[x+tx*s-tz*v,h,z+tz*s+tx*v]
  const yaw=Math.atan2(dx,dz)
  return {at,d,yaw}
}

function walls(city:Sheets,m:Structure,space:Clearance,data:Int16Array){
  for(let i=0;i<data.length;i+=4){
    const {at:v,d,yaw}=line(data,i)
    // The directed shoreline always puts water on the same side.
    city.quad(v(0,.224,-4.58),v(0,.224,.164),v(d,.224,.164),v(d,.224,-4.58),sea,18,0,d,4.67,0,0,.41)
    city.quad(v(0,-.871,.164),v(0,.249,.164),v(d,.249,.164),v(d,-.871,.164),0x9fa8aa,17,1,d,1)
    city.quad(v(0,-.867,-.289),v(0,-.867,.164),v(d,-.867,.164),v(d,-.867,-.289),metal)
    const n=Math.max(1,Math.round(d/9))
    if(d<5.28)continue
    const park=(i*7>>>2)%5<2
    if(park){
      for(const h of [.699,1.177])m.beam(v(0,-.84,h),v(d,-.84,h),.064,.075,silver)
    }
    for(let j=0;j<n;j++){
      const s=d*(j+.5)/n
      m.box(...v(s,.43,-2.56),.45,3.426,1.294,0x263743,0,0,yaw)
      m.box(...v(s,.58,-1.137),.179,.328,1.131,ochre,0,0,yaw)
      m.post(...v(s,-.21,.318),.265,.312,0x303645)
      if(park){
        for(let k=0;k<3;k++)m.box(...v(d*(j+k/3)/n,-.84,.724),.112,1.113,.113,metal,0,0,yaw)
      }
      if(j===0&&n>=4&&space.open(v(s,-1,0),.1,4.25,.42)){
        m.post(...v(s,-1,2.189),.154,4.249,metal)
        m.post(...v(s,-1,4.294),.474,.384,0xffe4b2,3.297)
        m.post(...v(s,-1,4.551),.541,.169,silver)
      }
    }
  }
}

/** Side streets belong to the scenery only. They never enter the race
 * corridor index. Keep all static surfacing below the lowest racing line. */
function frontage(g:Sheets,m:Structure,space:Clearance,raw:Int16Array){
  for(let i=0;i<raw.length;i+=7){
    const {at,d,yaw}=line(raw,i)
    const half=raw[i+4]/80,kind=raw[i+5],seed=raw[i+6]+i
    const pad=kind>1?2.164:kind===1?.845:.042
    const h=-.079+kind*.008+.006*random(seed)
    function strip(left:number,right:number,y:number,color:number,mode:number){
      const end=d+.247
      g.quad(at(-.247,left,y),at(-.247,right,y),at(end,right,y),at(end,left,y),
        color,mode,half,end,right,-.247,left)
    }
    if(kind>0)strip(-half-pad,half+pad,h-.033,0x85898a,17)
    strip(-half,half,h,kind===0?0xb1b1a8:tar,kind===0?17:16)
    if(kind<2||d<7.36)continue
    const n=Math.max(1,Math.ceil(d/37.3))
    for(let j=0;j<n;j++){
      const s=d*(j+.5)/n
      const sign=(i+j)%2===0?-1:1
      const side=(half+.444)*sign
      const spot=at(s,side,h)
      if(!space.open(spot,-.11,6.97,1.367))continue
      const arm=at(s,side-sign*1.191,6.94)
      m.beam(spot,at(s,side,6.718),.118,.126,metal)
      m.beam(at(s,side,6.679),arm,.103,.11,silver)
      m.box(...arm,.98,.154,.315,metal,0,0,yaw)
      m.box(...at(s,side-sign*1.191,6.818),.89,.116,.279,i%3?0xffd592:0xb5efff,3.39,0,yaw)
      if(j===0){
        m.box(...at(s,side,2.96),.178,.712,.432,0x166c77,.32,0,yaw)
        m.box(...at(s,side,3.108),.184,.192,.436,0xecebd4,.57,0,yaw)
      }
    }
  }
}

const enamel=[0xdcdad8,0x82878a,0xbbc3bf,0xd7d8d2,0x193451,0x344752,0xe2e3d7,0x202734,0x475e68,0xb34135]
function parking(g:Sheets,m:Structure,space:Clearance,raw:Int16Array){
  for(let i=0;i<raw.length;i+=4){
    const x=raw[i]/8,z=raw[i+1]/8,yaw=raw[i+2]/4096,s=raw[i+3]
    const c=Math.cos(yaw),a=Math.sin(yaw)
    const u=(w:number,d:number,h:number):Point=>[x+w*c+d*a,h,z-w*a+d*c]
    if(!space.open(u(0,0,0),.095,1.976,3.41))continue
    const floor=-.022+.013*random(s+5)
    g.quad(u(-1.359,-2.597,floor),u(-1.359,2.597,floor),u(1.359,2.597,floor),u(1.359,-2.597,floor),
      0x555b62,19,0,1,1)
    if(random(s)<.393)continue
    const paint=enamel[s%enamel.length]
    const high=random(s-4)>.82
    const h=high?1.76:1.336
    const w=1.767+.094*random(s)
    m.box(...u(0,0,.183),w*.937,.322,3.874,0x1a2128,0,0,yaw)
    m.box(...u(0,0,.637),w,.792,4.229,paint,0,0,yaw)
    m.box(...u(0,-.215,(h+.92)*.5),w*.891,h-.86,high?3.69:2.758,0x1a303f,.006,-1,yaw)
    m.box(...u(0,-.264,h),w*.903,.167,high?3.664:2.12,paint,0,0,yaw)
    if(s%7!==0)continue
    for(const r of signs){
      m.box(...u(r*.582,2.128,.837),.463,.123,.153,0xffffe4,.5,0,yaw)
      m.box(...u(r*.583,-2.128,.837),.484,.16,.135,0xff3715,.51,0,yaw)
    }
  }
}

export function waterfront(near:Sheets,city:Sheets,m:Structure,space:Clearance,bytes:ArrayBuffer){
  const parts=survey(bytes)
  walls(city,m,space,parts.quays)
  frontage(city,m,space,parts.roads)
  parking(near,m,space,parts.parking)
  return parts.trees.slice()
}
