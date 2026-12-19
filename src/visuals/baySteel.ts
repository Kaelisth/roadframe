import { bayLevel,bayPoint,bayST,pointST,type BayWay } from '../map/bayBridge'
import { islandRoadGap } from '../map/islandRamps'
import { signs, type Structure,type Point3,lerp } from './structure'

const steel=0x798f99, edge=0xbfcad0, shadow=0x374b57, joint=0x566b78
const stone=0xb8b2a6, concrete=0x868787, warm=0xffd297, cool=0xe0f5ff
const signal=0xff341c, white=0xc5cacf

/** Positions are metric offsets in the local frame. On the sweeping
 * Skyway a section normal can point up or down the longitudinal grade. */
export function member(u:number,t:number,y:number,way:BayWay='west'):Point3 {
  const p=bayPoint(u,way,t)
  return [p.x,bayLevel(t?bayST(p.x,p.z).u:u,way)+y,p.z]
}
function between(b:Structure,a:Point3,c:Point3,w:number,h:number,tint:number,e=0,margin=.01){
  const d=margin/Math.max(.05,Math.hypot(c[0]-a[0],c[1]-a[1],c[2]-a[2]))
  b.beam(lerp(a,c,-d),lerp(a,c,1+d),w,h,tint,e)
}
function yaw(u:number,way:BayWay){
  const a=bayPoint(u-1,way),c=bayPoint(u+1,way)
  return Math.atan2(c.x-a.x,c.z-a.z)
}
function box(b:Structure,u:number,t:number,level:number,w:number,h:number,d:number,c:number,e=0,way:BayWay='west',rock=0) {
  const p=member(u,t,0,way)
  b.box(p[0],level,p[2],w,h,d,c,e,rock,yaw(u,way))
}

// The two continuous cables comprise six fitted, asymmetric parabolas.
// The inner side spans terminate on a massive central anchorage.
export const cables=[
  [-138,257.4,54.28,-4.6,90.67],
  [257.4,962.8,140.77,-270.28,283.816],
  [962.8,1296,154.1,-143.2,70.3],
  [1389,1722.4,81.2,7.85,65.05],
  [1722.4,2427.6,154.326,-297.152,282.562],
  [2427.6,2780,140.99,-160.54,76.52],
]
export const saddles:[[number,number],[number,number],[number,number],[number,number]]=[
  [257.4,141.25],[962.8,154.8],[1722.4,154.8],[2427.6,141.25],
]

/** Open portal frame. Keep the box sections outside the five traffic
 * lanes on both levels, including the diagonal head struts. */
function tower(b:Structure,u:number,top:number) {
  const h=bayLevel(u),colour=0x9caeb4
  const p=(x:number,y:number):Point3=>{
    const a=member(u,x,0)
    return [a[0],y,a[2]]
  }
  box(b,u,0,1.36,36,4.7,14.4,concrete)
  box(b,u,0,4.54,32.7,2.16,11.9,stone)
  for(const s of signs){
    const out=(y:number)=>(10.99+Math.max(0,h-y)*.035)*s
    const foot=out(5.5)
    box(b,u,foot,6.25,5.62,2.36,7.27,joint)
    for(const [y,v] of [[7,h-11],[h-11,h+10],[h+10,top-1]]){
      const w=y<9?3.72:3.39
      b.beam(p(out(y),y),p(out(v),v),w,3.62,colour,.03)
      for(const a of signs)for(const f of signs){
        const u1=u+f*1.81
        b.beam(member(u1,out(y)+a*(w*.5-.12),y-h),member(u1,out(v)+a*(w*.5-.12),v-h),
          .32,.37,edge,.05)
      }
      for(let t=y+2;t<v-.1;t+=4.36){
        box(b,u,out(t),t,w+.06,.106,3.73,steel)
        box(b,u,out(t),t+.29,w+.09,.11,3.76,joint)
      }
    }
    box(b,u,out(h),top-1.2,4.23,1.87,4.19,steel)
    box(b,u,out(h),top+.34,3.7,1.38,4.02,edge,.11)
    box(b,u,out(h),top+1.39,3.24,.71,3.37,shadow)
    box(b,u,out(h),top+2.24,.36,1.45,.36,joint)
    box(b,u,out(h),top+3.11,.59,.51,.59,signal,8.5)
    for(const d of signs){
      box(b,u+d*2.08,out(h),h+10.68,1.45,.47,.69,warm,2.49)
      box(b,u+d*2.04,out(h),top-3.64,.8,.33,.48,cool,2.05)
    }
  }
  const panels=(from:number,to:number,n:number)=>{
    for(let i=0;i<n;i++){
      const a=from+i*(to-from)/n,c=from+(i+1)*(to-from)/n
      const w=9.74+Math.max(0,h-a)*.035,v=9.74+Math.max(0,h-c)*.035
      for(const side of signs){
        b.beam(p(side*w,a),p(-side*v,c),.95,1.02,steel,.09)
        for(const d of signs){
          b.beam(member(u+d*.53,side*w,a-h),member(u+d*.53,-side*v,c-h),.135,.98,colour,.08)
        }
      }
      box(b,u,0,c,v*2+.31,1.03,1.84,steel)
      for(const d of signs)box(b,u,0,c+d*.54,v*2+.37,.2,2.14,edge,.06)
      box(b,u,0,(a+c)/2,1.74,1.47,1.34,colour)
      for(const side of signs)box(b,u,side*v,c,2.3,2.7,2.14,colour)
    }
  }
  panels(8,h-11,2)
  panels(h+10.8,top-3.4,3)
  for(const y of [h-11,h+10.7,top-3.5]){
    box(b,u,0,y,22.63,1.89,2.18,steel,.04)
    box(b,u,0,y-1.01,22.71,.23,2.6,edge)
    box(b,u,0,y+.92,22.72,.41,2.56,edge)
  }
  for(const side of signs) b.beam(p(9.41*side,h+6.54),p(6.23*side,h+10.03),1.86,.72,colour)
}

function anchor(b:Structure){
  const u=1342.57,h=bayLevel(u)
  box(b,u,0,(h-12)*.5,33.2,h-8,61.13,concrete)
  box(b,u,0,1.17,37.6,4.58,65.51,shadow)
  for(let y=6;y<h-12;y+=4.28)box(b,u,0,y,33.47,.36,61.36,stone)
  box(b,u,0,h-10.04,34.27,1.84,62.4,stone)
  for(const s of signs){
    box(b,u,13.46*s,h-1.26,6.06,16,61.08,stone)
    box(b,u,13.46*s,h+6.73,6.55,.66,62.2,white)
    for(let i=-3;i<=3;i++){
      box(b,u+i*8.33,10.38*s,h-1,.58,14.6,1.05,concrete)
      box(b,u+i*8.33,10.26*s,h+5.17,.62,.27,4.05,warm,3.1)
      box(b,u+i*8.33,16.51*s,h-3,.51,17.22,1.3,white)
    }
    for(const d of signs){
      box(b,u+28*d,s*13.31,h+7.91,5.26,1.77,5.27,concrete)
      box(b,u+28*d,s*13.31,h+9.11,.36,1.31,.32,signal,8.38)
      b.beam(member(u+29*d,s*12.55,3.7),member(u+54*d,s*10.47,1.61),1.8,1.4,steel)
    }
  }
}

export function suspension(b:Structure,start:number,end:number){
  for(const [u,h] of saddles) if(u>=start&&u<end)tower(b,u,h)
  if(1343>=start&&1343<end)anchor(b)
  for(const [x,z,h,g,k] of cables){
    const n=Math.round((z-x)/14.42)
    for(const s of signs){
      const cable=(i:number)=>{
        const t=i/n,u=x+(z-x)*t
        return member(u,s*10.41,h+t*(g+t*k)-bayLevel(u))
      }
      for(let i=0;i<n;i++){
        const u=x+(z-x)*i/n
        if(u<start||u>=end)continue
        const a=cable(i),c=cable(i+1)
        b.rod(a,c,.87,steel,.23)
        b.rod(lerp(a,c,0),lerp(a,c,.091),1.06,shadow,.24)
        if(!i)continue
        for(const d of signs){
          const from=member(u+d*.27,s*10.41,a[1]-bayLevel(u)-.05)
          const to=member(u+d*.27,s*10.45,-.67)
          b.beam(from,to,.119,.123,colourCable(s),s===-1?-1:.19)
        }
        box(b,u,s*10.42,bayLevel(u)+.15,.74,1.64,1.14,steel,.15)
      }
    }
  }
}
const colourCable=(side:number)=>side===-1?0xb5c6cd:0x97aab2

/** Five lanes, a rolled-steel edge, and a second open-web deck beneath.
 * Each station is constructed in its own tangent plane. */
function highwayLamp(b:Structure,u:number,s:number,way:BayWay,modern:boolean) {
  const at=(x:number,y:number)=>member(u,x*s,y,way)
  const paint=modern?white:steel
  const h=modern?11.03:10.25
  const x=modern?(u<3610?9.49:11.74):10
  b.beam(at(x,.25),at(x,1.56),.42,.43,joint)
  b.rod(at(x,1.56),at(x,h-.77),.17,paint,.22)
  b.rod(at(x,h-.77),at(x-.51,h),.18,paint,.23)
  b.rod(at(x-.51,h),at(x-2.59,h+.87),.15,paint,.22)
  b.rod(at(x-2.59,h+.87),at(x-3.51,h+.87),.12,paint,.25)
  b.rod(at(x,h-1.92),at(x-1.63,h+.43),.078,joint,.24)
  const shade=at(x-3.72,h+.87),light=at(x-3.72,h+.68)
  const angle=yaw(u,way)
  b.box(...shade,1.44,.31,.6,joint,.1,0,angle)
  b.box(...light,1.19,.17,.55,modern?cool:warm,6.25,0,angle)
}

// Test the full run of the kerb, not just the final merge vertex.
// Steel beneath the joint continues to support both ribbons of asphalt.
function atExit(u:number,v:number,side:number,way:BayWay){
  if(v<3115||u>3630||side!==(way==='west'?-1:1))return false
  const n=Math.max(1,Math.ceil((v-u)*.4))
  for(let i=0;i<=n;i++){
    const d=u+(v-u)*i/n
    const p=bayPoint(d,way,side*(d>=3600?11.64:9.27))
    const q=bayST(p.x,p.z)
    if(islandRoadGap(q.u,q.t)<3.82)return true
  }
  return false
}

function steelDeck(b:Structure,start:number,end:number,way:BayWay) {
  const lower=way==='east'
  const n=Math.ceil((end-start)/14.56)
  for(let i=0;i<n;i++){
    const u=start+(end-start)*i/n,v=start+(end-start)*(i+1)/n
    const a=(x:number,y:number)=>member(u,x,y,way)
    const z=(x:number,y:number)=>member(v,x,y,way)
    between(b,a(0,-.52),z(0,-.52),20.81,.73,lower?steel:joint,.088,.1)
    for(const s of signs){
      const span=(x:number,y:number,w:number,h:number,c:number,e=0)=>{
        between(b,a(x*s,y),z(x*s,y),w,h,c,e)
      }
      if(atExit(u,v,s,way))continue
      span(9.74,.04,1.71,.48,concrete,.09)
      span(9.21,.29,.48,.83,stone,.098)
      span(9.21,.77,.32,.186,edge,.13)
      span(9.38,.97,.16,.15,steel,.24)
      span(10.47,-.68,.84,1.01,steel,.16)
      span(10.48,-1.26,.84,.16,colourCable(s),.08)
      for(let k=0;k<4;k++){
        const d=u+(v-u)*k/4
        b.beam(member(d,9.39*s,.69,way),member(d,9.39*s,1.06,way),.16,.15,joint)
        b.beam(member(d,9*s,.54,way),member(d+.17,9*s,.54,way),.063,.103,
          (way==='east')===(s<0)?0xffbe5e:white,1.22)
      }
      if(!lower&&u>=-295&&u<2912){
        // Hinge plates and side lattice. The oblique stays alternate
        // so the inclined flanges form a continuous V on the elevation.
        const up=a(10.45*s,-.68),low=a(10.45*s,-8.88)
        b.beam(up,low,.56,.5,joint,.19)
        b.beam(lerp(up,z(10.45*s,-.68),.5),low,.51,.38,steel,.14)
        b.beam(lerp(up,z(10.45*s,-.68),.5),z(10.45*s,-8.88),.51,.38,steel,.14)
        for(const d of [-.68,-8.88])box(b,u,10.48*s,bayLevel(u)+d,1.05,1.35,1.46,joint)
        b.beam(a(s*10.03,-1.08),a(s*7.36,-3.2),.4,.37,steel,.18)
        b.beam(a(s*7.34,-1.19),a(s*10.09,-3.37),.28,.27,edge,.24)
      }
    }
    if(!lower&&u<2912){
      b.beam(a(-10.36,-1.43),a(10.36,-1.43),.42,1.12,steel,.116)
      b.beam(a(-10.36,-2.01),a(10.36,-2.01),.93,.16,edge,.087)
      for(const s of signs){
        b.beam(a(s*10,-1.07),z(-s*10,-1.07),.34,.29,joint,.155)
        const r=s*5.46
        b.beam(a(r,-1.2),z(r,-1.2),.19,.21,shadow,.16)
        b.beam(a(r,-2.2),member(u+.62,r,-2.2),.51,.39,joint)
        b.beam(member(u+.63,r,-2.18),member(u+3.19,r,-2.18),.31,.174,cool,4.3)
      }
    }
  }
  if(!lower&&(start<2912||start>=3086)){
    for(let i=Math.ceil(start/36);i*36<end;i++)
      if(Math.abs(i*36-1342)>38&&!atExit(i*36-2,i*36+2,i%2?-1:1,way))b.fixture(()=>highwayLamp(b,i*36,i%2?-1:1,way,false))
  }
}

function pillar(b:Structure,u:number,way:BayWay) {
  const h=bayLevel(u,way),top=h-5.23
  if(top<2.32)return
  box(b,u,0,.7,19.63,3.26,8.95,concrete,0,way)
  for(const s of signs){
    const p=member(u,s*5,0,way),q=member(u,s*6.83,0,way)
    b.beam([p[0],1,p[2]],[q[0],top,q[2]],4.92,5.2,white,.1)
  }
  box(b,u,0,top,19.72,2.37,6.01,white,.12,way)
  box(b,u,0,top-.84,20.41,.59,6.67,concrete,.11,way)
}

function skyway(b:Structure,start:number,end:number,way:BayWay) {
  const n=Math.ceil((end-start)/12.35)
  for(let j=0;j<n;j++){
    const u=start+(end-start)*j/n,v=start+(end-start)*(j+1)/n
    const span=(x:number,y:number,w:number,h:number,c:number,e=0)=>
      between(b,member(u,x,y,way),member(v,x,y,way),w,h,c,e,.12)
    const lip=way==='west'?-1:1,wide=u>=3600&&u<6250
    span(0,-.84,21.35,1.06,white,.14)
    span(0,-2.69,14.72,3.52,concrete,.13)
    for(const s of signs) {
      if(atExit(u,v,s,way))continue
      const wall=wide?11.64:9.44
      span(s*(wall+8.35)*.5,-.1,wall-8.26,.37,concrete,.05)
      span(s*wall,.21,.61,1.24,white,.126)
      span(s*wall,.868,.41,.13,steel,.19)
      span(s*(wall+.08),1.184,.13,.15,edge,.21)
      if(wide&&lip===s){
        span(s*(wall+1.28),-.42,2.95,.51,stone,.14)
        span(s*(wall+2.67),.9,.12,.11,white,.23)
      }
      for(let i=0;i<3;i++){
        const d=u+(v-u)*i/3
        b.beam(member(d,s*(wall+.08),.87,way),member(d,s*(wall+.08),1.21,way),.14,.14,joint,.14)
        if(wide&&lip===s)b.beam(member(d,s*(wall+2.67),-.4,way),member(d,s*(wall+2.67),.93,way),.13,.12,steel,.11)
      }
    }
  }
  for(let i=Math.ceil(start/32);i*32<end;i++){
    const u=i*32
    if(u>=3420&&!atExit(u-2,u+2,way==='west'?-1:1,way))b.fixture(()=>highwayLamp(b,u,way==='west'?-1:1,way,true))
  }
  for(let i=Math.ceil(start/113);i*113<end;i++){
    const u=i*113
    if(u>4352||u>3555&&u<3720)pillar(b,u,way)
  }
}

export function bridgeBed(b:Structure,start:number,end:number) {
  if(start<3250){
    steelDeck(b,start,end,'west')
    steelDeck(b,start,end,'east')
  }else for(const way of ['west','east'] as const)skyway(b,start,end,way)
}

/** The east span is self-anchored: the cable planes twist from the
 * outside of each deck into four shafts between them. The observed cable
 * sections below use the tower-aligned frame, not the west-span bearing. */
export function eastSpan(b:Structure){
  const a=.247,c=Math.cos(a),s=Math.sin(a),angle=2.43916-a
  const at=(x:number,z:number,y:number):Point3=>{
    const p=pointST(3894.25+c*x-s*z,75.4+s*x+c*z)
    return [p.x,y,p.z]
  }
  const pad=(x:number,z:number,y:number,w:number,d:number,h:number,k:number,e=0)=>b.box(...at(x,z,y),w,h,d,k,e,0,angle)
  pad(0,0,1.07,34,39,5.79,concrete)
  pad(0,0,4.3,29,34,2.07,stone)
  pad(0,0,8.5,23,25,6.32,white)
  const foot=(y:number)=>3.41+Math.max(0,160-y)*.023
  for(const i of signs)for(const j of signs){
    const leg=(y:number,w=0,d=0)=>at(i*(foot(y)+w),j*(foot(y)+d),y)
    for(const [bottom,top] of [[11,54],[54,101],[101,142],[142,159]]){
      b.beam(leg(bottom),leg(top),3.74,3.85,white,.087)
      for(const side of signs){
        b.beam(leg(bottom,side*1.77,1.94),leg(top,side*1.77,1.94),.32,.31,edge,.12)
        b.beam(leg(bottom,1.91,side*1.55),leg(top,1.91,side*1.55),.2,.39,steel,.16)
      }
    }
    for(let y=18;y<154;y+=9.85){
      pad(i*foot(y),0,y,foot(y)*1.97,2.19,1.13,edge,.11)
      pad(0,j*foot(y),y,2.14,foot(y)*1.97,1.13,white,.09)
      b.beam(leg(y+.6,-.3,2.05),leg(y+8.71,-.3,2.05),.23,.18,cool,1.13)
    }
    pad(i*3.23,j*3.23,159.4,4.62,4.44,4,white,.12)
    pad(i*3.16,j*3.16,161.9,4.19,4.42,1.02,steel,.27)
    pad(i*3.27,j*3.27,163.61,.52,.5,1.12,signal,9)
  }
  for(const d of [-146,371]){
    pad(d,0,1.24,71,24,4.78,concrete)
    for(const i of signs){
      pad(d,i*21,24.43,12.52,15.44,43.32,edge,.064)
      pad(d,i*21,44.22,24.68,18,5.55,steel,.12)
    }
  }
  for(const sign of signs){
    const way=sign<0?'west':'east'
    for(const end of [-174,374]){
      const n=end<0?14:28
      const cable=(k:number)=>{
        const d=k*end/n
        const y=d<=0?158.65+.692*d+.0008*d*d:158.65-.576*d+.000795*d*d
        const lateral=d<=0?3.9-.194*d-.000205*d*d:3.9+.156*d-.000193*d*d
        return at(d,sign*lateral,y)
      }
      for(let k=0;k<n;k++){
        const x=k*end/n,p=cable(k),q=cable(k+1)
        b.rod(p,q,.88,white,.15)
        if(k===n-1){
          const u=3894.25+c*end-s*sign*(end<0?31.42:35.24)
          const shoe=member(u,sign*12.04,.19,way)
          b.rod(q,shoe,1.13,steel,.13)
          b.beam(shoe,lerp(shoe,q,.48),2.35,2.12,joint,.18)
        }
        b.rod(p,lerp(p,q,.081),1.08,steel,.27)
        if(k===0)continue
        const u=3894.25+c*x-s*sign*34.53
        const foot=member(u,sign*12.65,-.22,way)
        if(foot[1]<p[1]){
          b.beam(p,foot,.234,.213,white,.29)
          b.beam(lerp(p,foot,.95),foot,.55,.54,steel,.21)
        }
      }
    }
    // Lashing points and belvedere, seen at speed from the open deck.
    for(const k of [-1,1]){
      pad(-145,sign*(21+k*11.75),60.61,2.6,21.56,10.8,white,.1)
      pad(-145,sign*(21+k*11.75),68.96,2.32,11.94,6.7,edge,.12)
      pad(-145,sign*(21+k*11.75),73.48,1.75,8.36,2.48,white,.15)
    }
  }
}
