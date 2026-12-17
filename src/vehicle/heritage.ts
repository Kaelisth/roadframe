import { CylinderGeometry,SphereGeometry,TorusGeometry } from 'three'
import type { Panels,Point } from './panels'

const onyx=0x070a0d, rubber=0x171c23, graphite=0x313740, steel=0x9ea6aa
const white=0xffffff,chrome=0xd8e1de,brass=0xa9793c,copper=0xefaa51
const tau=Math.PI*2
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t
const smooth=(x:number)=>x<=0?0:x>=1?1:x*x*(3-2*x)
const gauss=(v:number,k:number)=>Math.exp(-((v/k)**2))
const sequence=(n:number,cb:(t:number)=>Point)=>Array.from({length:n+1},(_,i)=>cb(i/n))

// Wheel openings cut the metal itself. The arched lip, its return and
// the line of fasteners run around the same profile, at different depths.
const front=-2.165,end=2.147
const width=(z:number)=>.906+.042*gauss(z-1.29,.68)+.021*gauss(z+1.34,.693)
  -.056*smooth((-z-1.876)/.337)-.066*smooth((z-1.883)/.304)
const shoulder=(z:number)=>.869+.017*z+.029*gauss(z-1.12,.682)-.048*smooth((-z-1.59)/.578)
const lateral=(z:number,h:number)=>width(z)+.008-.033*h**2+.012*gauss(h-.119,.056)
  -.038*smooth((h-.769)/.227)-.031*gauss(h,.064)
function surface(z:number,u:number):Point{
  const lift=.055*gauss(z+1.42,.66)*Math.exp(-((u/.352)**4))
  const crest=.011*gauss(Math.abs(u)-.78,.095)
  return [u*lateral(z,0),shoulder(z)+.029*(1-u**4)+lift+crest,z]
}
const sill=(z:number)=>{
  const dz=Math.min(Math.abs(z+1.34),Math.abs(z-1.33))
  return dz<.424?.357+Math.sqrt(.424**2-dz**2):.168+.189*smooth((.47-dz)/.046)
}
function skin(z:number,s:number,v:number,extra=0):Point {
  return [s*(lateral(z,v)+extra),lerp(shoulder(z),.168,v),z]
}

function flare(trim:Panels,metal:Panels,s:number,at:number){
  const arc=(u:number,t:number):Point=>{
    const a=u*Math.PI
    const r=.41+.077*t
    const z=at-r*Math.cos(a)
    const x=(at<0?1.005:1.049)+.014*Math.sin(a)
    const h=.356+r*Math.sin(a)
    const v=(shoulder(z)-h)/(shoulder(z)-.168)
    return [s*lerp(x,lateral(z,v),smooth(t)),h,z]
  }
  trim.grid(32,6,arc,rubber)
  trim.grid(32,1,(u,v)=>{
    const [x,y,z]=arc(u,0)
    return [x-s*v*.236,y-v*.006,z]
  },onyx)
  for(const t of [0,1])trim.line(sequence(16,u=>arc(u,t)),.007,t?onyx:graphite,4)
  for(let i=0;i<9;i++){
    const angle=(i+.45)/8.9
    const [x,y,z]=arc(angle,.564)
    metal.add(new CylinderGeometry(.008,.008,.021,6).rotateZ(Math.PI*.5).translate(x,y,z),steel)
  }
  for(const d of [-1,1]){
    trim.grid(5,3,(t,v)=>{
      const [x,y,z]=arc(d<0?0:1,t)
      return [x-s*v*(.076+.02*t),y-.18*v,z+d*v*.05]
    },rubber)
  }
}

function coach(paint:Panels,trim:Panels,metal:Panels){
  // The tightly spaced end stations carry the kick-up over each wheel.
  const grid=[front,-2.135,-2.055,-1.972,-1.883,-.79,-.73,-.66,-.487,-.1,.19,.42,.657,.762,
    1.867,1.966,2.049,2.119,end]
  for(const axle of [-1.34,1.33]){
    grid.push(axle-.475,axle-.444,axle+.444,axle+.475)
    for(let i=0;i<=26;i++)grid.push(axle-.42399*Math.cos(i*Math.PI/26))
  }
  grid.sort((a,b)=>a-b)
  const n=grid.length-1,zAt=(t:number)=>grid[Math.round(n*t)]
  paint.grid(n,32,(u,v)=>{
    const z=zAt(u),w=2*v-1,p=surface(z,w)
    const opening=smooth((z+.912)/.211)*smooth((1.195-z)/.354)*smooth((.893-Math.abs(w))/.134)
    p[1]-=.51*opening
    return p
  })
  trim.box(0,.176,-.02,1.622,.089,3.823,onyx)
  for(const s of [-1,1]) {
    paint.grid(n,10,(u,w)=>{
      const z=zAt(u)
      return skin(z,s,w*(shoulder(z)-sill(z))/(shoulder(z)-.168))
    },white,s<0)
    trim.grid(n,1,(u,w)=>{
      const z=zAt(u)
      return [s*(lateral(z,1)-.214*w),sill(z)+.021*w,z]
    },onyx)
    trim.box(.886*s,.199,-.004,.095,.084,1.75,graphite,.022)
    metal.box(.929*s,.231,-.004,.019,.021,1.735,steel)
    for(const at of [-1.34,1.33])flare(trim,metal,s,at)
    // Waist moulding, recessed door cut, chrome lock cylinder & handle.
    const edge=(z:number,t:number)=>skin(z,s,t,.006)
    metal.line(sequence(22,i=>edge(lerp(front,end,i),.099)),.008,steel,4)
    trim.line([edge(-.746,.01),edge(-.744,.126),edge(-.744,.23),edge(-.753,.44),edge(-.769,.615),edge(-.741,.863),
      edge(-.598,.899),edge(.403,.892),edge(.593,.872),edge(.644,.769),
      edge(.67,.542),edge(.676,.201),edge(.675,.117),edge(.671,0)],.0047,onyx,4)
    trim.box(...edge(.461,.198),.021,.059,.198,onyx,.01)
    metal.box(...skin(.46,s,.174,.027),.029,.023,.171,chrome,.009)
    metal.add(new CylinderGeometry(.014,.014,.018,9).rotateZ(Math.PI/2).translate(...edge(.59,.222)),steel)
    trim.line(sequence(9,k=>surface(lerp(-2.153,-.925,k),s*.683)),.0035,onyx,4)
    // Blanked racing ports either side of the cowl.
    for(let j=0;j<5;j++){
      const z=-1.217+.039*j
      const [x,y]=surface(z,.494*s)
      trim.box(x,y+.005,z,.209,.009,.02,onyx)
      metal.box(x,y+.011,z-.012,.206,.006,.006,steel)
    }
    const [x,y,z]=surface(-1.599,s*.827)
    trim.box(x,y+.012,z,.07,.027,.105,rubber,.013)
    metal.bar([x,y,z-.025],[x+s*.142,y+.136,z+.038],.021,.022,chrome)
    const post=x+s*.136
    trim.add(new SphereGeometry(1,14,8).scale(.104,.064,.086).translate(post,y+.141,z+.022),onyx)
    metal.add(new SphereGeometry(1,12,7).scale(.096,.059,.022).translate(post,y+.141,z+.063),chrome)
    metal.line([[x,y+.018,z+.01],[x+s*.084,y+.067,z+.091],[post,y+.097,z+.065]],.009,steel,5)
  }
  for(const sign of [-1,1]){
    const z=sign>0?end:front
    paint.grid(20,7,(u,v)=>{
      const w=u*2-1
      return [w*lateral(z,v),lerp(surface(z,w)[1],.168,v),z]
    },white,sign>0)
    metal.box(0,.389,z+.085*sign,1.811,.094,.118,chrome,.034)
    trim.box(0,.387,z+.141*sign,1.766,.034,.017,rubber)
    for(const s of [-1,1]) {
      trim.box(.397*s,.392,z+.129*sign,.051,.139,.067,onyx,.023)
      metal.box(.868*s,.389,z-.098*sign,.08,.084,.342,steel,.024)
      trim.box(.906*s,.389,z-.106*sign,.009,.03,.291,rubber)
    }
  }
}

function glasshouse(paint:Panels,glass:Panels,trim:Panels,metal:Panels){
  function roof(u:number,v:number):Point{
    const w=.634+.026*Math.sin(Math.PI*v)
    const z=lerp(-.31+.074*u*u,.794-.062*u*u,v)
    return [u*w,1.313+.048*Math.sin(Math.PI*v)-.048*u*u,z]
  }
  paint.grid(16,20,(v,u)=>roof(2*u-1,v))
  function screen(sign:number,u:number,t:number):Point{
    const top=roof(u,sign>0?1:0)
    const z0=sign<0?-.957+.108*u*u:1.558-.123*u*u
    const bow=.039*Math.sin(Math.PI*t)
    return [lerp(.797*u,top[0],t),lerp(shoulder(z0)+.026*(1-u**4),top[1],t)+bow,
      lerp(z0,top[2],t)+.48*sign*bow]
  }
  function door(s:number,t:number,u:number):Point{
    const a=screen(-1,s,t),b=screen(1,s,t)
    const z=lerp(a[2],b[2],u)
    const curve=.019*Math.sin(Math.PI*t)+.006*Math.sin(Math.PI*u)
    const sill=shoulder(z)-.013
    return [lerp(a[0],b[0],u)+s*curve,lerp(sill,lerp(a[1],b[1],u),smooth(t/.16)),z]
  }
  for(const s of [-1,1]) {
    glass.grid(16,10,(u,t)=>screen(s,u*1.93-.965,t),white,s<0)
    for(const dir of [-1,1]) {
      trim.grid(2,10,(u,t)=>screen(s,dir*(.962+.043*u),t),rubber)
      metal.line(sequence(6,t=>screen(s,.976*dir,t)),.009,chrome,5)
    }
    const top=(t:number)=>screen(s,t*2-1,1)
    const bottom=(t:number)=>screen(s,t*2-1,0)
    trim.line(sequence(10,bottom),.021,rubber)
    trim.line(sequence(10,top),.022,rubber)
    metal.line(sequence(10,t=>screen(s,1.976*t-.988,.034)),.009,chrome)
    metal.line(sequence(10,t=>screen(s,1.976*t-.988,.977)),.008,chrome)
    paint.line(sequence(10,top),.017)
    if(s<0) {
      for(const sign of [-1,1]){
        const a=screen(s,.016*sign,.01),b=screen(s,.658*sign,.101)
        trim.line([a,b],.013,rubber)
        trim.line(sequence(10,t=>screen(s,sign*(.128+t*.695),.069+.045*t)),.009,onyx)
      }
    }
  }
  for(const s of [-1,1]){
    // Fixed rear quarter light, separate opening sash and small
    // triangular vent, with deeper painted C-pillars behind.
    for(const [start,finish,material,tint] of [
      [0,.042,paint,white],[.042,.058,trim,onyx],[.058,.145,glass,white],
      [.145,.155,metal,chrome],[.155,.621,glass,white],[.621,.659,trim,rubber],
      [.659,.823,glass,white],[.823,.837,trim,rubber],[.837,1,paint,white],
    ] as const){
      material.grid(5,10,(u,t)=>door(s,t,lerp(start,finish,u)),tint,s>0)
    }
    trim.line(sequence(12,u=>door(s,0,u)),.022,rubber)
    metal.line(sequence(12,u=>door(s,.057,u)),.009,chrome)
    trim.line(sequence(10,u=>door(s,.98,u)),.019,rubber)
    metal.line(sequence(10,u=>door(s,1,u)),.012,chrome)
    for(const u of [.05,.641,.829])metal.line(sequence(7,t=>door(s,t,u)),.007,steel)
    paint.line(sequence(8,t=>door(s,t,0)),.025)
    paint.line(sequence(8,t=>door(s,t,1)),.028)
    paint.line(sequence(11,u=>roof(s,u)),.023)
    // C-pillar extractor grille.
    for(let j=0;j<5;j++){
      const a=.174+j*.065
      trim.line(sequence(3,u=>door(s,a,lerp(.871,.97,u))),.007,rubber,4)
    }
  }
}

function frontEnd(trim:Panels,metal:Panels,head:Panels){
  trim.box(0,.611,-2.177,1.706,.293,.048,onyx,.019)
  for(const y of [.463,.758])metal.box(0,y,-2.194,1.667,.015,.019,chrome)
  for(let j=0;j<6;j++){
    trim.box(0,.501+j*.041,-2.198,.753,.017,.016,graphite)
    metal.box(0,.508+j*.041,-2.204,.747,.005,.007,steel)
  }
  for(let j=0;j<14;j++)trim.box((j-6.5)*.052,.611,-2.202,.012,.247,.017,rubber)
  trim.box(0,.609,-2.213,.123,.11,.02,onyx)
  for(let j=-1;j<=1;j++)metal.bar([-.014+j*.033,.581,-2.231],[.015+j*.033,.639,-2.231],.016,.011,copper)
  for(const s of [-1,1]){
    for(const i of [0,1]){
      const x=(.481+.225*i)*s,y=.603+i*.007,r=.088+i*.013
      trim.add(new CylinderGeometry(r+.017,r+.022,.051,24,1,true).rotateX(Math.PI/2).translate(x,y,-2.207),onyx)
      metal.add(new TorusGeometry(r+.009,.009,5,24).translate(x,y,-2.23),chrome)
      // Fluted, warm halogen lenses. Shallow ridges catch against
      // the edge of the bowl at grazing angles.
      head.add(new SphereGeometry(1,16,8).scale(r,r,.023).translate(x,y,-2.226),i?0xffe4bb:0xc59354)
      for(let j=-3;j<=3;j++){
        const t=j/4
        const a=r*Math.sqrt(1-t*t)
        trim.grid(5,1,(k,v)=>[x+t*r+.003*(v-.5),y+(k*2-1)*a,-2.229-.023*Math.sqrt(1-t*t)*Math.sin(k*Math.PI)],steel)
      }
    }
    trim.box(.697*s,.289,-2.175,.231,.079,.039,rubber,.014)
    head.box(.697*s,.286,-2.2,.194,.047,.017,0xff7611)
    trim.box(.917*s,.625,-1.96,.016,.062,.128,onyx)
    head.box(.927*s,.625,-1.96,.013,.033,.084,0xea7418)
  }
  trim.box(0,.259,-2.171,.871,.142,.036,onyx)
  for(let j=0;j<6;j++)metal.box(0,.209+j*.019,-2.19,.852,.005,.011,steel)
  trim.box(0,.139,-2.183,1.773,.079,.126,graphite,.021)
  trim.box(0,.091,-2.224,1.858,.041,.14,onyx,.017)
  metal.add(new TorusGeometry(.049,.01,5,14).translate(-.352,.206,-2.214),0xdc371b)
}

/** Stamped ivory plate, two steel screws and raised digits. */
function plate(trim:Panels,metal:Panels){
  trim.box(0,.636,2.197,.424,.213,.034,graphite,.016)
  metal.box(0,.636,2.214,.407,.198,.015,0xdddcc0,.006)
  for(const s of [-1,1]){
    metal.add(new CylinderGeometry(.01,.01,.014,6).rotateX(Math.PI/2).translate(s*.169,.707,2.22),steel)
    trim.box(s*.06,.696,2.225,.054,.013,.007,0x31403a)
  }
  const x0=[-.139,-.059,.028,.128]
  const m=0x10291e
  const lines=[[1,1,0,1,0,0,0],[1,1,1,0,1,1,0],[0,1,0,1,0,0,0],[1,0,1,1,1,0,1]]
  lines.forEach((bars,i)=>{
    const x=x0[i]
    // Top, upper right, centre, lower right, bottom, lower left, upper left.
    for(let k=0;k<7;k++){
      if(!bars[k])continue
      if(k<=4&&k%2===0) trim.box(x,.67-k*.026,2.225,.062,.012,.011,m)
      else trim.box(x+(k<4?.025:-.025),k===1||k===6?.645:.59,2.225,.012,.055,.011,m)
    }
  })
  trim.box(-.012,.623,2.225,.014,.014,.007,m)
}

function tail(paint:Panels,trim:Panels,metal:Panels,rear:Panels){
  trim.box(0,.659,2.155,1.685,.359,.046,rubber,.022)
  for(const y of [.475,.839]) metal.box(0,y,2.177,1.653,.012,.013,steel)
  plate(trim,metal)
  for(let i=-1;i<=1;i++)
    metal.bar([-.012+i*.026,.755,2.191],[.012+i*.026,.801,2.191],.012,.016,copper)
  for(const s of [-1,1]){
    for(let i=0;i<2;i++){
      const x=s*(.406+.275*i),y=.652,r=.113
      trim.add(new CylinderGeometry(.135,.134,.052,20,1,true).rotateX(Math.PI/2).translate(x,y,2.182),onyx)
      metal.add(new TorusGeometry(.125,.009,5,24).translate(x,y,2.21),steel)
      trim.add(new CylinderGeometry(r,r,.021,28).rotateX(Math.PI/2).translate(x,y,2.211),0x720c14)
      rear.add(new TorusGeometry(.087,.022,6,26).translate(x,y,2.22),0xcf8e7e)
      rear.add(new TorusGeometry(.062,.005,4,20).translate(x,y,2.226),0xae635d)
      metal.add(new TorusGeometry(.046,.004,4,18).translate(x,y,2.225),graphite)
      trim.add(new SphereGeometry(1,12,6).scale(.043,.044,.018).translate(x,y,2.22),i?0xe48024:0x968f85)
      for(let j=0;j<12;j++){
        const a=j*tau/12
        const point=(w:number):Point=>[x+w*Math.sin(a),y+w*Math.cos(a),2.242]
        trim.bar(point(.08),point(.098),.002,.003,0x781822)
      }
    }
    // Twin, rolled exhaust tips and black baffles.
    for(let j=0;j<2;j++){
      const x=s*(.569+.122*j)
      metal.add(new CylinderGeometry(.055,.052,.271,18,1,true).rotateX(Math.PI/2).translate(x,.197,2.138),steel)
      trim.add(new CylinderGeometry(.046,.047,.241,16).rotateX(Math.PI/2).translate(x,.197,2.134),onyx)
      metal.add(new TorusGeometry(.051,.006,4,18).translate(x,.197,2.273),chrome)
    }
    // Low ducktail, rolled returns and pressed-steel hinges.
    trim.box(.442*s,.955,2.062,.061,.095,.131,onyx,.013)
    metal.box(.442*s,.993,2.06,.066,.013,.128,steel)
  }
  trim.box(0,.201,2.151,.901,.089,.064,onyx,.031)
  const wing=(u:number,v:number):Point=>[u*(.858+.027*v),.988+.078*v**2+.012*u*u,1.955+.23*v-.068*u**2]
  paint.grid(24,5,(u,v)=>wing(2*u-1,v))
  trim.grid(24,3,(u,v)=>{
    const [x,y,z]=wing(2*u-1,v)
    return [x,y-.04,z]
  },graphite)
  for(const end of [0,1])paint.grid(24,1,(u,v)=>{
    const [x,y,z]=wing(2*u-1,end)
    return [x,y-.041*v,z]
  })
  for(const side of [-1,1])paint.grid(6,1,(u,v)=>{
    const [x,y,z]=wing(side,u)
    return [x,y-.041*v,z]
  })
  trim.line(sequence(16,u=>wing(2*u-1,1)),.009,onyx)
  trim.line(sequence(9,u=>surface(1.609,(u*2-1)*.83)),.003,rubber)
}

/** S72, a period club racer. Its fender mirrors, waist rail, chrome
 * bumpers, fastback & twin circular tail lamps all have real profiles. */
export function heritage(paint:Panels,glass:Panels,trim:Panels,metal:Panels,head:Panels,rear:Panels){
  coach(paint,trim,metal)
  glasshouse(paint,glass,trim,metal)
  frontEnd(trim,metal,head)
  tail(paint,trim,metal,rear)
}

export function periodRim(p:Panels,side:number) {
  const at=(x:number,r:number,a:number):Point=>[side*x,r*Math.cos(a),r*Math.sin(a)]
  p.grid(32,2,(u,v)=>at(.12+.048*v,.188+.038*v,tau*u),steel)
  p.grid(32,1,(u,v)=>at(.167,.223+.018*v,tau*u),chrome)
  for(let j=0;j<8;j++){
    const a=tau*j/8
    p.grid(4,2,(u,v)=>at(.143-.014*Math.sin(v*Math.PI)+.013*Math.sin(u*Math.PI),
      .045+v*.168,a+(2*u-1)*(.318-.211*v)),brass)
    p.bar(at(.132,.063,a),at(.142,.205,a),.031,.038,0x735433)
    p.add(new CylinderGeometry(.005,.005,.017,5,1,true).rotateZ(Math.PI/2).translate(...at(.165,.21,a+.39)),steel)
  }
  p.grid(32,1,(u,v)=>at(.139,.288+.005*v,tau*u),0xd2cbb7)
  p.add(new CylinderGeometry(.029,.03,.031,12).rotateZ(Math.PI/2).translate(side*.154,0,0),0x9f2f25)
}
