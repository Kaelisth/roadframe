import { CylinderGeometry,SphereGeometry } from 'three'
import { Panels,type Point } from './panels'

/** Original short-wheelbase hillclimb single-seater. Longitudinal
 * coordinates are metres, with the nose pointing down the -Z axis.
 * Both the scaled cockpit and the full car use these same hard points. */
export const frontAxle=-1.39
export const rearAxle=1.371
// At full rack the outer front shoulder still clears the 1.12 m
// half-envelope. The rear uses wider tyres on a slightly wider track.
export const frontTrack=.834,rearTrack=.851
export const frontWidth=1.061,rearWidth=1.226
export const driverEye=[0,1.003,.207] as const
export const mirrorGlass=[.582,.795,-.414,.191,.061] as const
export const stopLight={width:.192,y:.557,z:2.165}

const black=0x080a0f,carbon=0x202835,shadow=0x0e1217,graphite=0x374352
const nickel=0x98a4ae,brass=0xce8d39,paint=0xffffff,white=0xe7edf3,coral=0xff4826
const hi=0xffdd31,rubber=0x191a20,dark=0x151a20,plain=0xe9eaeb
const signs=[-1,1] as const
const turns=2*Math.PI
const mix=(a:number,b:number,t:number)=>a+(b-a)*t
const scurve=(x:number)=>x<=0?0:x>=1?1:x*x*(3-2*x)
const bulge=(x:number,n:number)=>Math.sign(x)*Math.abs(x)**n

/** A chordwise airfoil with a rounded leading edge, a camber line,
 * hollow trailing edge and squared end fences. Stations may be swept. */
function foil(part:Panels,start:number,end:number,steps:number,
  rig:(x:number)=>[number,number,number,number,number],tint=paint,reverse=false) {
  // Chord from nose station / leading edge height / length / rise / belly.
  function point(u:number,v:number):Point{
    const x=mix(start,end,u)
    const [z,y,c,lift,m]=rig(x)
    const t=.5-.5*Math.cos(v*turns)
    const hump=.2969*Math.sqrt(t)-.126*t-.3516*t*t+.2843*t*t*t-.1036*t*t*t*t
    const h=hump*m*(v>.5?-5:5)
    return [x,y+lift*(.326*t+.674*t*t)+h-.118*c*t*(1.-t),z+c*t]
  }
  part.grid(steps,16,point,tint,!reverse)
  for(const u of [0,1])part.grid(8,1,(v,f)=>point(u,f?.5*v:1.-.5*v),tint,!!u)
}

/** Sweep a closed section through a sequence of stations. Hermite
 * interpolation eases the shoulder into each flat mounting flange. */
type Station=readonly [z:number,half:number,sill:number,ridge:number,x?:number]
function sweep(part:Panels,rows:readonly Station[],shape:number,n=22,tint=paint,edge=1) {
  function evalRow(t:number,k:0|1|2|3|4){
    const a=t*(rows.length-1),j=Math.min(rows.length-2,Math.floor(a)),u=a-j
    const p=(i:number)=>rows[Math.min(rows.length-1,Math.max(0,i))][k]??0
    return p(j)+.5*u*(p(j+1)-p(j-1)+u*(p(j-1)*2-p(j)*5+p(j+1)*4-p(j+2)
      +u*(-p(j-1)+p(j)*3-p(j+1)*3+p(j+2))))
  }
  const sample=(u:number,v:number):Point=>{
    const a=u*turns,b=bulge(Math.cos(a),shape),h=(bulge(Math.sin(a),shape)+1)*.5
    const x=evalRow(v,4)+evalRow(v,1)*b*(1.-(1.-edge)*scurve((.5-h)*2.))
    return [x,mix(evalRow(v,2),evalRow(v,3),h),evalRow(v,0)]
  }
  part.grid(n,(rows.length-1)*3,sample,tint)
  for(const e of [0,1])part.grid(n,1,(u,v)=>v?
    [evalRow(e,4),.5*(evalRow(e,2)+evalRow(e,3)),evalRow(e,0)]:sample(u,e),tint,e===0)
}

function dome(part:Panels,at:Point,r:Point,col:number,nu=12,nv=7){
  part.add(new SphereGeometry(1,nu,nv).scale(...r).translate(...at),col)
}
function rim(part:Panels,a:Point,b:Point,r:number,col:number,sides=7) {
  part.line([a,b],r,col,sides)
}

function frontEnd(lacquer:Panels,trim:Panels,alloy:Panels,led:Panels) {
  sweep(lacquer,[
    [-2.258,.067,.251,.318],[-2.159,.104,.205,.375],[-1.93,.121,.2,.434],
    [-1.51,.158,.226,.51],[-1.136,.188,.237,.615],[-.838,.252,.129,.679],
    [-.492,.286,.091,.714],[-.322,.306,.102,.726],
  ],.744,25)
  // Bottom, middle and separately slotted upper flap. The outer
  // shoulders wrap upwards in front of the exposed tyres.
  foil(trim,-.983,.983,28,x=>[-2.317+.134*x*x,.107+.014*x*x,.214,.053+.021*x*x,.07],carbon)
  foil(lacquer,-.972,.972,27,x=>[-2.17+.108*x*x,.172+.033*x*x,.139,.048+.043*x*x,.052])
  for(const sign of signs){
    const a=(x:number,y:number,z:number):Point=>[sign*x,y,z]
    foil(lacquer,sign*.184,sign*.978,14,x=>[-2.066+.086*x*x,.23+.06*x*x,.107,.031+x*x*.056,.043],paint,sign<0)
    foil(trim,sign*.29,sign*.979,14,x=>[-1.991+.055*x*x,.277+.072*x*x,.077,.037+.036*x*x,.03],graphite,sign<0)
    for(const x of [.102,.53,.846]){
      const z=-2.077+.097*x*x
      trim.bar(a(x,.127,z-.068),a(x,.329,z-.004),.017,.047,shadow)
    }
    // Vertical end plate and curled lower foot.
    const profile=[[-2.201,.089],[-2.18,.236],[-2.056,.324],[-1.919,.439],[-1.865,.421],[-1.865,.104],[-2.201,.089]]
    const make=(j:number,u:number)=>a(.971+u*.023+.016*profile[j][1],profile[j][1],profile[j][0])
    for(let i=1;i<profile.length;i++){
      trim.grid(1,1,(u,v)=>make(i-u,v),carbon)
      for(const side of [0,1])lacquer.grid(1,1,(u,v)=>v?make(i-u,side):a(.971+side*.023,.224,-2.017))
    }
    trim.line([a(.963,.097,-2.21),a(1.016,.094,-2.047),a(1.014,.131,-1.839)],.014,graphite)
    trim.line([a(.995,.186,-2.175),a(1.008,.239,-2.041),a(1.006,.367,-1.889)],.011,hi)
    for(const x of [.378,.634,.897]){
      trim.bar(a(x,.101,-2.22+.117*x*x),a(x+.026,.061,-1.915+.065*x*x),.061,.009,black)
    }
    // Tiny road-legal running lights sit inside the fixed wing element.
    const diode=(u:number,v:number)=>a(.531+.317*u,.198+v*.026+.04*u,-2.115+.046*u)
    alloy.grid(9,1,diode,nickel)
    led.grid(9,1,(u,v)=>{
      const q=diode(u*.927+.037,v*.668+.174)
      return [q[0],q[1]+.001,q[2]-.007]
    },0xe7faff)
    trim.line([a(.096,.296,-2.179),a(.135,.349,-1.77),a(.17,.411,-1.357)],.006,dark)
    // Swaged steering links converge on a machined knuckle.
    for(const y of [.224,.506])for(const corner of [-1,1]){
      const z=frontAxle+corner*.316
      const top=y>.25
      const h=top?corner===-1?.416:.541:.288
      const x=corner===-1?.118:.177
      trim.bar(a(x-.047,h,z),a(.728,y-.03,frontAxle),.031,.052,carbon)
      alloy.bar(a(x-.041,h,z),a(x+.035,h,z-.035*corner),.045,.058,nickel)
      dome(alloy,a(x+.027,h+.019,z-.028*corner),[.012,.009,.012],shadow,7,4)
    }
    rim(trim,a(.097,.576,-1.012),a(.749,.212,frontAxle),.022,graphite)
    rim(alloy,a(.181,.357,-1.26),a(.727,.323,-1.315),.012,nickel)
    trim.box(...a(.715,.349,frontAxle),.057,.356,.128,black,.022)
    dome(alloy,a(.74,.298,-1.315),[.045,.062,.071],brass)
  }
  trim.box(0,.293,-2.258,.098,.029,.005,black)
  led.box(0,.293,-2.263,.078,.017,.003,0xd9f1ff)
}

/** Open survival cell. The lip follows the occupant instead of sealing
 * the seat with a horizontal triangle fan. There is room for both arms. */
function monocoque(lacquer:Panels,trim:Panels,metal:Panels,glass:Panels,lights:Panels) {
  const loft=(z:number)=>Math.sin(Math.PI*scurve((z+.41)/.99))
  const belt=(z:number)=>.706+.048*loft(z)+.128*scurve((z-.143)/.389)
  const rimWidth=(z:number)=>.234+.042*loft(z)
  trim.box(0,.201,.014,.625,.162,1.52,black)
  for(const k of signs) {
    const p=(x:number,y:number,z:number):Point=>[x*k,y,z]
    lacquer.grid(12,24,(u,v)=>{
      const z=-.49+v*1.19,t=Math.pow(u,.818)
      const a=.319+.037*loft(z)
      const x=mix(a-.066+a*.186*Math.sin(3.192*t),rimWidth(z),t**9)
      return p(x,mix(.153,belt(z),t),z)
    },paint,k>0)
    const lip=(z:number,t:number)=>p(rimWidth(z)+.051*t,belt(z)-.012*t,z)
    trim.grid(4,26,(u,v)=>{
      const z=-.369+.962*v
      return p(rimWidth(z)-.037*u,belt(z)-.328*u,z)
    },dark)
    trim.line(Array.from({length:14},(_,i)=>lip(i/13*.96-.37,0)),.019,black)
    lacquer.line(Array.from({length:14},(_,i)=>lip(i/13*.97-.38,.22)),.012)
    rim(metal,p(.263,.695,-.373),p(.335,.416,-.111),.014,graphite)
    // Carbon aero mirrors on diverging stays.
    trim.bar(p(.3,.63,-.249),p(.578,.761,-.454),.026,.043,graphite)
    trim.bar(p(.397,.647,-.16),p(.543,.751,-.481),.017,.031,carbon)
    const [mx,my,mz,mw,mh]=mirrorGlass
    trim.box(...p(mx,my-.004,mz-.051),.222,.104,.097,black,.027)
    lacquer.box(...p(mx,my+.012,mz-.075),.238,.096,.074,paint,.034)
    glass.box(...p(mx,my,mz),mw,mh,.012,0xe1f2ff,.006)
    lights.box(...p(mx+.025,my+.017,mz-.114),.14,.012,.008,0xa5d7ff)
    // Inverted teardrop intake. A dark, recessed radiator has individual
    // horizontal fins and a slender painted outer return.
    const shoulder=(u:number,t:number):Point=>{
      const angle=turns*u
      const s=bulge(Math.cos(angle),.631),h=bulge(Math.sin(angle),.685)
      const x=.545+.224*t*s+.036*t*h
      return p(x,.463+.159*t*h,-.573-.093*h*t+.124*s*t+.051*s*s*t)
    }
    const intake=(u:number,t:number,f:number)=>{const a=shoulder(u,t);a[2]+=f;return a}
    lacquer.mark(1)
    lacquer.grid(36,1,(u,v)=>shoulder(u,1.-v*.126))
    trim.grid(36,1,(u,v)=>intake(u,.879-.14*v,v*.088),carbon)
    trim.grid(36,1,(u,v)=>intake(u,.747*v,.087),black)
    for(let i=-3;i<4;i++){
      const w=.15-Math.abs(i)*.015
      metal.bar(p(.542-w,.468+i*.026,-.575-i*.015),p(.542+w,.468+i*.026,-.42-i*.015),.007,.012,graphite)
    }
    // Deep undercut from the sidepod into the converging rear floor.
    lacquer.grid(36,21,(u,v)=>{
      const a=shoulder(u,1)
      const t=turns*u,d=bulge(Math.cos(t),.637),q=bulge(Math.sin(t),.74)
      const amount=scurve((v-.211)/.772)
      const y=mix(a[1],.305+.095*q,amount)+.056*Math.sin(Math.PI*v)
      const x=mix(a[0]*k,.293+.117*d+.017*q,amount)
        +Math.sin(Math.PI*v)*(q>0?.062:.076+.17*q)
      return p(x,y,mix(a[2],1.273-.206*q,v))
    },paint,k<0)
    lacquer.mark(0)
    // Separate louvres over the radiator channel.
    for(let i=0;i<8;i++){
      const z=-.334+.071*i
      const y=.634+.054*scurve((i+1)/5)
      const f=.652-.016*Math.max(0,i-3)
      trim.bar(p(.415,y,z+.047),p(f,y-.017,z),.015,.039,shadow)
    }
    trim.grid(2,26,(u,v)=>{
      const z=-.775+v*1.954
      const width=.956-.422*scurve((z-.826)/.238)
      return p(width*u,.102+.047*scurve((z-.636)/.511)+u**12*.019,z)
    },carbon)
    for(let j=0;j<4;j++) {
      const x=.793+.049*j
      trim.grid(11,2,(u,v)=>p(x-.156*(1-u)**2+.046*v,
        .116+v*(.134-.061*j/3)*Math.sin(u*2.97),-.811+.725*u+j*.074),j%2?carbon:graphite)
    }
    const sill=(v:number)=>.957-.422*scurve((v-.826)/.238)
    for(const j of [0,1])trim.grid(1,26,(u,v)=>{
      const z=-.764+v*1.88
      return p(sill(z)-j*.039,.084+.063*u+.038*scurve((z-.766)/.367),z)
    },j?shadow:carbon)
    trim.line([p(.958,.112,-.577),p(.959,.112,.061),p(.959,.112,.701),p(.89,.112,.871)],.007,hi)
  }
  // Headrest and protective halo with a rolled triangular mounting foot.
  trim.box(0,.683,.459,.399,.476,.088,black,.042)
  const arch:Point[]=[[.155,1.131,-.184],[.251,1.082,.043],[.283,.981,.269],
    [.273,.891,.423],[.246,.786,.46]]
  const left=arch.map(([x,y,z]):Point=>[-x,y,z]).reverse()
  trim.line([...left,[0,1.135,-.242],...arch],.0267,carbon,12)
  for(const s of signs){
    const at=(x:number,y:number,z:number):Point=>[x*s,y,z]
    rim(trim,at(.288,.827,.389),at(.246,.616,.273),.059,rubber)
    metal.box(...at(.256,.839,.442),.1,.034,.104,nickel,.011)
    lacquer.line([at(.263,.988,.247),at(.276,.919,.351),at(.27,.875,.415)],.015)
  }
  // The camera replaces the driver's eyes. Exclude the narrow central
  // strut from that binocular view, keep the perimeter and its base.
  trim.mark(7)
  trim.line([[0,.689,-.396],[0,.815,-.317],[0,1.021,-.248],[0,1.135,-.242]],.023,carbon,8)
  trim.mark(0)
  trim.box(0,.744,-.372,.117,.048,.134,graphite,.02)
  // Instrument binnacle and fireproof bulkhead behind the detachable
  // yoke. A curved shroud covers the blunt aft end of the nose casting.
  trim.box(0,.478,-.299,.536,.373,.055,black,.028)
  trim.grid(30,6,(u,v)=>{
    const x=(2*u-1)*.258
    return [x,.733-.114*(x/.258)**2+.021*Math.sin(v*3.46),-.342+v*.116]
  },carbon)
  trim.grid(30,1,(u,v)=>{
    const x=(2*u-1)*.258
    return [x,.726-.114*(x/.258)**2-v*.199,-.226]
  },dark)
  for(let j=-3;j<=3;j++) {
    trim.box(.037*j,.631,-.224,.019,.012,.005,graphite,.002)
    metal.box(.037*j,.635,-.22,.014,.007,.006,j===-3?coral:dark,.001)
  }
  trim.add(new CylinderGeometry(.038,.056,.238,16).rotateX(Math.PI/2).translate(0,.563,-.195),carbon)
  // The aero screen is independent of the tub and the steering display.
  glass.grid(28,5,(u,v)=>{
    const a=(u-.5)*2.58
    return [Math.sin(a)*.247,.712+v*.09*(1-.262*Math.abs(a)),-.158-.259*Math.cos(a)+v*.018]
  },0xbbdbe4)
}

function engine(lacquer:Panels,trim:Panels,metal:Panels,diodes:Panels){
  // Gear casing and a separate tapered airbox behind the helmet.
  sweep(lacquer,[
    [.417,.253,.238,.812],[.533,.324,.164,.912],[.763,.354,.127,.835],
    [1.006,.295,.15,.718],[1.366,.195,.174,.687],[1.693,.118,.381,.641],
  ],.737,24)
  lacquer.mark(2)
  sweep(lacquer,[
    [.471,.119,.901,1.293],[.643,.148,.748,1.274],[.853,.142,.535,1.156],
    [1.121,.088,.501,.917],[1.379,.054,.544,.772],[1.564,.019,.589,.685],
  ],.711,19)
  trim.grid(28,1,(u,v)=>[.093*v*bulge(Math.cos(u*turns),.76),
    1.126+.122*bulge(Math.sin(u*turns),.778)*v,.465],shadow)
  // Twin rollover fins and a low-slung telemetry camera.
  for(const k of signs){
    const a=(x:number,y:number,z:number):Point=>[x*k,y,z]
    lacquer.grid(12,2,(u,v)=>a(.009+.006*v,
      mix(1.183-.568*u,1.266-.162*u,v),.684+.926*u))
    trim.line([a(.01,1.266,.684),a(.01,1.201,1.094),a(.01,1.104,1.606)],.007,carbon)
    trim.box(...a(.138,1.305,.554),.147,.055,.088,dark,.018)
    trim.box(...a(.175,1.305,.551),.054,.064,.086,hi,.014)
    metal.add(new CylinderGeometry(.016,.016,.019,8).rotateX(1.571).translate(...a(.128,1.306,.505)),nickel)
    // Triangulated rear suspension and driveshafts.
    for(const h of [.22,.533])for(const dz of [-.291,.313])
      trim.bar(a(.126,h+.044,rearAxle+dz),a(.744,h-.035,rearAxle),.032,.056,carbon)
    rim(metal,a(.153,.37,rearAxle),a(.728,.37,rearAxle),.023,graphite)
    rim(trim,a(.09,.607,1.107),a(.749,.193,rearAxle),.027,dark)
    metal.box(...a(.704,.346,rearAxle),.07,.258,.097,graphite,.013)
    // Ceramic wrapped exhaust pair with rolled titanium heat shields.
    for(const [r,l,z,color] of [[.069,.342,1.735,0x705649],[.079,.041,1.901,nickel],[.061,.024,1.918,black]]){
      metal.add(new CylinderGeometry(r,r,l,22).rotateX(Math.PI/2).translate(...a(.099,.652,z)),color)
    }
  }
  trim.box(0,1.289,.55,.162,.066,.094,black,.018)
  trim.box(0,.372,1.627,.374,.232,.472,graphite,.059)
  // The diffuser physically rises below the gearbox. Seven channels
  // discharge between the rear tyres, with small outside turning vanes.
  const floor=(u:number,v:number,offset=0):Point=>[(u-.5)*(1.147+.183*v),
    .087+.286*v*v+.036*(2*u-1)**4+offset,1.054+v*1.057]
  trim.grid(16,17,(u,v)=>floor(u,v),carbon)
  for(let i=0;i<8;i++){
    const u=i/7
    trim.grid(14,1,(h,t)=>floor(u,h,-.016-.223*t*h*h),i===0||i===7?carbon:shadow)
    trim.line([floor(u,.007),floor(u,.49,-.053),floor(u,.87,-.169),floor(u,1,-.228)],.0065,graphite)
  }
  trim.box(0,.513,1.882,.252,.226,.441,carbon,.03)
  trim.box(0,.524,2.111,.216,.183,.101,black,.019)
  // Recessed vertical wet-weather LED cluster.
  for(let j=0;j<5;j++)diodes.box(0,.462+.033*j,2.165,.187,.019,.013,j%2?0xd59e71:0xffd09b)
}

function wing(lacquer:Panels,trim:Panels,metal:Panels,rear:Panels) {
  foil(trim,-.557,.557,12,x=>[1.711+.222*x*x,.802+.164*x*x,.339,.158,.132],carbon)
  lacquer.mark(3)
  foil(lacquer,-.559,.559,18,x=>[1.994+.088*x*x,.956+.082*x*x,.181,.174,.068])
  lacquer.mark(4)
  foil(trim,-.591,.591,12,x=>[1.801,.491+.18*x*x,.274,.089,.073],graphite)
  rim(trim,[-.558,1.133,2.161],[.558,1.133,2.161],.012,plain)
  for(const k of signs){
    const p=(x:number,y:number,z:number):Point=>[x*k,y,z]
    trim.bar(p(.096,.449,1.507),p(.192,.841,1.904),.094,.029,carbon)
    trim.bar(p(.12,.451,1.912),p(.179,.841,1.934),.087,.025,dark)
    metal.bar(p(.106,.483,1.969),p(.161,.835,1.924),.017,.021,nickel)
    // Arched endplates with a cut-away over the rear suspension.
    const cheek=(u:number,v:number):Point=>{
      const nose=1.984-.296*scurve((v-.36)/.413)
      const z=mix(nose,2.192-.021*(1.-v)**2,u)
      return p(.554+v*.012+.026*(1.-v)**4,.331+.843*v+.041*u*(1-v),z)
    }
    lacquer.grid(6,14,cheek,paint,k>0)
    const spine=Array.from({length:12},(_,i)=>cheek(0,i/11))
    trim.line([...spine,cheek(.18,1),cheek(.955,1),cheek(1,.937),cheek(1,.067)],.012,carbon)
    trim.bar(p(.571,.493,2.177),p(.571,1.146,2.199),.046,.055,black)
    for(let j=0;j<8;j++){
      const y=.637+.063*j
      rear.box(...p(.571,y,2.222),.023,.048,.012,0xf2ddc1)
    }
    // Small cut-out louvres pressed over the loaded face.
    for(let j=0;j<4;j++)
      trim.bar(p(.567,1.009+.038*j,1.78),p(.572,1.039+.038*j,1.909),.014,.014,shadow)
  }
  trim.box(0,.942,1.993,.048,.175,.113,graphite,.018)
  rim(metal,[0,1.017,2.006],[0,1.082,2.098],.012,nickel)
}

function driver(trim:Panels,metal:Panels,glass:Panels) {
  for(const p of [trim,metal,glass])p.mark(7)
  dome(trim,[0,.662,.232],[.207,.256,.173],0x233149)
  for(const k of signs){
    const p=(x:number,y:number,z:number):Point=>[x*k,y,z]
    trim.line([p(.146,.797,.252),p(.197,.721,.092),p(.19,.65,-.042),p(.116,.686,-.149)],.057,white,7)
    trim.line([p(.138,.793,.249),p(.153,.744,.097),p(.17,.674,.019)],.025,coral)
    trim.line([p(.119,.806,.302),p(.096,.847,.231),p(.095,.762,.137),p(.048,.573,.068)],.026,hi)
    dome(trim,p(.121,.701,-.156),[.045,.047,.045],rubber)
  }
  // Multi-coloured helmet bands are rings on the same compound shell.
  const shell=(u:number,v:number,extra=0):Point=>{
    const a=u*turns,b=(v-.388)*Math.PI*.80
    const r=Math.cos(b)*(1.008+extra)
    return [Math.sin(a)*r*.135,.979+.162*Math.sin(b),.181-r*.161*Math.cos(a)]
  }
  const bands=[0,.047,.184,.225,.369,.541,.604,.679,.744,1]
  const col=[dark,coral,hi,white,0x103245,white,0x194866,hi,plain]
  for(let i=0;i<bands.length-1;i++){
    trim.grid(26,i===8?6:i===4?3:2,(u,v)=>shell(u,mix(bands[i],bands[i+1],v)),col[i])
  }
  const visor=(u:number,v:number,x=.017)=>shell((u-.5)*.481,.337+.194*v+.057*Math.sin(u*Math.PI)*(v-.45),x)
  metal.grid(25,4,(u,v)=>visor(u,v,.017),0xa46d38)
  glass.grid(26,4,(u,v)=>visor(u,v,.047),0xc9cdec)
  trim.line(Array.from({length:16},(_,i)=>visor(i/15,1,.052)),.009,black)
  trim.line(Array.from({length:16},(_,i)=>visor(i/15,0,.052)),.005,carbon)
  for(const k of signs){
    metal.add(new CylinderGeometry(.019,.019,.01,9).rotateZ(Math.PI/2).translate(k*.135,.998,.168),nickel)
  }
  trim.box(0,.681,-.166,.27,.123,.045,rubber,.021)
}

export function singleSeater(lacquer:Panels,glass:Panels,trim:Panels,metal:Panels,head:Panels,rear:Panels,occupied=true) {
  frontEnd(lacquer,trim,metal,head)
  monocoque(lacquer,trim,metal,glass,head)
  engine(lacquer,trim,metal,rear)
  wing(lacquer,trim,metal,rear)
  if(occupied)driver(trim,metal,glass)
}

export function turbine(wheel:Panels,k:number){
  const p=(r:number,theta:number,x=.147):Point=>[k*x,r*Math.cos(theta),r*Math.sin(theta)]
  for(let j=0;j<11;j++){
    const t=j*turns/11
    wheel.bar(p(.086,t,.126),p(.232,t+.199),.029,.019,0x434a51)
    wheel.bar(p(.076,t,.145),p(.219,t+.201,.157),.012,.012,0x898787)
    wheel.bar(p(.13,t+.11),p(.23,t+.009),.01,.011,graphite)
  }
  for(const [r,h,x,color] of [[.084,.025,.143,graphite],[.059,.032,.16,nickel],[.045,.017,.182,k===1?0x1768aa:0xb32e19],[.019,.009,.194,black]]){
    wheel.add(new CylinderGeometry(r,r,h,r>.062?12:6).rotateZ(Math.PI/2).translate(k*x,0,0),color)
  }
  wheel.grid(48,1,(u,v)=>p(.234+v*.007,u*turns,.147),0xc7c8b5)
}
