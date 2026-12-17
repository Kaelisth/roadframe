import type { Sheets,Point } from './fabric'
import type { Structure } from '../structure'

const white=0xf1e4cc,light=0xe5d4b6,cream=0xddcaad,honey=0xc3a884
const shadow=0xb29b80,glass=0x294552,slate=0x38565f,brass=0xbb9250
const jade=0x50756c,linen=0xf7d798,night=0x283944

function atelier(b:Sheets,ox:number,oy:number,oz:number,tx:number,tz:number){
  const at=(x:number,y:number,z:number):Point=>[ox+tx*x-tz*z,oy+y,oz+tz*x+tx*z]
  function wall(x:number,y:number,z:number,w:number,h:number,color:number,mode=0,i=0){
    b.quad(at(x-w/2,y,z),at(x-w/2,y+h,z),at(x+w/2,y+h,z),at(x+w/2,y,z),color,mode,i)
  }
  function block(x:number,y:number,z:number,w:number,h:number,d:number,color:number,mode=0,id=0){
    const l=x-w/2,r=x+w/2,u=z+d/2,v=z-d/2
    wall(x,y,u,w,h,color,mode,id)
    b.quad(at(l,y,v),at(l,y+h,v),at(l,y+h,u),at(l,y,u),color,mode,id,w,h)
    b.quad(at(r,y,u),at(r,y+h,u),at(r,y+h,v),at(r,y,v),color,mode,id,w,h)
    b.quad(at(r,y,v),at(r,y+h,v),at(l,y+h,v),at(l,y,v),color,mode,id,w,h)
    b.quad(at(l,y+h,u),at(l,y+h,v),at(r,y+h,v),at(r,y+h,u),color)
    b.quad(at(l,y,v),at(l,y,u),at(r,y,u),at(r,y,v),shadow)
  }
  function round(x:number,y:number,z:number,r:number,h:number,R:number,color:number,n=12,mode=0){
    const p=(i:number,l:number,a:number)=>at(x+Math.cos(i*6.2831853/n)*a,y+l,z+Math.sin(i*6.2831853/n)*a)
    for(let j=0;j<n;j++)
      b.quad(p(j,0,r),p(j,h,R),p(j+1,h,R),p(j+1,0,r),color,mode,1)
  }
  function arch(x:number,y:number,z:number,r:number,h:number,col:number,sill=1){
    wall(x,y,z,r*2,h,glass,9)
    for(const s of [-1,1]){
      block(x+s*(r+.128),y,z+.089,.246,h,.25,col)
      block(x+s*(r+.126),y+h-.19,z+.15,.454,.214,.431,white)
      block(x+s*(r*.495),y,z+.086,.069,h,.07,brass)
    }
    const dy=y+h
    function arc(i:number,size:number,front:number) {
      const t=Math.PI*i/13
      return at(x+Math.cos(t)*size,dy+Math.sin(t)*size,z+front)
    }
    for(let i=0;i<13;i++){
      const tone=i===6?white:i%2?light:col
      b.quad(arc(i,r,.22),arc(i,r+.26,.22),arc(i+1,r+.26,.22),arc(i+1,r,.22),tone)
      b.quad(arc(i,r,.22),arc(i,r,0),arc(i+1,r,0),arc(i+1,r,.22),shadow)
      b.quad(arc(i,r,.0),arc(i+1,r,.0),at(x,dy,z),at(x,dy,z),glass,9)
      if(i%2===1)b.quad(at(x,dy,z+.078),arc(i-.084,r,.078),arc(i+.084,r,.078),at(x,dy,z+.078),brass)
    }
    block(x,dy+r+.012,z+.275,.339,.45,.197,white)
    block(x,y+h-.043,z+.071,r*2,.115,.15,brass)
    block(x,y,z+.079,.085,h,.14,brass)
    if(sill){
      block(x,y-.168,z+.128,2*r+.817,.204,.65,col)
      for(let j=-5;j<=5;j++)
        round(x+r*j/5,y-.099,z+.405,.047,.71,.037,honey,5)
      block(x,y+.591,z+.416,2*r+.326,.144,.231,col)
    }
  }
  function pier(x:number,y:number,z:number,h:number,r:number){
    block(x,y,z,r*3.68,.33,r*3.68,honey)
    block(x,y+.33,z,r*2.88,.58,r*2.88,light)
    round(x,y+.91,z,r*1.18,.154,r*1.26,white)
    round(x,y+1.03,z,r,h-1.81,r*.838,white,10)
    round(x,y+h-.78,z,r*.91,.244,r*1.229,honey,9)
    block(x,y+h-.54,z,r*3.19,.292,r*3.19,white)
    block(x,y+h-.25,z,r*4.02,.254,r*3.66,light)
  }
  function dome(x:number,y:number,z:number,r:number,h:number){
    const rings=[[0,.951,slate],[.081,1.04,brass],[.144,1.02,jade],[.409,.858,jade],
      [.665,.681,jade],[.818,.427,slate],[.87,.337,brass],[.907,.347,jade],[1,.162,brass]]
    for(let j=0;j+1<rings.length;j++){
      const [a,u,c]=rings[j],[e,v]=rings[j+1]
      round(x,y+h*a,z,r*u,(e-a)*h,r*v,c,18)
    }
    // Leaded meridians and a lantern with a gilded finial.
    for(let i=0;i<12;i++)for(let j=2;j<=5;j++){
      const point=(q:number,k:number)=>{
        const [a,u]=rings[q],theta=i*Math.PI/6+k*.017
        return at(x+Math.cos(theta)*(r*u+.079),y+h*a,z+Math.sin(theta)*(r*u+.079))
      }
      b.quad(point(j,1),point(j+1,1),point(j+1,-1),point(j,-1),0x9c9872)
    }
    round(x,y+h,z,r*.176,.886,r*.163,jade)
    round(x,y+h+.886,z,r*.213,.573,.133,brass)
    round(x,y+h+1.459,z,.102,1.739,.023,brass,7)
    round(x,y+h+2.531,z,.115,.211,.171,linen,8,8)
  }
  return {at,block,wall,round,arch,pier,dome}
}

function casino(b:Sheets,steel:Structure){
  // Origin on the square façade. Horizontal axis follows the surveyed
  // end wall. The curving carriageway grazes the south end of the façade.
  const {block,arch,at,pier,dome,wall,round}=atelier(b,539.25,41.946,-461.74,-.601815,.798636)
  block(0,-.53,1.39,32.7,15.73,2.46,cream)
  for(const x of [-12.6,-6.2,0,6.2,12.6]){
    const wide=x===0?2.2:1.824
    arch(x,.316,2.72,wide,4.54,honey,0)
    arch(x,8.378,2.756,wide,3.174,white)
    block(x,7.64,2.79,4.963,.334,1.12,white)
    wall(x,2.955,2.856,wide*1.83,.147,linen,8,1.71)
  }
  for(let i=-2;i<=3;i++){
    const x=i*6.29-3.145
    pier(x,0,3.283,7.264,.433)
    pier(x,7.873,3.203,6.75,.358)
    if(i!==3){
      round(x,14.925,3.085,.637,.874,.482,white)
      round(x,15.827,3.085,.516,.896,.234,light)
      round(x,16.718,3.085,.297,.395,.113,brass)
    }
  }
  for(const h of [7.125,7.519,14.261,14.867,15.328])block(0,h,2.236,33.78,.303,3.236,h===7.125?honey:white)
  block(0,14.43,3.92,16.52,2.439,.141,night)
  wall(0,14.606,4.021,16.29,2.066,white,3,14)
  // The three projecting arches shelter the front entrance and carriage steps.
  for(let i=0;i<5;i++)block(0,i*.139-.431,4.521,18.48,.149,7.38-i*.616,0xd5c7b4)
  for(let i=0;i<4;i++)pier(-8.71+i*5.81,.296,6.21,5.19,.27)
  block(0,5.43,4.322,18.79,.467,4.06,slate)
  block(0,5.782,4.629,19.32,.223,4.09,brass)
  block(0,5.876,4.647,18.88,.371,3.82,jade)
  for(const x of [-13.473,13.473]){
    block(x,13.672,-1.229,7.87,6.811,7.79,light)
    block(x,19.877,-1.229,8.64,.636,8.49,white)
    block(x,20.516,-1.229,7.89,.486,7.92,shadow)
    for(const k of [-1,1]){
      pier(x+k*3.16,14.969,2.962,5.05,.238)
      arch(x+k*1.39,15.861,2.791,.741,2.362,cream)
    }
    dome(x,20.849,-1.229,4.286,6.823)
    for(const d of [-1,1])dome(x+d*3.57,20.44,2.367,.717,.961)
  }
  block(0,15.048,-.561,11.148,4.566,6.991,cream)
  for(const x of [-4.081,-2.921,2.921,4.081])pier(x,16.822,3.331,3.288,.241)
  block(0,19.967,.683,10.932,.573,6.489,white)
  for(const k of [-1,1])steel.beam(at(k*5.994,20.445,3.739),at(0,22.873,3.739),.374,.606,light)
  wall(0,16.808,4.012,4.652,4.652,white,10)
  round(0,20.32,-1.934,3.92,2.456,2.718,slate)
  round(0,22.765,-1.934,.658,1.318,.395,honey)
  // Garnier wing, copper roof and the ends visible from the harbour.
  block(0,16.109,-33.7,22.37,4.09,15.88,slate)
  dome(0,18.093,-35.21,8.167,5.082)
  for(const sign of [-1,1])dome(sign*13.61,14.917,-32.48,3.892,4.221)
  steel.beam(at(0,23.82,0),at(0,30.23,0),.101,.096,brass)
  for(let j=0;j<6;j++){
    const k=j*.674,h=30.1-.035*j,side=Math.sin(.91*j)*.23
    const next=Math.sin(.91*(j+1))*.23
    for(let r=0;r<2;r++)b.quad(at(k,h-1.16-r*1.15,side),at(k,h-r*1.15,side),
      at(k+.674,h-r*1.15-.035,next),at(k+.674,h-1.202-r*1.15,next),r?white:0xc20927)
  }
}

function palace(b:Sheets) {
  // Place du Casino ends against the rounded Hôtel de Paris. Recess the
  // rotunda into the measured plan so that the galleries stay on the plot.
  const {at,dome,round}=atelier(b,502.1,42.13,-428.8,.796,.605)
  for(let j=0;j<9;j++){
    const y=j*3.599
    round(0,y,0,10.3,.267,10.3,light,36)
    round(0,y+.267,0,9.56,3.335,9.56,cream,36)
    for(let i=0;i<14;i++){
      const a=.033+Math.PI*i/14,k=Math.PI/14
      const arc=(t:number,h:number,r:number)=>at(Math.cos(t)*r,y+h,Math.sin(t)*r)
      b.quad(arc(a+.018,.456,9.68),arc(a+.018,3.095,9.68),arc(a+k-.023,3.095,9.68),arc(a+k-.023,.456,9.68),glass,9)
      b.quad(arc(a,.351,10.23),arc(a,1.141,10.23),arc(a+k,1.141,10.23),arc(a+k,.351,10.23),brass,11,0,2.08)
      round(Math.cos(a)*9.82,y+.156,Math.sin(a)*9.82,.167,3.44,.131,white,6)
    }
  }
  round(0,32.325,0,10.83,.626,10.93,light,36)
  round(0,32.932,0,10.899,.331,11.16,brass,36)
  dome(0,33.14,0,10.327,9.728)
  dome(-49.96,30.37,-11.2,5.74,5.835)
  dome(-57.23,30.57,5.71,4.222,5.932)
}

export function square(b:Sheets,steel:Structure){
  casino(b,steel)
  palace(b)
  parvis(b,steel)
}

function parvis(b:Sheets,steel:Structure){
  const {at,round}=atelier(b,510.82,41.962,-483.62,-.601815,.798636)
  const pool=0x55959a
  // Inlaid square. Stop the paving at the fence, not across the public
  // roadway. Changes of stone around the reflecting basin mark the runnels.
  b.quad(at(-21,.091,-27),at(-17,.081,19),at(10,.134,10),at(19,.132,-29),0xd0bc9e,5,0,32,49)
  function row(radius:number,y:number,width:number,color:number,slices=48) {
    function q(i:number,r:number,h:number){
      const a=i*Math.PI*2/slices
      return at(r*Math.cos(a),h,r*Math.sin(a))
    }
    for(let i=0;i<slices;i++){
      const j=i+1
      b.quad(q(i,radius,y),q(i,radius-width,y),q(j,radius-width,y),q(j,radius,y),color)
      if(y>.2)b.quad(q(i,radius,.04),q(i,radius,y),q(j,radius,y),q(j,radius,.04),color)
    }
  }
  for(let i=0;i<4;i++)row(8.49+i*.93,.148+i*.002,.147,0x997654)
  row(7.69,.21,2.14,white)
  row(6.478,.348,.941,shadow)
  row(5.87,.521,.653,light)
  row(5.335,.406,5.355,pool)
  round(0,.416,0,.81,1.214,.19,brass)
  round(0,1.63,0,1.889,.207,2.077,brass)
  for(let j=0;j<24;j++){
    const a=j*2*Math.PI/24
    const point=(q:number,h:number)=>at(q*Math.cos(a),h,q*Math.sin(a))
    const head=point(4.787,.524)
    steel.post(...head,.173,.279,brass)
    let p=head
    for(let i=1;i<=7;i++){
      const t=i/7,end=point(4.787-3.47*t,.55+t*2.93-t*t*2.99)
      steel.beam(p,end,.049,.053,0x9bc6ca,.83)
      p=end
    }
    if(j%3)continue
    steel.post(...point(6.02,.561),.222,.074,linen,1.88)
  }
  for(const [x,z] of [[-15.73,-23.41],[-14.61,-12.164],[12.91,-21.534],[9.1,-9.64],[-11.19,8.18]]){
    round(x,.061,z,1.071,.656,1.384,honey)
    round(x,.717,z,1.52,.217,1.548,light)
    round(x,.927,z,1.4,1.433,.917,0x476237)
    round(x,2.36,z,.957,.592,.073,0x618641)
    for(let j=0;j<14;j++){
      const a=j*2.39993
      const f=at(x+Math.cos(a)*1.17,1.74+.43*Math.sin(j*5.69),z+Math.sin(a)*1.17)
      steel.post(...f,.243,.293,[0xd32d68,0xec9755,0xf8777b][j%3])
    }
  }
  for(const [x,z] of [[13.08,-15.1],[-15.84,-14.46],[-13.92,2.74],[7.41,5.89]]){
    round(x,.056,z,.398,.775,.34,night)
    round(x,.831,z,.168,3.872,.111,night)
    round(x,4.7,z,.47,.754,.648,linen,8,8)
    round(x,5.454,z,.711,.667,.041,night)
    for(const sign of [-1,1]){
      round(x+sign*.914,4.085,z,.313,.713,.411,linen,8,8)
      round(x+sign*.914,4.795,z,.486,.396,.051,night)
      steel.beam(at(x,3.32,z),at(x+sign*.914,4.15,z),.092,.084,night)
    }
  }
}
