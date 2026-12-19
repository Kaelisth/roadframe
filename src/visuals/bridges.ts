import { gateApproaches } from './gateApproaches'
import { gateCrown, type MarinProfile } from '../map/marin'
import { promenade, riseAt } from '../map/eastRiver'
import { Structure, type Point3, lerp, signs } from './structure'

const oxide=0xbf4127, enamel=0xdc5030, deep=0x712924, zinc=0xadb5b9, buff=0xbca482
const steel=0x555d68, iron=0x423f3c, bronze=0x766551, tungsten=0xffcb82

// A single 2 km rectangle that straddles the near plane can interpolate
// in front of asphalt several centimetres above it, especially on tiled
// renderers. Split at binary fractions so adjacent faces share their end
// points exactly, including at the abutments. Still one instanced draw.
function longitudinal(m:Structure,x:number,y:number,w:number,h:number,length:number,color:number,light=0) {
  const count=2**Math.ceil(Math.log2(length/(w>3?32:64)))
  const step=length/count
  for(let i=0;i<count;i++)m.box(x,y,(i+.5-count/2)*step,w,h,step,color,light)
}

function roadLight(m:Structure,x:number,z:number,y:number,shade:number,warm=true) {
  const side=Math.sign(x),end=x-1.68*side
  m.fixture(()=>{
    m.post(x,y+.6,z,.27,1.5,shade)
    m.post(x,y+4.37,z,.14,7.2,shade)
    m.rod([x,y+7.16,z],[x-.48*side,y+7.9,z],.13,shade)
    m.rod([x,y+7.87,z],[end,y+8.07,z],.13,shade)
    m.box(end,y+8,z,.95,.22,.43,shade)
    m.box(end,y+7.86,z,.81,.12,.36,warm?0xffc183:0xe4f7ff,6)
  })
}

function railing(m:Structure, x:number,z0:number,z1:number,y:number,color:number,step=3.25) {
  const n=Math.ceil((z1-z0)/step)
  for (let i=0;i<=n;i++) {
    const z=z0+(z1-z0)*i/n
    m.box(x,y+.57,z,.127,1.15,.136,color)
  }
  for (const h of [.29,.76,1.13]) m.box(x,y+h,(z0+z1)/2,.11,h===1.13?.134:.062,z1-z0,color)
}

// The foundations are referenced to water level. The towers must stay
// vertical even though their decks are on a 2% grade.
function gateTowers(m:Structure,marine?:MarinProfile) {
  const pitch=marine?5.6:0
  for (const d of signs) {
    const z=d*640,deck=marine?gateCrown(marine,z):0
    m.box(0,-55,z,43,19,22,0x8f837a,0,1)
    m.box(0,-45.8,z,45,1.63,23.6,0x98938a)
    m.box(0,-36,z,22,1.97,5,oxide,.22)
    m.box(0,-15,z,22,1.97,5,oxide,.22)
    for (const s of signs) {
      const x=s*13.72
      for (const [a,b,w,t] of [[-45,51,7.22,11.93],[51,90,6.71,10.13],[90,124,5.17,9.34],[124,157+pitch,4.17,7.39]]) {
        const y=(a+b)*.5
        m.box(x,y,z,w,b-a,t,oxide,.41)
        m.box(x,y,z,w+.29,(b-a)*.98,t*.31,enamel,.42)
        for (const j of signs) {
          m.box(x+j*(w*.5-.22),y,z,.55,b-a,t+.39,enamel,.43)
          m.box(x+j*w*.5,y,z+t*.28,.26,b-a,.37,deep,.22)
          m.box(x+j*w*.5,y,z-t*.28,.26,b-a,.37,deep,.22)
          m.box(x,y,z+j*t*.5,w*.35,b-a,.48,enamel,.41)
        }
        m.box(x,b,z,w+.46,.73,t+.66,deep,.29)
        m.box(x,b+.41,z,w+.51,.21,t+.68,enamel,.69)
      }
      m.box(x,158+pitch,z,3.4,2.03,6.73,deep,.31)
      m.post(x,160.25+pitch,z,.15,3.54,oxide)
      m.post(x,162.12+pitch,z,.84,.76,0xff301c,7.6)
      for(const j of signs) {
        m.box(x,deck+7,z+j*6.18,4.05,.91,.62,tungsten,1.9)
        m.box(x,deck+9,z+j*6.18,3.11,.51,.62,oxide,.81)
        m.box(x,deck+12,z+j*6.18,3.11,.51,.62,oxide,.81)
      }
    }
    for (const [y,h] of [[44,9.7],[85,9.5],[119,8.5],[149+pitch,8.1]]) {
      m.box(0,y,z,24,h,3.1,oxide,.61)
      for (const s of signs) {
        m.box(0,y+s*h*.49,z,25,.5,3.74,enamel,.81)
        m.box(0,y+s*h*.35,z,25,.22,3.44,deep,.4)
        for(let j=-4;j<=4;j++) m.box(2.41*j,y,z+s*1.59,.16,h*.7,.15,enamel,.56)
      }
    }
  }
}

// 1,280 m central span and two 343 m side spans. Build cable endpoints
// relative to the surveyed deck before the common grade is applied.
export function goldenGate(m:Structure,marine?:MarinProfile) {
  // Main cables droop as a parabola under the uniformly distributed deck.
  function cable(side:number,z:number):Point3 {
    const u=Math.abs(z)/640
    const sideSpan=(u-1)*640/343
    const y=marine
      ? (u<1?33.6+129*u*u:162.6-208*sideSpan+54*sideSpan**2)-gateCrown(marine,z)
      : u<1?14+143*u*u:157-208*(u-1)/.536+54*((u-1)/.536)**2
    const x=u<1?12.91+.81*u*u:13.72
    return [side*x,y,z]
  }
  longitudinal(m,0,marine ? -.31 : -.23,27.3,1.18,2014,deep)
  longitudinal(m,0,marine ? .30 : .36,18.64,.051,2010,0x555a5e)
  longitudinal(m,0,.67,marine ? .26 : .29,.57,2013,0xaca89b)
  longitudinal(m,0,.97,marine ? .274 : .32,.052,2013,0xbbb9a7)
  for (let i=-248;i<=248;i++) {
    m.box(0,.766,i*4,marine ? .289 : .347,.125,.12,0xd8a050,.54)
  }
  for (const s of signs) {
    let a=cable(s,-983)
    for (let i=1;i<=168;i++) {
      const z=i<=24?-983+i*(343/24):i<144?-640+(i-24)*(1280/120):640+(i-144)*(343/24)
      const b=cable(s,z)
      m.rod(a,b,1.08,enamel,.46)
      a=b
    }
    for (let k=-64;k<=64;k++) {
      const z=k*(640/42),c=cable(s,z)
      if (Math.abs(k)===42) continue
      m.box(c[0],c[1],z,1.36,1.36,.58,deep,.16)
      m.beam([s*12.92,.3,z],c,.176,.176,oxide,.29)
      if (k%2===0) m.post(c[0],c[1]+.65,z,.45,.54,0xffbd6a,5)
    }
    const shoulder=marine ? .22 : 0
    longitudinal(m,s*(11.3+shoulder*.5),.47,4.68-shoulder,.18,1998,0xaba393)
    longitudinal(m,s*(9.12+shoulder),.77,.41,.6,1998,oxide,.19)
    longitudinal(m,s*(9.12+shoulder),1.121,.32,.16,1998,enamel,.31)
    longitudinal(m,s*(9.12+shoulder),1.392,.24,.143,1998,oxide,.31)
    longitudinal(m,s*13.42,-.56,.6,1.57,1998,oxide,.19)
    longitudinal(m,s*13.4,-7.79,.7,.78,1998,oxide,.19)
    railing(m,s*13.38,-999,999,.56,oxide,4)
    for (let z=-994;z<=994;z+=7) {
      m.box(s*(9.13+shoulder),1.163,z,.17,.61,.15,deep,.24)
      m.box(s*(8.906+shoulder),.818,z,.065,.115,.39,0xffc074,.53)
    }
    for (let j=-65;j<65;j++) {
      const z=j*15.28
      m.beam([s*13.4,-.86,z],[s*13.4,-7.81,z+7.64],.51,.41,oxide,.13)
      m.beam([s*13.4,-7.81,z+7.64],[s*13.4,-.86,z+15.28],.51,.41,oxide,.13)
      m.box(s*13.4,-4.07,z,.39,7,.43,deep)
    }
    for (let i=-27;i<=27;i++) {
      const z=i*36
      if (Math.abs(Math.abs(z)-640)<9) continue
      roadLight(m,s*(9.35+shoulder),z,.56,oxide)
    }
  }
  if(marine){
    m.followSpan(t=>gateCrown(marine,t))
    gateApproaches(m,marine)
  }
  gateTowers(m,marine)
}

function flag(m:Structure,z:number) {
  m.post(0,54,z,.22,12,0xb0b8b5)
  m.post(0,60,z,.41,.53,0xecc889,.9)
  for(let i=0;i<13;i++) {
    const a:Point3=[0,59.6-i*.243,z],b:Point3=[2,59.34-i*.24,z+.42],c:Point3=[5,59.48-i*.24,z-.32]
    const tint=i%2?0xf8eede:0xb3463a
    m.beam(a,b,.075,.27,i<7?0x304277:tint,.19)
    m.beam(b,c,.075,.27,tint,.19)
  }
}

export function brooklynBridge(m:Structure) {
  m.mirrorCutoff=4.6
  m.mirrorArea=5.1
  const span=243.4
  for (const d of signs) {
    const z=span*d
    m.box(0,-23.2,z,43.6,28.6,17.6,0xa79176,0,.7)
    m.box(0,-9.23,z,44.4,1.12,18.6,buff,0,.82)
    for (const x of [-18.11,0,18.11]) {
      const w=x===0?2.8:6.42
      m.box(x,12.7,z,w,44.7,14.8,0xb49b83,.29,.94)
      m.box(x,18.3,z,w+.56,1.2,15.6,0xd5b893,.55,.88)
      m.box(x,19,z,w+.81,.44,15.97,0x8b715d,.35,1)
      if(x!==0) for(const j of signs) {
        m.box(x,13.1,z+j*7.37,w*.69,44.1,1.2,buff,.31,1.2)
        m.box(x,37.5,z+j*7.33,w*.7,10.3,1.02,0xbaa48b,.22,1.2)
      }
    }
    // Corbel courses keep both Gothic archways physically open down to the deck.
    for (const dir of signs) {
      for(let row=0;row<28;row++) {
        const u=row/28
        const y=19.4+u*12.92
        const thick=.33+6.44*(1-Math.sqrt(1-.998*u*u))
        for(const sign of signs) {
          m.box(dir*8.23+sign*(6.94-thick*.5),y,z,thick+.32,.48,14.81,0xab9074,.34,1)
          const u0=u*Math.PI/2,u1=(row+1)/28*Math.PI/2
          for(const front of signs) {
            const p=(angle:number):Point3=>[dir*8.23+sign*6.91*Math.cos(angle),19.2+12.83*Math.sin(angle),z+front*7.47]
            m.beam(p(u0),p(u1),.74,.64,0xd3b58b,.55)
          }
        }
      }
      for (const face of signs) {
        m.box(dir*8.23,36.5,z+face*7.53,10.65,3.36,.42,0x897059,.21,.71)
        for (let j=-2;j<=2;j++) m.box(dir*8.23+1.82*j,36.5,z+face*7.76,.61,3.1,.58,buff,.41)
      }
    }
    m.box(0,36.93,z,42.66,9.34,14.94,0xb7a188,.36,1)
    m.box(0,42.19,z,43.36,1.23,16.09,0xe1c9a5,.41,.91)
    m.box(0,44.74,z,42.6,4.1,14.62,0xa98e73,.24,.93)
    m.box(0,47,z,43.19,.89,16.05,0xd6bf9b,.63)
    for(const x of [-16,-2,2,16]) {
      m.box(x,48.09,z,2.77,2.1,10.4,0x783f32,.09)
      m.box(x,49.19,z,3.26,.29,10.82,0x463a32,.09)
    }
    flag(m,z)
  }
  longitudinal(m,0,-.29,33.48,1.44,917,0x776356)
  longitudinal(m,0,1.57,3.18,.4,911,0x98735a)
  longitudinal(m,0,.49,2.13,2.27,911,0x725747)
  for(const s of signs) {
    railing(m,s*1.47,-454,454,1.71,iron,3.7)
    railing(m,s*16.45,-454,454,.5,bronze)
    for(const x of [s*1.84,s*15.42]) {
      function cable(z:number):Point3 {
        const u=Math.abs(z)/span
        return [x, u<1?6.2+42.1*u*u:48.3-(u-1)*58.2+(u-1)**2*12.9,z]
      }
      let a=cable(-445)
      for(let j=1;j<=100;j++){
        const b=cable(-445+8.9*j)
        m.rod(a,b,.63,bronze,.074)
        a=b
      }
      for(let j=-59;j<=59;j++) {
        const z=j*7.5
        if (Math.abs(Math.abs(z)-span)<8) continue
        const from=cable(z)
        m.box(x,from[1],z,.79,.84,.35,iron)
        m.beam(from,[x,1.87,z],.116,.116,bronze,.19)
        // Clevis plates capture the hanger at the two truss chords.
        m.box(x,2.345,z,.225,1.173,.284,iron,.14)
        m.box(x,2.764,z,.324,.232,.373,0xb79d75,.19)
        if (j%3===0) m.post(x,from[1]+.42,z,.28,.31,0xffca83,4.4)
      }
      for (const d of signs) for(let k=1;k<=13;k++) for(const f of signs) {
        const z=d*span
        m.beam([x,41.3,z],[x,2.65,z+f*(k*12.4+3)],.126,.126,bronze,.21)
      }
      longitudinal(m,x,1.98,.31,.28,910,0x745441,.24)
      longitudinal(m,x,2.82,.25,.28,910,bronze,.21)
      longitudinal(m,x,.9,.39,.92,910,0x817364,.19)
      for (let i=-75;i<75;i++) {
        m.beam([x,i%2?2.76:1.05,i*6],[x,i%2?1.05:2.76,(i+1)*6],.15,.14,0x804b30,.34)
      }
    }
    for(let j=-17;j<=17;j++) {
      const z=j*25
      if (Math.abs(Math.abs(z)-span)<9) continue
      roadLight(m,s*15.57,z,.5,bronze)
      m.fixture(()=>{
        m.post(s*1.5,3.55,z,.125,4.18,0x453439)
        m.post(s*1.5,5.75,z,.53,.76,tungsten,4.7)
        m.post(s*1.5,6.2,z,.72,.19,iron)
      })
    }
  }
  brooklynViaduct(m)
  m.followSpan(z=>riseAt(z)-promenade)
}

/** Approaches beyond the main suspension spans. Use stone spandrels with
 * open portals on both flanks. The transverse road beneath stays at grade. */
function brooklynViaduct(m:Structure){
  for(const side of signs){
    const end=side<0?818:728
    const n=Math.ceil((end-458)/20)
    const step=(end-458)/n
    const frost=0xc7bcae,face=0x947e67
    for(let i=0;i<n;i++){
      const z=side*(458+(i+.5)*step)
      const off=Math.max(0,(Math.abs(z)-552)/150)
      const w=side<0?34:34+off*1.7
      const h=riseAt(z)
      m.box(0,-.53,z,w,1.67,step+.025,face,.07,1)
      for(const s of signs){
        const x=s*(w*.5-.33)
        m.box(x,-.143,z,.96,.98,step+.025,0x756456,.09,1)
        m.box(x,.27,z,1.08,.22,step+.04,frost,.17)
        m.box(x,.636,z,.29,.65,step+.025,0x978670,.106)
        m.box(x,.996,z,.38,.13,step+.04,buff,.16)
        if(!(i%2))roadLight(m,x,z,.4,iron)
        if(h<2)continue
        const p=z-side*step*.5
        const height=Math.max(1,riseAt(p))
        m.box(x,-height*.5-.79,p,1.43,height+1.4,2.8,face,.055,.85)
        m.box(x,-1.73,p,1.68,1.06,3.51,frost,.18,.83)
        if(h<5)continue
        for(let j=0;j<12;j++){
          const a=j*Math.PI/12,b=(j+1)*Math.PI/12
          const arch=(t:number):Point3=>[x,-5.48+4.11*Math.sin(t),z+step*.456*Math.cos(t)]
          m.beam(arch(a),arch(b),1.26,1.14,0xb5a28c,.14)
          const k=(j+.5)*Math.PI/12
          const x0=arch(k)
          const depth=Math.max(.28,-1.14-x0[1])
          m.box(x-s*.16,-1.15-depth*.5,x0[2],.93,depth,
            step*.456*(Math.cos(a)-Math.cos(b))+.22,face,.057,.85)
        }
      }
    }
  }
}

export function lakeBridge(m:Structure) {
  m.mirrorCutoff=4.08
  m.box(0,-.11,0,13.16,.93,581,0xa5a8a5)
  for(const s of signs) {
    m.box(s*5.78,.51,0,1.56,.18,580,0xa5a39a)
    m.box(s*5.93,-.52,0,.44,1.33,580,0x6e878d)
    m.box(s*5.93,-1.22,0,.73,.16,580,zinc)
    railing(m,s*6.32,-288,288,.58,0x487a80,2.71)
    m.box(s*6.319,1.771,0,.137,.068,576,0x81a9af)
    m.box(s*5.725,-.743,0,1.066,.174,580,0x34505a)
    m.box(s*5.92,-.241,0,1.341,.129,580,0x557076)
    for(let i=-35;i<=35;i++){
      const z=i*8.15
      m.box(5.756*s,.595,z,1.39,.036,.028,0x605b50)
      m.box(6.19*s,-.746,z,.132,.94,.108,0x54767a)
      m.box(6.156*s,-1.131,z,.166,.093,.313,0x455a67)
      m.beam([s*6.547,-.358,z],[s*5.705,-1.091,z],.139,.161,0x547477)
    }
    // Painted steel road-side crash rail plus the outer pedestrian rail.
    m.box(s*5.19,1.06,0,.13,.32,579,0xe3e4db)
    m.box(s*5.135,1.06,0,.059,.08,579,zinc)
    for(let i=-71;i<=71;i++) {
      m.box(s*5.27,.93,i*4,.135,.79,.14,0xb0bfbe)
      m.box(s*5.265,.616,i*4,.329,.086,.352,0x71878a)
      m.box(s*5.124,1.057,i*4,.031,.298,.215,0xacc0c5)
      // Retroreflectors on the approaching face of the near edge.
      if(i%2===0){
        m.box(s*5.154,1.293,i*4,.163,.208,.081,0x45606b)
        m.box(s*5.154,1.306,i*4-.046,.121,.13,.019,s>0?0xf9a032:0xfff5e3,1.72)
        m.box(s*5.154,1.306,i*4+.046,.121,.13,.019,s<0?0xf9a032:0xfff5e3,1.72)
      }
    }
    for(let i=-6;i<=6;i++) {
      if (i%2===0 && s<0 || i%2!==0 && s>0) continue
      roadLight(m,s*5.49,i*44,.48,0x879394,false)
    }
  }
  for(let i=-13;i<=13;i++){
    const z=i*20.81
    for(const s of signs) {
      m.box(1.967*s,.401,z,3.647,.022,.107,0x383c40)
      m.box(1.967*s,.407,z-.054,3.647,.018,.021,0x748386)
      m.box(4.599*s,.404,z,.542,.019,.292,0x282f34)
      for(let j=-4;j<=4;j++)m.box((4.6+j*.058)*s,.416,z,.018,.016,.26,0x69757c)
    }
  }
  // Blue river-name plates. Their lettering is in the enamel atlas.
  for(const [z,w] of [[-126,3.21],[236,4.292]]) {
    m.post(5.584,3.68,z,.188,6.394,0x727f84)
    m.post(5.584,.957,z,.346,1.066,0x51616b)
    m.box(4.139,5.623,z,3.107,.131,.132,0x768087)
    m.beam([5.584,4.458,z],[4.031,5.6,z],.104,.097,0x67737d)
    m.box(4.282,6.22,z,w,1.058,.117,0x546573)
    m.box(4.282,6.293,z+.103,w-.056,.081,.087,0x869197)
    m.box(4.282,6.034,z+.103,w-.056,.081,.087,0x869197)
  }
  for(let j=-4;j<=4;j++) {
    const z=j*63.6
    for(const s of signs){
      m.box(s*4.663,-6.117,z,.332,9.291,2.218,0x849898,.01,.36)
      m.box(s*4.957,-7.77,z,.251,.366,1.811,0xceb370)
      m.box(s*5.329,-1.386,z,.63,.782,2.87,0x53696c)
      m.box(s*5.475,-1.923,z,.639,.263,1.798,iron)
    }
    m.box(0,-6.58,z,9.43,10.85,2.5,0x6b7473,.03,.3)
    m.box(0,-1.37,z,12.07,1.17,3.12,0x858c8c)
    m.box(0,-.95,z,12.56,.5,3.58,0x979c9b)
    m.box(0,-9.2,z,11.99,2.06,4.62,0x59676f)
  }
}

export function pontIena(m:Structure) {
  const stone=0xd1c4a7
  m.box(0,-.037,0,34.96,.789,158,0xab9e83,0,1)
  for(const s of signs) {
    m.box(s*17,.14,0,1.4,.71,157.3,stone,.11,1)
    m.box(s*17,.66,0,.58,.4,157,0xbab09b,.06,1)
    m.box(s*17,1.58,0,.63,.22,157.4,stone,.22)
    for(let i=-78;i<=78;i++) {
      m.post(s*17,1.14,i,.325,.86,0xd3c7ae,.11)
      m.post(s*17,1.06,i,.43,.27,stone,.2)
    }
    for(const x of [4.07,11.27,15.55]) m.box(s*x,.369,0,.23,.013,157,0xe1d7bf,.13)
    for(let j=-3;j<=3;j++) {
      const z=j*24.5
      m.box(s*16.6,1.11,z,1.51,1.53,1.73,stone,.11,1.2)
      m.box(s*16.6,1.94,z,1.63,.17,1.78,stone,.16)
      m.post(s*16.6,2.55,z,.45,1.39,iron)
      m.post(s*16.6,4.11,z,.19,4.8,iron)
      for(const side of [-1,0,1]) {
        const x=s*16.6+side*.82,y=side?5.91:6.74
        m.rod([s*16.6,4.73,z],[x,y-.41,z],.119,iron)
        m.post(x,y-.34,z,.42,.21,iron)
        m.post(x,y+.1,z,.49,.82,0xffdda0,5)
        m.post(x,y+.55,z,.68,.16,iron,.12)
        m.post(x,y+.691,z,.39,.25,bronze,.22)
      }
    }
  }
  for(let i=0;i<6;i++) {
    const z=-78+i*31.2
    m.box(0,-4.72,z,35.6,8.65,2.71,0x9f9281,.05,.77)
    for(const side of signs) {
      m.post(17.8*side,-4.72,z,2.69,8.71,stone,.05,1)
      m.box(17.8*side,-.372,z,1.6,.58,3.28,stone,.16,.99)
    }
    if (i===5) break
    for(let k=0;k<24;k++) {
      const sag=.37+3.41*((k-11.5)/11.5)**4
      m.box(0,-.42-sag*.5,z+(k+.5)*1.3,34.72,sag,1.31,0xbba985,.11,.73)
    }
  }
}
