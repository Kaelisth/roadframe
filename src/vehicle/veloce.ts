import { CylinderGeometry, SphereGeometry } from 'three'
import { type Panels, type Point } from './panels'

// VX12. The scuttle, greenhouse, buttresses and rear power unit share
// the same stations as the cut line of the doors. All measurements are m.
const white=0xffffff, carbon=0x1b222a, rubber=0x11151b, voids=0x07090d
const gunmetal=0x5c636a, satin=0xc2cbd0, bronze=0xae7e47, ceramic=0x303a43
const warm=0xffefd1, diode=0xf7feff
const sides=[-1,1]
const mix=(a:number,b:number,t:number)=>a+(b-a)*t
function smooth(lo:number,hi:number,q:number) {
  const t=Math.max(0,Math.min(1,(q-lo)/(hi-lo)))
  return t*t*(3-2*t)
}
function blend(a:Point,b:Point,t:number):Point{
  return [mix(a[0],b[0],t),mix(a[1],b[1],t),mix(a[2],b[2],t)]
}
const near=(x:number,sigma:number)=>Math.exp(-((x/sigma)**2))
const sphere=(p:Point,x:number,y:number,z:number)=>new SphereGeometry(1,14,9).scale(x,y,z).translate(...p)
function trace(n:number,p:(t:number)=>Point) {
  return Array.from({length:n+1},(_,i)=>p(i/n))
}
type Stations=readonly (readonly [number,number,number,number])[]
function fair(rows:Stations,z:number,col:1|2|3) {
  let k=0
  while(k<rows.length-2&&z>rows[k+1][0])k++
  const a=rows[Math.max(0,k-1)],b=rows[k],c=rows[k+1],d=rows[Math.min(rows.length-1,k+2)]
  const span=c[0]-b[0],t=Math.max(0,Math.min(1,(z-b[0])/span))
  const l=(c[col]-a[col])/(c[0]-a[0]),r=(d[col]-b[col])/(d[0]-b[0])
  return mix(b[col],c[col],t*t*(3-2*t))+t*(1-t)*span*(l*(1-t)-r*t)
}

// station / half beam / centre / fender crown
const shape:Stations=[
  [-2.24,.872,.421,.482],[-2.14,.946,.482,.572],[-1.91,.994,.551,.716],
  [-1.52,1.001,.611,.809],[-1.31,1.005,.664,.846],[-1.02,.984,.718,.811],
  [-.74,.947,.738,.762],[-.16,.926,.771,.704],[.315,.937,.784,.748],
  [.82,1.022,.814,.874],[1.24,1.051,.831,.947],[1.53,1.048,.838,.935],
  [1.862,1.027,.818,.911],[2.033,.994,.798,.86],[2.207,.952,.781,.785],
]
// station / half canopy / roof / belt
const canopy:Stations=[
  [-1.198,.685,.692,.732],[-1.022,.708,.808,.762],[-.65,.702,.996,.889],
  [-.28,.638,1.157,1.08],[-.038,.597,1.224,1.149],[.22,.59,1.245,1.174],
  [.51,.607,1.237,1.16],[.758,.629,1.184,1.101],[1.035,.652,1.034,.996],
]
const width=(z:number)=>fair(shape,z,1)
const peak=(z:number)=>fair(shape,z,3)
const centre=(z:number)=>fair(shape,z,2)
const waist=(z:number)=>.79-.067*near(z+1.241,.344)-.037*near(z-.08,.57)
function crown(z:number,t:number){
  const u=Math.abs(t),rise=peak(z)-centre(z)
  const fender=near(z+1.327,.405)
  return centre(z)+rise*smooth(.39-.055*fender,.862-.201*fender,u)-.033*smooth(.924,1,u)+
    .014*near(u-.868,.063)+.012*near(u-.377,.042)*near(z+1.36,1.04)-
    .028*near(u-.534,.108)*near(z+1.62,.36)
}
function top(s:number,z:number,u:number,y=0):Point {
  return [s*u*width(z),crown(z,u)+y,z]
}
function belt(s:number,z:number):Point {
  return top(s,z,waist(z)/width(z))
}
function bubble(z:number,t:number):Point {
  const w=fair(canopy,z,1),h=fair(canopy,z,2)
  return [t*w,mix(h,fair(canopy,z,3),t*t*(.65+.35*t*t)),z]
}

const radius=.409
function arch(z:number){
  const r=Math.min(Math.abs(z+1.34),Math.abs(z-1.33))
  return r>radius+.0001?.149:.365+Math.sqrt(Math.max(0,radius**2-r*r))
}
function flank(s:number,z:number,t:number,lift=0,floor=arch(z)):Point {
  const y=mix(floor,crown(z,1),t)
  const scoop=near(z-.526,.45)*near(t-.56,.313)
  const lip=near(t-.908,.073)
  const wheel=Math.min(Math.abs(z+1.34),Math.abs(z-1.33))
  const archLip=near(Math.hypot(wheel,y-.365)-.41,.042)
  const tuck=smooth(0,.28,1-t)*(.029-.023*archLip+.012*lip)
  const x=width(z)-tuck-.094*scoop+.016*lip*(1-t)+lift
  return [s*x,y,z]
}
function skin(p:Panels,k:Panels,m:Panels) {
  // Front load-bearing deck and rear lip. Cut real apertures around
  // the seats and engine rather than burying them under a solid hull.
  p.grid(36,24,(u,v)=>top(1,mix(-2.24,-1.198,v),2*u-1),white,true)
  p.grid(36,5,(u,v)=>top(1,mix(1.934,2.207,v),2*u-1),white,true)
  function well(z:number){
    if(z<1.035)return waist(z)
    return mix(waist(1.035),.507,smooth(1.035,1.915,z))
  }
  for(const s of sides){
    p.grid(8,56,(u,v)=>{
      const z=mix(-1.198,1.934,v)
      return top(s,z,mix(well(z)/width(z),1,u))
    },white,s>0)
    // Separate arch returns and visible bevels give the openings real
    // thickness at full steering lock. Both inner tubs live in coachwork.
    for(const hub of [-1.34,1.33]){
      const at=(u:number)=>hub-radius*Math.cos(u*Math.PI)
      p.grid(30,4,(u,v)=>flank(s,at(u),v),white,s>0)
      k.grid(30,1,(u,v)=>{
        const [x,y,z]=flank(s,at(u),0)
        return [mix(x,s*.821,v),y-.014*v,z]
      },voids,s>0)
      k.line(trace(19,u=>flank(s,at(u),0,.001)),.005,ceramic,4)
      for(const end of sides){
        const z=hub+end*radius
        k.grid(2,2,(u,v)=>[s*mix(.635,width(z)-.024,u),.146+.221*v,z],voids)
      }
    }
    for(const [a,b,n] of [[-2.24,-1.34-radius,8],[-1.34+radius,1.33-radius,23],[1.33+radius,2.207,8]]){
      p.grid(n,9,(u,v)=>flank(s,mix(a,b,u),v,0,.149),white,s>0)
      k.grid(n,1,(u,v)=>{
        const [x,y,z]=flank(s,mix(a,b,u),0,0,.149)
        return [mix(x,s*.612,v),y-.022*v,z]
      },carbon)
    }
    // Vertical NACA channel, scalloped undercut and the flying outside
    // strake that bridges it. The throat narrows behind the door.
    const throat=(u:number,v:number,off=0):Point=>{
      const z=mix(.085+v*.331,.795+.034*Math.sin(Math.PI*v),u)
      return flank(s,z,.155+.654*v+.029*Math.sin(u*Math.PI),.008+off,.149)
    }
    k.grid(9,9,throat,rubber,s>0)
    for(let j=1;j<7;j++){
      const t=j/7
      k.bar(throat(.4,t,.002),throat(.97,t,.003),.007,.017,ceramic)
    }
    p.grid(12,4,(u,v)=>{
      const z=mix(-.9,.8,u)+.032*v
      const a=Math.max(0,z-.016)
      const y=.191+.347*a*a+.066*v
      return [s*(.95-.063*near(z+.27,.41)+.029*a+.055*Math.sin(v*Math.PI)),y,z]
    },white,s<0)
    k.line([[s*.924,.123,-.954],[s*.926,.115,-.72],[s*.931,.12,-.129],
      [s*.959,.127,.2],[s*1.02,.163,.834]],.037,carbon,6)
    p.line([[s*.943,.119,-.917],[s*.95,.116,-.35],[s*.976,.133,.264],[s*1.048,.15,.849]],.009,white)
    // Panel gaps, a small flush handle and the swept camera mirror.
    for(const z0 of [-.795,.36])k.line(trace(12,u=>flank(s,z0-.094*Math.sin(u*Math.PI)+.04*u,.15+.838*u,.003,.149)),.0041,rubber,4)
    m.bar(flank(s,.167,.918,.006),flank(s,.306,.918,.005),.016,.014,gunmetal)
    k.bar([s*.824,.78,-.685],[s*1.015,.878,-.587],.032,.052,carbon)
    p.add(sphere([s*1.012,.898,-.598],.106,.044,.108))
    k.add(sphere([s*1.014,.877,-.577],.101,.034,.089),carbon)
    m.add(sphere([s*1.014,.892,-.526],.082,.027,.028),satin)
  }
}

function cell(p:Panels,g:Panels,k:Panels,m:Panels) {
  const cowl=(z:number,t:number):Point=>{
    const q=bubble(z,t)
    if(z<-.93)return blend(top(1,z,t*waist(z)/width(z)),q,smooth(-1.198,-.93,z))
    return q
  }
  const side=(s:number,z:number,t:number):Point=>{
    const a=belt(s,z),b=cowl(z,s)
    const q=blend(a,b,t)
    q[0]+=s*.022*Math.sin(t*Math.PI)*smooth(-1.198,-.51,z)
    return q
  }
  // The visor wraps beneath a single cantilever roof. Full-height black
  // pillars behind the seats; no second glass surface inside the cabin.
  g.grid(24,18,(u,v)=>cowl(mix(-1.198,-.048,v),2*u-1),white,true)
  // Scuttle return: the dark base of the windshield continues to the
  // dash. No line of sight through the ground beside the wheel tubs.
  k.grid(20,4,(u,v)=>{
    const q=blend(cowl(-1.198,u*2-1),[(u*2-1)*.742,.808,-.558],v)
    q[1]-=.064*Math.sin(Math.PI*v)
    return q
  },rubber,true)
  p.grid(22,9,(u,v)=>cowl(mix(-.048,.648,v),2*u-1),white,true)
  g.grid(20,8,(u,v)=>cowl(mix(.648,1.035,v),2*u-1),white,true)
  k.line(trace(16,u=>cowl(-.047,2*u-1)),.015,voids)
  k.line(trace(16,u=>cowl(.649,2*u-1)),.016,rubber)
  for(const s of sides) {
    g.grid(23,6,(u,v)=>side(s,mix(-1.198,.585,u),v),white,s>0)
    p.grid(8,6,(u,v)=>side(s,mix(.585,1.035,u),v),white,s>0)
    p.line(trace(18,u=>cowl(mix(-1.157,.745,u),s)),.021,white,7)
    k.line(trace(16,u=>side(s,mix(-1.157,.627,u),.904)),.016,carbon)
    k.line(trace(15,u=>belt(s,mix(-1.154,1,u))),.015,rubber)
    k.line(trace(7,u=>side(s,.585,u)),.031,carbon)
    k.line(trace(7,u=>side(s,.4,u)),.012,voids)
    // Twin structural arches curve away from the rear window and
    // leave the engine visible between the flanks.
    const outside=(t:number):Point=>{
      const foot=top(s,mix(1.035,1.934,t),mix(.944,.613,t),.009)
      const q=blend(bubble(1.035,s),foot,smooth(0,.974,t))
      q[2]=foot[2]
      return q
    }
    const inside=(t:number):Point=>{
      const z=mix(1.035,1.934,t)
      return [s*mix(.563,.501,t),mix(1.012,.812,smooth(0,1,t)),z]
    }
    const spine=(t:number,v:number):Point=>{
      const q=blend(inside(t),outside(t),v)
      q[1]+=.047*Math.sin(Math.PI*v)*Math.sin(Math.PI*t)
      return q
    }
    p.grid(18,5,spine,white,s<0)
    k.grid(18,2,(u,v)=>{
      const q=inside(u)
      return [q[0],mix(q[1],.758,v),q[2]]
    },carbon)
    p.grid(18,2,(u,v)=>{
      const z=mix(1.035,1.934,u)
      const x=mix(waist(1.035),.507,smooth(1.035,1.915,z))
      return blend(outside(u),top(s,z,x/width(z)),v)
    },white)
    m.line(trace(13,t=>spine(t,.12)),.005,satin)
  }
  // The roof ram inlet starts with an open oval lip and flattens into
  // the glazing. Independently shaded inner return, no intersecting cap.
  const ram=(u:number,v:number,offset=0):Point=>{
    const x=(u*2-1),z=.199+.729*v
    const lateral=.136*x*(1-.67*smooth(.018,1,v))
    const q=bubble(z,lateral/fair(canopy,z,1))
    q[1]+=(.005+.064*Math.pow(Math.max(0,1-x**4),.52))*(1-v**3)+offset
    return q
  }
  p.grid(14,16,ram,white,true)
  for(const u of [0,1]){
    p.grid(12,1,(t,v)=>ram(u,t,-.012*v),white,u===1)
    k.grid(5,1,(t,v)=>ram(u,.164*t,-.013*v),carbon)
  }
  k.grid(14,1,(u,v)=>{
    const q=ram(u,.069*v,-.006)
    q[1]=mix(q[1],1.23,v)
    return q
  },voids)
  k.grid(14,1,(u,v)=>ram(u,.078*v,-.006),rubber)
  k.grid(14,1,(u,v)=>ram(u,0,-.008*v),gunmetal)
  p.grid(6,1,(u,v)=>ram(.48+v*.04,.187+.794*u,.002),0xbbbdc1)
}

function powerUnit(p:Panels,g:Panels,k:Panels,m:Panels) {
  const bonnet=(z:number,u:number):Point=>{
    const t=(z-1.035)/.899
    return [u*mix(.565,.501,t),mix(1.032,.827,smooth(-.1,1,t))-.027*u*u,z]
  }
  k.box(0,.59,1.453,1.37,.277,.97,voids)
  k.box(0,.876,1.02,1.205,.27,.049,rubber)
  k.grid(16,2,(u,v)=>blend(bubble(1.035,u*2-1),bonnet(1.035,u*2-1),v),carbon)
  g.grid(14,14,(u,v)=>bonnet(mix(1.035,1.934,v),2*u-1),white,true)
  p.grid(16,2,(u,v)=>blend(top(1,1.934,(u*2-1)*.507/width(1.934)),bonnet(1.934,u*2-1),v))
  k.box(0,.758,1.435,.238,.155,.773,ceramic,.024)
  for(const s of sides){
    m.box(s*.354,.781,1.382,.194,.075,.612,0x88211b,.027)
    m.box(s*.378,.819,1.381,.052,.009,.539,satin)
    for(let n=0;n<6;n++){
      const z=1.147+n*.095
      const runner=new CylinderGeometry(.039,.034,.228,12).rotateZ(s*1.18).translate(s*.202,.814-.055*smooth(1.31,1.622,z),z)
      m.add(runner,n%3===0?bronze:satin)
      k.box(s*.112,.835,z,.033,.031,.055,gunmetal)
    }
    for(let i=0;i<4;i++){
      const z=1.593+i*.071
      k.line(trace(6,u=>bonnet(z,s*(.139+.801*u))),.014,rubber,5)
    }
    k.line(trace(12,u=>bonnet(1.035+u*.899,s)),.022,carbon)
  }
  p.line(trace(12,u=>bonnet(1.035+u*.899,0)),.024,white)
}

function prow(p:Panels,k:Panels,m:Panels,h:Panels){
  // Sculpted nose. The upper lip follows the bonnet, then the two
  // ducts run back from it to inclined radiator cores.
  const edge=(t:number):Point=>{
    const x=t*.824
    return [x,.359+.048*t*t-.017*near(t,.26),-2.301+.043*t*t]
  }
  const base=(t:number):Point=>{
    return [t*.792,.171+.022*t**4+.025*near(t,.165),-2.289+.041*t*t]
  }
  const splitter=(t:number):Point=>[.918*t,.113+.027*t*t,-2.332+.128*t*t-.026*t**6]
  const slot=(t:number,v:number,lift=0):Point=>{
    const q=blend(base(t),edge(t),v)
    q[2]+=.061*Math.sin(Math.PI*v)+lift
    return q
  }
  p.grid(36,3,(u,v)=>{
    const t=2*u-1
    const q=blend(top(1,-2.24,t),edge(t),v)
    q[1]+=.011*Math.sin(Math.PI*v)
    return q
  })
  k.grid(30,4,(u,v)=>slot(u*2-1,v),voids)
  k.grid(30,2,(u,v)=>blend(splitter(2*u-1),base(2*u-1),v),carbon)
  k.grid(24,1,(u,v)=>{
    const [x,y,z]=splitter(u*2-1)
    return [x,y-.015*v,z+.008*v]
  },ceramic)
  k.grid(24,1,(u,v)=>{
    const [x,y,z]=splitter(u*2-1)
    return [x,y-.014+v*.032,z+.475*v]
  },rubber)
  for(let i=-13;i<=13;i++){
    const x=i/14
    k.grid(1,4,(u,v)=>slot(x+.012*u,.076+.845*v,-.013-.005*u),ceramic)
  }
  for(const s of sides){
    p.grid(6,4,(u,v)=>{
      const q=blend(flank(s,-2.24,u),slot(s,u),v)
      q[0]+=s*.021*Math.sin(Math.PI*v)
      return q
    },white)
    k.grid(2,2,(u,v)=>{
      const q=blend(splitter(s),base(s),u)
      return blend(q,flank(s,-2.153-.087*u,0),v)
    },carbon)
    // Curved carbon canards grow out of the air curtains.
    k.grid(8,3,(u,v)=>{
      const q=flank(s,-2.158+.321*u,.071+.158*u*u+.06*v,.01+.037*v*Math.sin(Math.PI*u))
      return q
    },carbon,s>0)
    p.grid(4,6,(u,v)=>{
      const t=s*(.26+.226*v+.053*u+.092*v*(1-v))
      return slot(t,v,-.011-.055*Math.sin(Math.PI*v)*(1+.15*Math.sin(Math.PI*u)))
    },white)
    k.grid(2,6,(u,v)=>slot(s*(.257+.221*v+.099*v*(1-v)+.003*u),v,-.059*u*Math.sin(Math.PI*v)),carbon)
    p.grid(16,1,(u,v)=>{
      const q=slot(s*(.064+.915*u),.013+.074*v,-.017)
      q[2]-=.017*(1-v)
      return q
    },white)
    const line=(z:number,q:number,h=0):Point=>top(s,z,q,h)
    const brow=(u:number,v:number,h=0):Point=>{
      const z=-2.203+.084*u+.247*u*u+.115*v
      const lateral=.573+u*.368-.074*v
      return line(z,lateral,h+.016*Math.sin(Math.PI*v))
    }
    k.grid(18,6,(u,v)=>brow(u,v,.011),voids,s>0)
    // Two folded light guides and three ellipsoidal projectors.
    for(let i=0;i<2;i++){
      h.line(trace(11,u=>brow(.03+.933*u,.14+i*.72,.016)),i?.007:.012,diode,7)
    }
    for(let i=0;i<3;i++){
      const u=.19+i*.184
      m.add(sphere(brow(u,.48,.019),.031,.021,.026),satin)
      h.add(sphere(brow(u,.39,.027),.023,.016,.025),warm)
    }
    // Hot-air exit behind the radiator and slits above each wheel.
    const vent=(u:number,v:number,h=0):Point=>line(-1.949+.533*u+.032*v,.136+.246*v+.068*u,h)
    k.grid(8,4,(u,v)=>vent(u,v,.007),rubber)
    for(let i=0;i<5;i++){
      const u=.134+i*.178
      k.line(trace(6,v=>vent(u,v,.011)),.008,gunmetal,4)
    }
    for(let j=0;j<5;j++){
      const slit=(u:number,v:number)=>line(-1.361+j*.057+.051*u+.021*v,.739+.172*u,.005+.008*v)
      k.grid(6,1,slit,rubber)
    }
    k.line(trace(12,u=>line(-2.197+u*.953,.465+.222*u,.002)),.0039,carbon,4)
  }
  m.bar([-.028,.466,-2.149],[0,.451,-2.178],.024,.035,bronze)
  m.bar([.028,.466,-2.149],[0,.451,-2.178],.024,.035,bronze)
}

export const vxTail={width:1.676,y:.679,z:2.258} as const

function plaque(k:Panels,m:Panels) {
  // Recess with four individual raised alloy glyphs. The mounting plate
  // shares the carbon finish with the plenum behind it.
  k.box(0,.305,2.227,.341,.109,.071,rubber,.014)
  m.box(0,.306,2.264,.312,.081,.007,gunmetal)
  k.box(0,.306,2.268,.306,.076,.006,voids)
  const letter=(left:number,points:number[])=>{
    for(let j=2;j<points.length;j+=2){
      const at=(i:number):Point=>[left+.042*points[i],.283+.045*points[i+1],2.274]
      m.bar(at(j-2),at(j),.008,.006,satin)
    }
  }
  letter(-.113,[0,1,.5,0,1,1])
  letter(-.049,[0,1,1,0]);letter(-.049,[0,0,1,1])
  letter(.008,[.2,.76,.64,1,.64,0]);letter(.008,[.21,0,1,0])
  letter(.068,[0,.74,.12,.99,.84,.99,1,.82,1,.66,.03,.04,1,.04])
  for(const s of sides)m.box(s*.137,.305,2.274,.006,.006,.006,bronze)
}

function gallery(p:Panels,k:Panels,m:Panels,r:Panels){
  // A single cast shoulder wraps around the two rear corners. Matching
  // endpoints on the outer flanks keep the radiator aperture enclosed.
  const corner=2.207
  function rim(t:number):Point{
    return [t*.903,.721+.019*smooth(.48,.88,Math.abs(t))-.028*t**8,2.28-.05*t*t]
  }
  function sill(t:number):Point{
    const x=Math.abs(t)
    return [t*.886,.404-.083*smooth(.181,.66,x)+.086*smooth(.77,1,x),
      2.269-.048*t*t]
  }
  p.grid(36,2,(u,v)=>{
    const x=u*2-1
    const q=blend(top(1,corner,x),rim(x),v)
    q[1]+=.009*Math.sin(Math.PI*v)
    return q
  })
  k.grid(36,5,(u,v)=>{
    const t=u*2-1
    const q=blend(sill(t),rim(t),v)
    q[2]-=.069*Math.sin(Math.PI*v)
    return q
  },voids)
  const ramp=(x:number,t:number):Point=>[x,.105+(.1+.065*near(Math.abs(x)-.393,.235))*t*t,
    1.785+.501*t-.046*x*x]
  for(const s of sides){
    p.grid(7,4,(u,v)=>{
      const q=blend(flank(s,corner,u),blend(sill(s),rim(s),u),v)
      q[0]+=s*.026*Math.sin(Math.PI*v)*(1-smooth(.04,.74,u))
      q[2]+=.026*Math.sin(Math.PI*v)
      return q
    },white,s<0)
    // Ribbon LEDs follow a continuous dark blade, then fold outboard.
    const light=(u:number,v:number,bias=0):Point=>{
      const t=.064+.928*u
      const a=rim(s*t)
      const drop=.043+.021*Math.sin(Math.PI*u)-.036*smooth(.57,.92,u)+.023*u**12
      return [a[0],a[1]-drop+(.014+.006*u)*v,a[2]+.004-.011*u*u+bias]
    }
    k.grid(19,3,(u,v)=>light(u,v*4.5-2.4,-.007),rubber,s<0)
    r.grid(26,2,light,0xff563b,s<0)
    for(const d of [0,1]){
      r.grid(16,1,(u,v)=>light(.57*d+u*.424,.32*v-.63,-.001),0xbe2718,s<0)
    }
    r.line([light(1,.31),[s*.924,.662,2.221],[s*.957,.674,2.155],[s*.968,.701,2.101]],.009,0xff5234,5)
    // Debossed fin stack. Each blade overlaps the inner edge of the cove.
    for(let j=0;j<6;j++){
      const y=.345+j*.048
      k.grid(8,1,(u,v)=>{
        const x=mix(.19+.217*(1-smooth(.339,.459,y)),.869,u)
        return [s*x,y+.044*x*x+.011*v,2.243-.039*x*x-.026*v+.01*(1-j/5)]
      },j%2?ceramic:0x28323e)
    }
    // The titanium mouth rolls inward on itself. The bore ends deep in
    // the black plenum, away from the bright moving environment reflection.
    const tube=(radius:number,z:number,t:number):Point=>{
      const a=2*Math.PI*t
      return [s*.089+radius*Math.cos(a),.519+radius*.92*Math.sin(a),z]
    }
    const section=[[.089,2.17,gunmetal],[.079,2.288,gunmetal],
      [.073,2.298,satin],[.067,2.294,bronze],[.061,2.226,rubber]]
    for(let i=1;i<section.length;i++){
      const [ra,za]=section[i-1], [rb,zb,tint]=section[i]
      const part=i===4?k:m
      part.grid(20,1,(u,v)=>tube(mix(ra,rb,v),mix(za,zb,v),u),tint)
    }
    k.grid(20,1,(u,v)=>tube(.061*v,2.226,u),voids)
    // Short side extractors wrap back into the wheel house.
    const exit=(u:number,v:number,lift=.005):Point=>{
      const z=1.823+.384*u+.139*(1-u)*v*v
      return flank(s,z,.127+.467*v-.052*(1-u)*v-.044*u*(1-v),lift,.149)
    }
    k.grid(8,5,exit,rubber,s>0)
    for(let n=0;n<4;n++){
      k.grid(6,2,(u,v)=>exit(.082+.918*u,.109+.215*n+.071*v,.01+.021*v*Math.sin(Math.PI*u)),gunmetal)
    }
    p.grid(8,2,(u,v)=>exit(u,.984+v*.077,.009+.019*Math.sin(Math.PI*(u+.06))),white,s>0)
    m.bar([s*.044,.697,2.276],[0,.649,2.263],.011,.012,satin)
    m.bar([s*.027,.707,2.277],[0,.676,2.268],.009,.012,bronze)
  }
  const lip=(t:number):Point=>{
    const p=sill(t)
    return [p[0]*1.022,p[1]-.048-.065*t**10,p[2]-.017+.016*t*t]
  }
  p.grid(36,3,(u,v)=>{
    const t=2*u-1,q=blend(lip(t),sill(t),v)
    q[2]+=.016*Math.sin(Math.PI*v)
    return q
  },white)
  // Rear valance encloses the venturis. Thicker fins meet the duct
  // floor along their entire length, with bevelled, raked trailing tips.
  k.grid(36,2,(u,v)=>blend(ramp((u*2-1)*.906,1),lip(2*u-1),v),rubber)
  k.grid(34,6,(u,v)=>ramp((2*u-1)*.906,v),carbon)
  for(const x of [-.9,-.71,-.47,-.23,.23,.47,.71,.9]){
    const fin=(u:number,v:number,side:number):Point=>{
      const q=ramp(x,u)
      return [x+side*.009,mix(.098+.025*u,q[1]+.003,v),q[2]-.049*u**3*(1-v)]
    }
    for(const side of sides)k.grid(5,1,(u,v)=>fin(u,v,side),voids,side===1)
    k.grid(1,1,(u,v)=>fin(1,v,2*u-1),gunmetal)
    k.grid(5,1,(u,v)=>fin(u,0,2*v-1),ceramic)
  }
  for(const s of sides){
    k.grid(3,2,(u,v)=>blend(ramp(s*.906,u),blend(flank(s,corner,0),lip(s),u),v),carbon)
    r.box(s*.728,.25,2.254,.096,.014,.014,0x782016)
  }
  plaque(k,m)
}

function foil(p:Panels,k:Panels,m:Panels,r:Panels){
  for(const side of sides){
    k.box(.518*side,.839,2.038,.082,.103,.185,voids,.015)
    m.box(.518*side,.871,2.035,.058,.085,.133,gunmetal,.009)
  }
  m.mark(12)
  for(const s of sides) m.bar([.518*s,.86,2.032],[s*.518,.931,2.041],.032,.085,satin)
  m.mark(0)
  // The top, carbon return, end plates and centre brake blade use
  // the same hinge. They stay in the two existing car body batches.
  p.mark(11);k.mark(11);r.mark(11)
  const section=(u:number,v:number,h=0):Point=>{
    const x=u*2-1,t=Math.abs(x)
    return [.934*x,.942+.046*t*t+.031*v+.026*Math.sin(v*Math.PI)+h,
      1.884+.308*v-.095*t*t+.053*t*t*v]
  }
  const underside=(u:number,v:number)=>section(u,v,-.03-.019*Math.sin(v*Math.PI))
  p.grid(26,6,section,white,true)
  k.grid(26,4,underside,carbon)
  for(const v of [0,1]) k.grid(24,1,(u,q)=>blend(underside(u,v),section(u,v),q),rubber,v===0)
  for(const u of [0,1]){
    k.grid(7,2,(v,q)=>blend(underside(u,v),section(u,v),q),carbon)
    const s=u?1:-1
    k.bar([s*.935,.941,1.861],[s*.935,.991,2.157],.018,.093,carbon)
    p.line(trace(6,t=>section(u,t)),.008,white,4)
  }
  r.box(0,.957,2.193,.352,.011,.009,0xd95138)
  p.mark(0);k.mark(0);r.mark(0)
}

export function veloce(paint:Panels,glass:Panels,trim:Panels,metal:Panels,head:Panels,rear:Panels){
  skin(paint,trim,metal)
  cell(paint,glass,trim,metal)
  powerUnit(paint,glass,trim,metal)
  prow(paint,trim,metal,head)
  gallery(paint,trim,metal,rear)
  foil(paint,trim,metal,rear)
}

/** Seven hollow scimitars with a turned rim and a bronze centre lock.
 * Opposite faces are mirror pairs on the shared four-wheel instance. */
export function scimitar(wheel:Panels,side:number){
  const polar=(r:number,a:number,d:number):Point=>[d*side,r*Math.cos(a),r*Math.sin(a)]
  const tau=Math.PI*2
  for(const [start,end,depth,lip,tint] of [
    [.214,.233,.149,.14,ceramic],[.233,.24,.14,.142,satin],
    [.214,.214,.149,.113,rubber],[.24,.246,.142,.135,gunmetal],
    [.038,.056,.154,.148,gunmetal],[.053,.07,.145,.132,ceramic]
  ])wheel.grid(start>.2?48:24,1,(u,v)=>polar(mix(start,end,v),u*tau,mix(depth,lip,v)),tint)
  for(let i=0;i<7;i++){
    const a=i/7*tau
    const blade=(t:number,v:number,depth=0):Point=>{
      const curve=.176*t+.141*t*t
      const span=.49-.34*t+.153*t**3
      return polar(.045+.178*t,a+curve+span*v,.149+.005*Math.sin(Math.PI*t)-.017*v+depth)
    }
    wheel.grid(6,3,blade,0x43525c)
    wheel.grid(6,1,(u,v)=>blade(u,v*.19,.0017),satin)
    for(const edge of [0,1])wheel.grid(6,1,(u,v)=>blade(u,edge,-.019*v),carbon)
    wheel.grid(6,1,(u,v)=>blade(.216+.784*u,.74+v*.103-.217*u,.004),gunmetal)
    wheel.bar(blade(.564,.08,-.014),polar(.219,a-.11,.137),.012,.017,0x99a4b1)
    const lug=polar(.048,a,.151)
    wheel.add(new CylinderGeometry(.005,.006,.009,6).rotateZ(Math.PI/2).translate(...lug),rubber)
  }
  for(const [r,d,steps,tint] of [[.037,.156,12,bronze],[.025,.164,16,rubber],[.019,.165,8,gunmetal]]){
    wheel.add(new CylinderGeometry(r,r,.018,steps).rotateZ(Math.PI/2).translate(d*side,0,0),tint)
  }
}
