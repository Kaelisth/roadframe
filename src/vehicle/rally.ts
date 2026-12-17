import { BoxGeometry,CylinderGeometry,SphereGeometry,TorusGeometry } from 'three'
import type {Panels,Point} from './panels'

/** R4, a short-tail gravel special. The folded wing boxes carry their
 * own return seams, liner and mud guards. z increases toward the rear. */
const ink=0x080b0e,black=0x15191d,trimmed=0x292e36,slate=0x434b59
const alloy=0x98a5b0,chrome=0xd3dde3,signal=0xff321d,brass=0xfbb135
const chalk=0xf9f9ec,frost=0x60dcd9,navy=0x152c5c,white=0xffffff
const pi=Math.PI,tau=2*pi
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t
const clamp=(x:number)=>Math.min(1,Math.max(0,x))
const ease=(x:number)=>clamp(x)**2*(3-2*clamp(x))
const seq=(n:number,f:(u:number)=>Point)=>Array.from({length:n+1},(_,i)=>f(i/n))
const nose=-2.046,boot=2.018
const width=(z:number)=>.912+.009*z-.036*ease((-z-1.85)/.21)-.043*ease((z-1.80)/.218)
const belt=(z:number)=>.931+.025*z-.103*ease((-z-1.04)/1.01)
const skirt=(z:number)=>{
  const d=Math.min(Math.abs(z+1.34),Math.abs(z-1.33))
  return d<.437?.383+Math.sqrt(.437**2-d**2):.164+.219*ease((.472-d)/.035)
}
const wall=(z:number,h:number)=>width(z)+.019*Math.sin((.94-h)*pi*1.15)
  -.033*ease((.33-h)/.16)-.018*ease((h-.853)/.08)
const flank=(s:number,z:number,y:number,bias=0):Point=>[s*(wall(z,y)+bias),y,z]
const bonnet=(x:number,z:number):Point=>[x,belt(z)+.044*(1-(x/.93)**4)
  +.028*ease((-z-1.09)/.18)*ease((2.04+z)/.19)*ease((.548-Math.abs(x))/.11),z]

function lower(p:Panels,t:Panels,m:Panels) {
  t.box(0,.177,.03,1.46,.082,3.92,ink)
  for(const s of [-1,1]){
    // The wheel apertures stay open behind the arch liners.
    p.grid(124,9,(u,v)=>{
      const z=lerp(nose,boot,u)
      return flank(s,z,lerp(belt(z),skirt(z),v))
    })
    p.grid(66,2,(u,v)=>{
      const z=lerp(nose,boot,u)
      return [s*lerp(wall(z,belt(z)),width(z)-.076,v),belt(z)+.017*v,z]
    })
    for(const axle of [-1.34,1.33])wing(p,t,m,s,axle)
    t.box(.941*s,.186,.01,.104,.097,1.846,black,.022)
    m.box(.973*s,.20,.018,.043,.041,1.786,slate)
    p.box(.958*s,.273,0,.064,.097,1.816,white,.013)
    // Door shut line and pull, side repeaters, small inspection plate.
    t.line([flank(s,-.775,belt(-.775),.006),flank(s,-.775,.76,.006),flank(s,-.71,.42,.006),
      flank(s,-.64,.315,.006),flank(s,.413,.31,.006),flank(s,.51,.374,.006),
      flank(s,.55,.642,.006),flank(s,.55,belt(.55),.006)],.006,ink)
    t.box(s*.936,.847,.39,.043,.048,.164,black,.011)
    m.box(s*.956,.855,.401,.017,.014,.111,slate)
    t.box(s*.96,.795,-.842,.025,.033,.085,brass)
    // Screened competition panel and low relief race number.
    t.box(.942*s,.62,-.152,.021,.474,.54,0x0d1021)
    t.box(.954*s,.62,-.152,.006,.448,.518,chalk)
    t.box(.958*s,.804,-.152,.005,.064,.515,navy)
    const num=(a:number,b:number,c:number,d:number)=>{
      // The local right direction as seen looking into the door is -s*Z.
      const len=Math.hypot(c-a,d-b)
      t.add(new BoxGeometry(.005,.039,len+.013).rotateX(Math.atan2(b-d,s*(a-c)))
        .translate(s*.958,(b+d)*.5,-.152-s*(a+c)*.5),ink)
    }
    for(const [i,c] of [signal,chalk,frost].entries()){
      t.add(new BoxGeometry(.003,.038,.031).rotateX(.39*s).translate(s*.961,.804,-.152-s*.049*(i-1)),c)
    }
    num(-.109,.466,-.109,.742)
    num(-.169,.689,-.097,.736)
    num(-.161,.48,-.057,.48)
    num(.002,.73,.161,.73)
    num(.149,.728,.149,.586)
    num(.018,.726,.018,.612)
    num(.008,.606,.15,.606)
    num(.149,.608,.094,.48)
    num(-.003,.477,.116,.477)
    // Short twin-strut mirrors, inset silver face.
    t.bar([s*.824,.973,-.69],[s*.971,1.019,-.69],.039,.064,black)
    p.box(s*1.002,1.054,-.666,.212,.121,.121,white,.042)
    t.box(s*1.002,1.054,-.611,.196,.108,.022,ink,.01)
    m.box(s*1.002,1.053,-.598,.173,.088,.011,alloy)
  }
  p.grid(42,18,(u,v)=>{
    const z=lerp(nose,-.947,v)
    return bonnet((2*u-1)*(width(z)-.012),z)
  })
  for(const s of [-1,1]){
    t.line(seq(10,u=>bonnet(s*(.721+u*.014),lerp(nose,-1.028,u))),.005,ink)
    const pin=bonnet(s*.647,-1.882)
    m.add(new CylinderGeometry(.047,.05,.013,12).translate(...pin),alloy)
    t.box(pin[0],pin[1]+.013,pin[2],.015,.023,.051,black)
    for(let i=0;i<6;i++){
      const z=-1.632+.063*i,[x,y]=bonnet(s*.273,z)
      t.add(new BoxGeometry(.268,.019,.047).rotateX(-.10).translate(x,y+.006,z),ink)
      m.add(new BoxGeometry(.27,.009,.021).rotateX(-.61).translate(x,y+.016,z+.009),slate)
    }
  }
}
function wing(p:Panels,t:Panels,m:Panels,s:number,z:number){
  const outer=z<0?1.025:1.066
  const arch=(u:number,r:number,x:number):Point=>[s*x,.366+r*Math.sin(u*pi),z-r*Math.cos(u*pi)]
  // A chamfered crown above the axle with broad boxed shoulders and a
  // short vertical lip. Wheel normals never share the body's smoothing.
  const flare=(u:number,v:number):Point=>{
    const a=arch(u,.426,outer)
    const Z=z-.619*Math.cos(pi*u),y=.387+.513*(1-Math.cos(pi*u)**4)
    const w=wall(Z,y)
    return [s*lerp(outer,w-.006,v*v),lerp(a[1],y,v),lerp(a[2],Z,v)]
  }
  p.grid(38,6,flare)
  t.grid(34,1,(u,v)=>arch(u,.42,lerp(.633,outer,v)),ink)
  // Seal the inboard return above each wheel. The through hole here is
  // especially visible under full steering lock on a bright road.
  t.grid(34,1,(u,v)=>arch(u,lerp(.172,.424,v),.634),ink)
  t.box(.633*s,.335,z,.008,.282,.85,ink)
  for(const d of [-1,1]){
    t.grid(1,1,(u,v)=>[s*lerp(.633,outer,u),lerp(.171,.378,v),z+d*.424],ink)
  }
  t.grid(32,1,(u,v)=>arch(u,.419+.012*v,outer+.003),black)
  for(let n=0;n<8;n++){
    const a=flare(.047+n*.129,.32)
    m.add(new CylinderGeometry(.009,.01,.012,6).rotateZ(pi/2).translate(...a),slate)
  }
  for(const d of [1,-1]){
    p.grid(6,3,(u,v)=>{
      const y=lerp(.19,.387,v),Z=z+(d>0?1:-1)*lerp(.426,.619,u)
      return [s*lerp(outer,wall(Z,y)-.008,u*u),y,Z]
    })
    t.box(s*(outer-.018),.27,z+d*.423,.04,.2,.022,black)
  }
  const f=z+.46
  t.add(new BoxGeometry(.286,.357,.022).rotateX(-.117).translate(s*(outer-.111),.258,f),0xbd2922)
  m.box(s*(outer-.104),.365,f+.009,.271,.027,.02,slate)
  for(const x of [.028,.12,.206])m.box(s*(outer-x),.365,f+.021,.011,.012,.006,chrome)
  t.box(s*(outer-.119),.138,f+.03,.139,.012,.008,chalk)
}

const roof=(x:number,z:number)=>1.517-.054*(x/.747)**4-.029*((z-.49)/.97)**4
const eave=(z:number)=>.755-.038*((z-.38)/1.03)**4
function cabin(p:Panels,g:Panels,t:Panels,m:Panels){
  // Pillars, channels and the four panes have a common parametric edge.
  const front=(u:number,v:number):Point=>{
    const x=2*u-1,z=lerp(-1.037,-.282,v)
    return [x*lerp(.85,eave(-.282),v),lerp(.942-.019*x*x,roof(x*eave(-.282),-.282),v),
      z-(1-x*x)*.042*(1-v)]
  }
  const hatch=(u:number,v:number):Point=>{
    const x=2*u-1
    return [x*lerp(.855,eave(1.284),v),lerp(1.022,roof(x*eave(1.284),1.284),v),lerp(1.989,1.284,v)]
  }
  const surround=(f:typeof front,left:number,right:number,bottom:number,top:number,kind:Panels)=>{
    kind.grid(18,4,(u,v)=>f(u,v*bottom))
    kind.grid(18,3,(u,v)=>f(u,lerp(top,1,v)))
    for(const [a,b] of [[0,left],[right,1]])kind.grid(4,8,(u,v)=>f(lerp(a,b,u),lerp(bottom,top,v)))
    g.grid(22,9,(u,v)=>f(lerp(left,right,u),lerp(bottom,top,v)))
    for(const v of [bottom,top])t.line(seq(12,u=>f(lerp(left,right,u),v)),.016,black)
    for(const u of [left,right])t.line(seq(6,v=>f(u,lerp(bottom,top,v))),.017,black)
  }
  surround(front,.051,.949,.049,.91,t)
  surround(hatch,.065,.935,.081,.855,p)
  t.bar([.409,1.056,1.968],[.048,1.133,1.855],.022,.031,black)
  t.bar([-.365,1.129,1.864],[.429,1.129,1.864],.023,.018,ink)
  for(const u of [.27,.71]){
    const [x,y,z]=front(u,.083)
    t.bar([x-.19,y-.01,z-.028],[x+.311,y+.017,z+.014],.018,.021,black)
  }
  p.grid(30,17,(u,v)=>{
    const z=lerp(-.282,1.284,v),x=(u*2-1)*eave(z)
    return [x,roof(x,z),z]
  })
  for(const s of [-1,1]){
    const side=(u:number,v:number):Point=>{
      const a=front(s>0?1:0,v),b=hatch(s>0?1:0,v)
      const z=lerp(a[2],b[2],u)
      const x=lerp(wall(z,belt(z)),eave(z),v)+.012*Math.sin(v*pi)
      const y=lerp(belt(z)+.017+.03*ease((z-1.185)/.78),roof(eave(z),z),v)
      return [s*x,y,z]
    }
    const skirt=(u:number,v:number):Point=>{
      const q=side(u,0)
      return [q[0],lerp(belt(q[2])-.01,q[1],v),q[2]]
    }
    p.grid(20,2,skirt)
    for(const u of [0,1]){
      const f=u===0?front:hatch
      p.grid(5,10,(a,b)=>{
        const q=f(s>0?1:0,b),r=side(u,b)
        return [lerp(q[0],r[0],a)+s*.009*Math.sin(a*pi),lerp(q[1],r[1],a),r[2]]
      })
      t.line(seq(8,v=>side(u,v)),.014,ink)
    }
    const uAt=(z:number,v:number)=>(z-side(0,v)[2])/(side(1,v)[2]-side(0,v)[2])
    // The B pillar is almost vertical. Rear windows narrow into the hatch.
    const edge=(i:number,v:number)=>[0,lerp(.042,.061,v),uAt(.474+.034*v,v),
      uAt(.589+.027*v,v),lerp(.88,.912,v),1][i]
    for(let j=0;j<5;j++){
      const f=(u:number,v:number)=>side(lerp(edge(j,v),edge(j+1,v),u),v)
      if(j%2===0){
        const panel=j===2?t:p
        panel.grid(7,8,f,j===2?black:white)
        continue
      }
      g.grid(13,7,(u,v)=>f(u,lerp(.068,.915,v)))
      t.grid(13,1,(u,v)=>f(u,.068*v),ink)
      p.grid(13,1,(u,v)=>f(u,lerp(.915,1,v)))
      for(const v of [.068,.915])t.line(seq(8,u=>f(u,v)),.014,ink)
      for(const u of [0,1])t.line(seq(5,v=>f(u,v)),.012,black)
    }
    t.line(seq(11,u=>side(u,1)),.017,ink)
    // Interior safety cage, with a crossed stay behind the buckets.
    m.line([[s*.708,.65,-.908],[s*.753,.947,-.831],[s*.666,1.366,-.196],
      [s*.647,1.39,.842],[s*.643,.5,1.434]],.027,alloy,7)
    m.bar([s*.642,1.396,.859],[-s*.641,.606,1.232],.036,.037,alloy)
    // Side impact bars and the wrapped rear braces.
    t.line([[s*.62,.74,.586],[s*.639,1.376,.629],[s*.571,1.411,.68],
      [s*.542,1.382,.728],[s*.489,1.062,1.28],[s*.425,.895,1.474]],.023,signal,7)
    m.bar([s*.694,.617,-.732],[s*.633,.958,.592],.042,.043,alloy)
    m.add(new CylinderGeometry(.032,.032,.074,9).rotateX(-1.124)
      .translate(s*.488,1.058,1.289),slate)
    // Air outlets recessed into the wide C pillar.
    for(let j=0;j<4;j++){
      const a=side(.905,.117+j*.069),b=side(.957,.117+j*.069)
      t.bar([a[0]+.008*s,a[1],a[2]],[b[0]+.008*s,b[1],b[2]],.015,.012,ink)
    }
  }
  // Roof scoop with a dark bore and an asymmetric radio whip.
  p.grid(18,4,(u,v)=>{
    const x=(u*2-1)*.332,z=lerp(-.203,.335,v)
    const y=roof(x,z)+.098*(1-ease((Math.abs(x)-.219)/.113))*(1-ease(v))-.002
    return [x,y,z]
  })
  t.box(0,1.554,-.195,.487,.076,.028,ink,.009)
  for(const s of [-1,1])t.box(s*.089,1.55,-.217,.015,.081,.012,trimmed)
  t.box(.21,1.509,.934,.053,.043,.067,ink)
  t.line([[.21,1.512,.934],[.208,1.742,1.008],[.201,1.925,1.118]],.006,black)
  m.bar([-.639,1.39,.83],[.639,1.39,.83],.038,.032,slate)
  t.box(0,.683,1.489,1.68,.399,.887,black)
  // Gravel spare, exposed spokes, wheel cradle and a three-point ratchet.
  const cx=0,cy=.982,cz=1.421
  t.add(new TorusGeometry(.282,.075,8,38).rotateX(pi/2).translate(cx,cy,cz),ink)
  t.add(new CylinderGeometry(.229,.224,.137,34,1,true).translate(cx,cy,cz),chalk)
  for(let i=0;i<10;i++)t.bar([cx,cy+.034,cz],
    [cx+.22*Math.cos(i*tau/10),cy+.069,cz+.22*Math.sin(i*tau/10)],.023,.035,chalk)
  t.add(new CylinderGeometry(.063,.071,.041,16).translate(cx,cy+.047,cz),slate)
  for(let i=0;i<3;i++){
    const a=tau*i/3+pi/2
    const strap=(r:number,h:number):Point=>[r*Math.cos(a),h,cz+r*Math.sin(a)]
    t.bar(strap(0,1.074),strap(.338,1.059),.026,.031,signal)
    t.bar(strap(.338,1.059),strap(.382,.879),.026,.031,signal)
  }
  m.box(0,1.089,cz,.07,.019,.09,alloy)
  t.box(0,1.098,cz,.044,.008,.048,black)
}

function frontClip(p:Panels,t:Panels,m:Panels,lamps:Panels){
  // Pressed valance surrounding separate cooling apertures.
  p.box(0,.272,-2.012,1.811,.218,.208,white,.04)
  t.box(0,.184,-2.077,1.824,.051,.152,black,.022)
  t.box(0,.459,-2.032,1.865,.152,.212,trimmed,.046)
  p.box(0,.636,-2.008,1.753,.316,.105,white,.036)
  t.box(0,.607,-2.07,1.706,.21,.064,ink,.03)
  t.box(0,.292,-2.124,.8,.15,.026,ink)
  for(let i=-3;i<=3;i++)m.box(0,.292+i*.017,-2.142,.771,.005,.008,slate)
  for(const s of [-1,1]){
    t.box(.617*s,.28,-2.119,.312,.104,.013,black)
    for(let i=-3;i<=3;i++)t.box((.609+i*.037)*s,.28,-2.13,.011,.091,.012,slate)
    t.box(s*.798,.619,-2.107,.091,.133,.014,brass)
    m.box(s*.629,.62,-2.112,.217,.139,.019,chrome)
    lamps.box(s*.63,.625,-2.126,.195,.119,.013,0xd1e3e7)
    for(const v of [-1,0,1])m.box(.632*s,.622+.028*v,-2.135,.185,.005,.002,alloy)
    t.box(s*.64,.453,-2.135,.217,.073,.009,ink)
    m.box(s*.609,.455,-2.147,.109,.049,.018,alloy)
    t.box(s*.695,.454,-2.148,.047,.052,.018,brass)
    // Twin long-range halogen units on each side of a removable lamp bar.
    for(let j=0;j<2;j++){
      const r=j?.107:.123,x=s*(j?.377:.126),y=j?.714:.753,z=-2.219
      t.add(new CylinderGeometry(r,r*.8,.142,20).rotateX(-pi/2).translate(x,y,z+.067),ink)
      t.bar([x,y,z+.061],[x,.521,-2.078],.033,.054,slate)
      m.add(new TorusGeometry(r,.009,5,24).translate(x,y,z-.006),chrome)
      lamps.add(new SphereGeometry(1,18,9).scale(r*.946,r*.946,.027).translate(x,y,z),j?0xffdc71:0xfffbed)
      m.box(x,y-r-.012,z+.021,.058,.018,.06,slate)
    }
  }
  m.bar([-.483,.571,-2.138],[.483,.571,-2.138],.034,.026,alloy)
  t.add(new TorusGeometry(.042,.012,6,14).translate(.362,.218,-2.172),signal)
}
function rearClip(p:Panels,t:Panels,m:Panels,tail:Panels){
  // High shoulder, deeply inset plate, separate steel sockets and lamp bars.
  p.box(0,.777,1.966,1.828,.464,.149,white,.039)
  p.box(0,.327,1.961,1.765,.247,.213,white,.031)
  t.box(0,.492,1.991,1.9,.174,.226,trimmed,.038)
  m.box(0,.512,2.101,1.805,.018,.012,slate)
  t.box(0,.748,2.043,1.743,.252,.042,ink,.019)
  t.box(0,.729,2.07,.72,.187,.02,0x202630,.009)
  t.box(0,.746,2.083,.469,.139,.008,0xe3e4d7)
  t.box(-.212,.746,2.089,.037,.13,.006,0x1155bf)
  // An embossed RF 419 plate stays readable in the rear chase view.
  const strokes:number[][][]=[
    [[0,1,0,0],[0,0,1,0],[1,0,1,.48],[1,.48,0,.48],[.41,.48,1,1]],
    [[0,1,0,0],[0,0,1,0],[0,.48,.8,.48]],
    [[.75,0,0,.62],[0,.62,1,.62],[.8,0,.8,1]],
    [[.26,.25,.6,.02],[.6,0,.6,1],[.15,1,1,1]],
    [[0,.01,1,.01],[0,0,0,.5],[0,.5,1,.5],[1,0,1,1],[1,1,.09,1]],
  ]
  strokes.forEach((letter,i)=>{
    const x=-.161+i*.069+(i>=2?.024:0)
    const point=(u:number,v:number):Point=>[x+.046*u,.788-.086*v,2.092]
    for(const [a,b,c,d] of letter)t.bar(point(a,b),point(c,d),.012,.007,ink)
  })
  // Vents in the rear apron and a red motorsport tow loop.
  t.box(0,.293,2.069,1.008,.106,.029,ink,.013)
  for(let i=-12;i<=12;i++)t.add(new BoxGeometry(.011,.099,.014).rotateZ(-.27).translate(i*.038,.292,2.088),slate)
  m.box(0,.184,1.966,1.72,.049,.285,slate)
  t.add(new TorusGeometry(.045,.013,6,16).translate(.313,.197,2.142),signal)
  for(const s of [-1,1]){
    p.box(s*.879,.496,1.826,.16,.203,.204,white,.031)
    t.box(s*.538,.495,2.088,.093,.181,.055,black,.022)
    m.box(s*.276,.846,2.072,.066,.026,.018,chrome)
    // Lens divisions, amber outer end, backup bar and wraparound reflector.
    const x=s*.624
    t.box(x,.744,2.063,.464,.197,.043,0x460714,.019)
    tail.box(x,.767,2.094,.431,.103,.023,0xff9271,.01)
    tail.box(s*.626,.675,2.09,.193,.041,.019,0xbb7755)
    t.box(s*.474,.673,2.089,.108,.045,.017,0xb2c3cf)
    t.box(s*.787,.673,2.089,.107,.045,.017,0xff870d)
    for(let i=-2;i<=2;i++)t.box(x+i*.083,.767,2.107,.006,.098,.005,0x781221)
    t.box(s*.789,.325,2.072,.126,.036,.019,0xb5201c)
    t.box(s*.75,.936,2.047,.084,.019,.018,black)
    m.bar([s*.756,.91,2.059],[s*.756,.961,2.059],.016,.013,chrome)
    // A two-plane trailing-edge aerofoil supported from the hatch.
    t.bar([s*.563,1.277,1.642],[s*.597,1.529,1.786],.047,.1,ink)
    t.add(new BoxGeometry(.029,.173,.346).rotateX(.15).translate(s*.927,1.524,1.818),black)
    m.box(s*.942,1.521,1.811,.008,.023,.117,chrome)
    t.box(s*.433,1.515,1.82,.027,.025,.337,slate)
  }
  for(const x of [-.721,-.59]){
    m.add(new CylinderGeometry(.061,.054,.328,24,1,true).rotateX(pi/2).translate(x,.186,2.03),chrome)
    t.add(new CylinderGeometry(.055,.052,.225,20).rotateX(pi/2).translate(x,.186,2.064),ink)
    t.add(new CylinderGeometry(.055,.055,.022,20,1,true).rotateX(pi/2).translate(x,.186,2.185),ink)
    m.add(new TorusGeometry(.057,.006,6,24).translate(x,.186,2.194),chrome)
  }
  p.grid(24,8,(u,v)=>[1.836*(u-.5),1.521+.054*v-.022*Math.sin(v*pi)+.01*(u*2-1)**2,1.648+.304*v])
  t.box(0,1.573,1.962,1.869,.05,.034,ink,.012)
  t.box(0,1.512,1.645,1.853,.026,.045,black)
  tail.box(0,1.575,1.984,.361,.022,.016,white)
}

export function rally(p:Panels,g:Panels,t:Panels,m:Panels,head:Panels,tail:Panels) {
  lower(p,t,m)
  cabin(p,g,t,m)
  frontClip(p,t,m,head)
  rearClip(p,t,m,tail)
  // Geometry tint, independent of the colour selected in the garage.
  t.box(0,.955,2.041,.24,.057,.009,navy)
  for(const [i,c] of [signal,chalk,frost].entries()){
    t.add(new BoxGeometry(.035,.039,.007).rotateZ(-.39).translate(-.043+i*.048,.955,2.049),c)
  }
}

export function gravelWheel(p:Panels,side:number){
  const v=(r:number,a:number,d:number):Point=>[d*side,r*Math.cos(a),r*Math.sin(a)]
  p.grid(48,1,(u,w)=>v(.212+w*.039,tau*u,.146),chalk)
  p.grid(48,1,(u,w)=>v(.251,tau*u,.112+.034*w),0xa8b2ba)
  for(let i=0;i<12;i++){
    const a=i*tau/12
    p.bar(v(.05,a,.155),v(.231,a+.05,.152),.035,.035,chalk)
    p.bar(v(.16,a,.154),v(.218,a-.114,.153),.021,.023,chalk)
  }
  p.add(new CylinderGeometry(.081,.078,.019,24).rotateZ(pi/2).translate(side*.15,0,0),chalk)
  p.add(new CylinderGeometry(.032,.029,.016,18).rotateZ(pi/2).translate(side*.17,0,0),navy)
  for(let k=0;k<3;k++)p.grid(11,1,(u,w)=>v(.293+w*.008,.23+k*tau/3+u*.79,.139),0xa7a39a)
}
