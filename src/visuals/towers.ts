import { Structure, type Point3, lerp, signs } from './structure'

type Level=[x:number,y:number,z:number,halfWidth:number]
const iron=0x695047, gold=0xd9954d, amber=0xffaf45, sandstone=0xd6bc98
const red=0xde4024, ivory=0xf3e6d4, cool=0x9fd6ed, dark=0x3a3945

/** Each stage is a tapered space truss. Rings on adjacent stages share the
 * same coordinates; the gaps between all four legs remain open. */
function cage(m:Structure,a:Level,b:Level,bays:number,section:number,color:number,light:number,lanterns=0) {
  const corners=([x,y,z,w]:Level):Point3[]=>[[-1,-1],[1,-1],[1,1],[-1,1]].map(([u,v])=>[x+w*u,y,z+w*v])
  const lo=corners(a),hi=corners(b)
  for (let j=0;j<4;j++) {
    const l=lo[j],r=lo[(j+1)%4],L=hi[j],R=hi[(j+1)%4]
    m.beam(l,L,section*1.45,section*1.45,color,light)
    for(let k=0;k<bays;k++) {
      const p=lerp(l,L,k/bays),q=lerp(r,R,k/bays)
      const p1=lerp(l,L,(k+1)/bays),q1=lerp(r,R,(k+1)/bays)
      m.beam(p,q,section*.69,section*.68,color,light*.9)
      m.beam(p,q1,section*.49,section*.59,color,light*1.11)
      m.beam(q,p1,section*.49,section*.59,color,light*.83)
      if (lanterns && (k+j)%lanterns===0) {
        const [x,y,z]=p
        m.box(x,y,z,section*1.91,section*.72,section*1.91,amber,5.1)
      }
    }
    m.beam(L,R,section,section,color,light)
  }
}

/** Four directions in the plane. Local positive Z is the outside. */
function faces(fn:(p:(x:number,y:number,z:number)=>Point3)=>void) {
  for (const s of signs) {
    fn((x,y,z)=>[s*x,y,s*z])
    fn((x,y,z)=>[s*z,y,-s*x])
  }
}

function gallery(m:Structure,y:number,w:number,h:number,color:number,lit:number,bays:number,japan=false) {
  const top=japan?ivory:gold
  m.box(0,y,0,w,.91,w,color,.76)
  m.box(0,y+h,0,w*.99,1.07,w*.99,color,.71)
  m.box(0,y+h*.5,0,w*.923,h,w*.923,0x475266,.22)
  m.box(0,y+.61,0,w+.33,.31,w+.33,top,1.32)
  m.box(0,y+h-.87,0,w+.19,.38,w+.19,top,1.19)
  faces(p=>{
    for (let i=0;i<bays;i++) {
      const x=-w*.48+i*w*.96/bays,x1=x+w*.96/bays,z=w*.476
      m.beam(p(x,y+.31,z),p(x,y+h-.32,z),.37,.37,color,.58)
      m.beam(p(x+.23,y+h*.54,z),p(x1-.23,y+h*.54,z),.21,h*.58,
        i%7===0?0x7193a8:lit,i%7===0?.21:japan?1.41:1.76)
      if(!japan) {
        m.beam(p(x,y-1.61,z),p(x1,y-.49,z),.31,.31,color,1.22)
        m.beam(p(x,y-.49,z),p(x1,y-1.61,z),.31,.31,color,1.03)
      }
    }
    m.beam(p(-w*.48,y+h+1.4,w*.48),p(w*.48,y+h+1.4,w*.48),.15,.21,top,1.9)
    for (let i=0;i<=12;i++) {
      const x=w*.48*(i/6-1)
      m.beam(p(x,y+h,w*.48),p(x,y+h+1.4,w*.48),.11,.11,color,.43)
    }
  })
}

function archways(m:Structure,width:number,top:number,low:number,reach:number,depth:number,tint:number,japan=false) {
  const n=japan?17:31
  faces(p=>{
    const path=(f:number,w:number,h:number)=>{
      const theta=f*Math.PI
      const rise=Math.sin(theta)
      return p(Math.cos(theta)*w,low+(top-low+h)*rise,reach-depth*rise)
    }
    for (let i=0;i<n;i++) {
      const a=i/n,b=(i+1)/n
      const from=path(a,width,0),to=path(b,width,0)
      const crest=path(a,width+3.5,4.3),end=path(b,width+3.5,4.3)
      m.beam(from,to,1.21,1.34,tint,1.13)
      m.beam(crest,end,.76,.78,tint,.98)
      m.beam(from,crest,.37,.44,tint,1.18)
      m.beam(from,end,.32,.36,tint,.94)
      if (!japan && i>4 && i<n-5) {
        m.beam(crest,p(Math.cos(a*Math.PI)*(width+3.5),top+7,reach-depth+1),.33,.34,tint,.74)
        m.box(from[0],from[1]-.62,from[2],.48,.43,.48,amber,4.88)
      }
    }
  })
}

export function eiffelTower(m:Structure) {
  for (const x of signs) for(const z of signs) {
    const level=(d:number,y:number,r:number):Level=>[x*d,y,z*d,r]
    m.box(x*51,1.7,z*51,25,5.07,25,0x978479,.11,.73)
    m.box(x*51,4.31,z*51,24,.83,24,sandstone,.26,1.15)
    cage(m,level(51,4.74,8.38),level(26.41,57.5,6.72),7,1.52,iron,1.97,3)
    cage(m,level(26.41,57.5,6.72),level(14,116,4.6),8,1.17,iron,2.05,3)
    m.beam([x*51,5,z*51],[x*26.41,58,z*26.41],2.18,2.31,0x573b2f,.19)
    m.beam([x*26.41,58,z*26.41],[x*14,116,z*14],1.53,1.56,0x573b2f,.26)
    m.box(x*51,5.44,z*51,16.07,.7,16.07,0xb4773f,1.7)
  }
  archways(m,49.61,49,9,51,18,iron)
  gallery(m,56.86,70.03,5.66,iron,0xe6af67,27)
  gallery(m,114.83,41,4.65,iron,amber,17)
  // Concave upper profile through the public and service galleries.
  const stages:Level[]=[[0,118,0,17.72],[0,149,0,12.56],[0,189,0,8.51],[0,236,0,6.67],[0,276,0,5.22]]
  for (let i=1;i<stages.length;i++) {
    cage(m,stages[i-1],stages[i],5,1.13-.105*i,iron,2.62,2)
    m.box(0,stages[i][1],0,2*stages[i][3]+1.2,.93,2*stages[i][3]+1.2,gold,1.48)
  }
  m.box(0,199,0,3.4,158,3.43,0x5f4239,.59)
  gallery(m,275.7,18,6.1,iron,amber,8)
  m.post(0,285.7,0,12.31,7,0x644e4a,1.43)
  m.post(0,289.41,0,13.81,1.21,0xe5b05a,1.7)
  m.post(0,296.2,0,6.91,14.9,iron,1.37)
  for (let i=0;i<6;i++) {
    m.post(0,292.17+2.3*i,0,10.37-i*.54,.91,0xd2af86,1.44)
  }
  m.post(0,309.29,0,3.1,13.6,0xae9477,1.24)
  m.post(0,322.6,0,1.41,13.5,sandstone,1.71)
  m.post(0,329.71,0,1.63,.91,0xff3a27,6.3)
}

export function tokyoTower(m:Structure) {
  for (const x of signs) for (const z of signs) {
    const foot=(d:number,y:number,w:number):Level=>[x*d,y,z*d,w]
    m.box(x*38,2,z*38,15.17,4.4,15.17,0xa58873,.17,.71)
    cage(m,foot(38,3.89,5.85),foot(22,51.5,4.87),6,1.28,red,1.42,2)
    cage(m,foot(22,51.5,4.87),foot(14,88,3.87),5,.94,red,1.47,3)
    cage(m,foot(14,88,3.87),foot(8.1,126,3.13),6,.87,red,1.53,3)
  }
  // FootTown and its open concourse under the main arch.
  m.box(0,8,0,56,16.4,55,0xaa947b,.16,.63)
  for(let j=1;j<=4;j++) {
    m.box(0,3.76*j,0,56.34,1.94,55.34,0x65758a,.56)
    m.box(0,3.76*j+1.06,0,57.21,.24,55.83,0xe4d3b8,.46)
  }
  archways(m,32,46.4,13.8,34,11,red,true)
  for(const [w,h] of [[48.4,52],[32.76,87]]) {
    cage(m,[0,h-1.72,0,w*.5],[0,h+1.72,0,w*.5-1],1,.97,red,1.34)
    m.box(0,h,0,w+1.23,.62,w+1.23,ivory,.83)
  }
  m.box(0,64,0,5.06,128,5.06,0xa25439,.54)
  gallery(m,123.11,32.11,7.12,red,0xf3ba78,15,true)
  gallery(m,131.83,27.21,5.17,ivory,cool,11,true)
  m.box(0,141.63,0,14.43,9.13,14.43,dark,.41)
  m.box(0,146.21,0,26.43,1.24,26.43,red,1.44)
  const stops=[146,169,194,211,227,244]
  for (let i=1;i<stops.length;i++) {
    const y=stops[i-1],end=stops[i],radius=11-(i-1)*1.39,tint=i%2?red:ivory
    cage(m,[0,y,0,radius],[0,end,0,radius-1.39],3,.96-.048*i,tint,i%2?1.42:.79,2)
    m.box(0,end,0,2*radius,1.55,2*radius,tint,.79)
    m.box(0,(y+end)*.5,0,3.21,end-y,3.21,tint,.51)
  }
  m.post(0,245.74,0,12.65,4.81,red,1.11)
  m.post(0,249.84,0,14.32,4.42,cool,1.29)
  m.post(0,252.71,0,15.02,1.41,ivory,1.18)
  cage(m,[0,253,0,3.8],[0,270,0,2.18],4,.71,red,1.5)
  for(let i=0;i<7;i++) {
    const d=5.27-.64*i,y=274.42+9*i
    m.post(0,y,0,d,9.21,i%2?red:ivory,i%2?1.34:.78)
    m.post(0,y-4.45,0,d+.74,1.07,red,1.44)
  }
  m.post(0,332.48,0,1.21,1.67,0xff3322,7.6)
}
