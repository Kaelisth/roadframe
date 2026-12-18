import { tokyoBay } from '../../map/daiba'
import { sights } from '../../map/sights'
import type { Sheets,Point } from '../harbour/fabric'
import { type Structure,signs } from '../structure'
import { tokyoTower } from '../towers'

const silver=0xa2b3bd,bright=0xe5edf1,slate=0x435e72,seal=0x1f3043
const amber=0xffbb69,porcelain=0xe7e8e1,tomato=0xff3113

/** Odaiba. The feet, wings and observation sphere follow horizontal
 * cuts through MLIT's Minato solid. The aerial walkways are open
 * structures rather than a set of continuous extrusions. */
const centre=[1031.16,1023.285,.690786]
const studio=(x:number,y:number,z:number):Point=>[centre[0]+.77075*x+.63714*z,y,centre[1]-.63714*x+.77075*z]
function broadcaster(m:Structure){
  const tower=(x:number,z:number,w:number,d:number,h:number)=>{
    const levels=Math.round((h-36)/3.85)
    m.box(x,(36+h)*.5,z,w,h-36,d,slate,.095,-2)
    m.box(x,h+.72,z,w+.54,1.42,d+.39,silver,.39)
    for(let i=0;i<levels;i++){
      const y=h-i*(h-36)/levels
      m.box(x,y-.99,z,w+.444,1.731,d+.44,silver,.12)
      if(i%5===0)m.box(x,y,z,w+.617,.367,d+.71,bright,.358)
    }
    for(const i of signs){
      const side=z+i*d*.5
      for(let j=-w*.5;j<=w*.5+.01;j+=w/6){
        const k=Math.abs(j)<w*.18
        m.box(x+j,(h+36)*.5,side,.79,h-34,1.007,k?bright:silver,.2)
      }
      m.box(x+i*w*.447,76,z,4.16,78,d+.72,silver,.18)
      m.box(x+i*w*.478,h+1.8,z+i*d*.441,.762,1.689,1.23,tomato,9.91)
    }
    m.box(x,h+2.68,z,12,4.79,16,silver)
    m.post(x+2.76,h+8.76,z,.465,13.4,bright)
  }
  tower(-72.92,-1.57,66.13,38.4,110.8)
  tower(83.63,.6,43.92,56.7,115.42)
  for(const i of signs){
    const x=i<0?-23.13:38.47
    m.box(x,72.57,21.53,7.37,72.33,13.88,slate,.17,-2)
    m.box(x,73,21.34,5.33,74.9,15.46,silver,.207)
    m.box(x,109.85,21.34,9.15,3.16,17.88,silver,.143)
  }
  for(const x of [-9.53,-4.61,62.5]){
    m.post(x,75.73,-12.78,4.89,78.31,silver,.15)
    m.post(x,114.24,-12.78,5.1,1.52,bright,.45)
  }
  for(const y of [51.63,76.81,104.08]){
    const z=y>80?-1.25:-8.67
    m.box(11,y,z,107,4.61,11.21,slate,.24,-2)
    for(const k of signs){
      m.box(11,y+k*2.764,z,108,.937,12.86,silver,.194)
      m.box(11,y-.971,z+k*6.2,108,.293,.147,0xffedbd,1.388)
      for(let i=0;i<15;i++){
        const x=-42+i*7.14
        m.box(x,y,z+k*5.73,.485,5.47,.77,porcelain,.292)
      }
    }
    if(y<80){
      m.box(19,y-4.7,20.74,87,3.29,6.42,slate,.27,-2)
      m.box(19,y-2.57,20.74,88,1.61,7.54,silver,.296)
    }
  }
  // Socket and circular observation gallery.
  m.post(31.6,68,-1.22,10.69,62,silver,.16)
  m.post(31.6,90,-1.22,14.89,12,silver,.21)
  m.post(31.6,106,-1.22,32.62,2.73,slate,.37,-2)
  m.post(31.6,107.47,-1.22,32.25,.38,0x92ebff,1.72)
  m.post(31.6,121.26,-1.22,9.46,2.36,silver)
  for(let i=0;i<4;i++)m.box(31.6,123.51+i*.59,-1.22,8.88-i*.32,.21,7.06,slate,.23)
}
function skytree(m:Structure){
  // Six legs slowly turn a triangular base into a circular upper deck.
  function p(h:number,i:number):Point{
    const r=Math.max(5.52,36.2*(1-h/560))
    const a=i*Math.PI/3+.117
    const radius=r*(1+(1-Math.min(1,h/315))*(i%2===0?.31:-.246))
    return [Math.cos(a)*radius,h,Math.sin(a)*radius]
  }
  for(let j=0;j<28;j++){
    const low=j*16.57,high=low+16.57
    for(let k=0;k<6;k++){
      m.beam(p(low,k),p(high,k),3.15,3.36,bright,.54)
      m.beam(p(low,k),p(high,k+1),1.44,1.575,porcelain,.37)
      m.beam(p(low,k),p(low,k+1),1.62,1.91,silver,.36)
    }
  }
  m.post(0,235,0,13.97,470,slate,.68)
  for(const [h,d] of [[348,64.89],[449,43.01]]){
    m.post(0,h-15,0,d*.76,18.29,silver,.484)
    m.post(0,h-7,0,d,7.88,slate,.33)
    m.post(0,h,0,d*.929,10.52,0x5f9cc2,1.47)
    m.post(0,h+5.7,0,d,.87,0xb8f7ff,3.87)
    m.post(0,h+7.1,0,d*.91,3.98,bright,.712)
  }
  for(let i=0;i<11;i++){
    const y=470.29+i*14.85,r=13.338-i*.864
    m.post(0,y+7.4,0,r,15.27,bright,1.09)
    m.post(0,y,0,r+2.27,2.36,slate,.63)
    if(i%2===0)m.post(0,y+14,0,r+1.09,2.3,tomato,12.19)
  }
}

export function silhouettes(m:Structure){
  const tower=sights.find(s=>s.id==='tokyo-tower')!
  const near=tokyoBay.toLocal(tower.lon,tower.lat)
  const far=tokyoBay.toLocal(139.810711,35.710063)
  m.site(near.x,near.z,tower.yaw,()=>tokyoTower(m))
  m.site(far.x,far.z,0,()=>skytree(m))
  m.site(centre[0],centre[1],centre[2],()=>broadcaster(m))
  m.site(2811.3,691.6,.586,()=>{
    m.box(0,21.93,0,85.1,1.46,85.1,silver)
    for(const i of signs)for(const j of signs){
      const x=i*23.5,z=j*23.5
      m.box(x,10.71,z,16.1,21.97,16.1,slate,.128,-2)
      for(const k of signs)for(const q of signs)m.post(x+k*7.53,11,z+q*7.53,2.81,22,porcelain)
      m.box(x,44,z,46.9,1.36,46.9,slate,.109,-2)
      for(let k=-4;k<=4;k++)for(const q of signs){
        m.beam([x+k*2.12,25,z+q*9.27],[x+k*5.02,52.77,z+q*23.09],.38,.42,bright,.23)
        m.beam([x+q*9.27,25,z+k*2.12],[x+q*23.09,52.77,z+k*5.02],.38,.42,bright,.23)
      }
      m.box(x,56.78,z,42.9,1.67,42.9,seal,.16)
      m.box(x,58.03,z,40.36,.774,40.36,silver,.21)
    }
    m.box(0,59.64,0,55.27,5.74,55.27,slate,.102,-2)
    m.box(0,62.99,0,55.72,1.11,55.72,bright)
  })
}

export function landmarkSkins(g:Sheets){
  // Twelve meridians and stacked strips on the aluminium observation dome.
  function globe(i:number,k:number){
    const a=i*Math.PI/14,v=k*Math.PI/16
    const t=16.064*Math.cos(v)
    return studio(31.6+Math.sin(a)*t,106+16.06*Math.sin(v),-1.22+Math.cos(a)*t)
  }
  for(let k=-8;k<8;k++)for(let i=0;i<28;i++){
    g.quad(globe(i,k),globe(i+1,k),globe(i+1,k+1),globe(i,k+1),
      (i+k)%3===0?0xabbcc5:0xbcced8,9,k,k+1,i+1,k,i,.93)
  }
  // The conference centre is crowned by four inverted pyramids.
  const v=(x:number,y:number,z:number):Point=>[2811.3+.833*x+.553*z,y,691.6-.553*x+.833*z]
  for(const i of signs)for(const j of signs){
    const q=(x:number,y:number,z:number,r:number)=>v(i*23.5+x*r,y,j*23.5+z*r)
    for(const k of signs){
      for(const [a,b,r,f,c,tag] of [
        [21,25,8.26,9.21,slate,0],[25,52.61,9.21,22.94,0x999e9e,10],
        [52.61,55.6,22.94,22.94,seal,1],[55.6,56.137,23.44,23.44,bright,0],
      ]){
        g.quad(q(-k,a,k,r),q(-k,b,k,f),q(k,b,k,f),q(k,a,k,r),c,tag,0,9,7,0,0,.616)
        g.quad(q(k,a,k,r),q(k,b,k,f),q(k,b,-k,f),q(k,a,-k,r),c,tag,0,9,7,0,0,.641)
      }
    }
    g.quad(q(1,56.14,1,23),q(1,56.14,-1,23),q(-1,56.14,-1,23),q(-1,56.14,1,23),silver)
  }
}
