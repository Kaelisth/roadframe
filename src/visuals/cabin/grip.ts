import { CylinderGeometry,SphereGeometry } from 'three'
import type { VehicleModel } from '../../vehicle/garage'
import type { Point } from '../../vehicle/panels'
import { walnut } from './analogue'
import { Trim,tau,ring,black,shadow,coal,slate,steel } from './trim'

const curve=(v:number)=>Math.exp(-((Math.abs(Math.cos(v))-.948)**2)/.0021)
function grip(a:number,b:number,extra=0):Point {
  const crown=curve(a)
  const width=.0195+.0054*crown+extra
  const r=.182+Math.cos(b)*width
  const y=Math.max(-.139,Math.sin(a)*.181)
  const notch=.0032*Math.pow(.5+.5*Math.sin(a*39),2)*Math.max(0,-Math.sin(b))
  return [Math.cos(a)*r,y+Math.cos(b)*width*Math.sin(a),Math.sin(b)*(width+.003)-.008*crown+notch]
}

/** D-shaped stitched rim. Forefinger channels and the larger thumb pads
 * are part of its section, so the highlight travels with the wheel. */
export function steeringWheel(model:VehicleModel,thread:number) {
  if(model==='s72')return walnut()
  const t=new Trim(),p=t.hide,m=t.metal,s=t.silk
  const race=model==='apex'||model==='r4'||model==='vx'
  p.grid(144,18,(u,v)=>grip(tau*u,tau*v),model==='vx'?0x331d1c:model==='spyder'?0x493831:0x181a20)
  for(const a of [0,Math.PI,.5*Math.PI,1.5*Math.PI]){
    const centre=a===.5*Math.PI
    t.inlay.grid(9,22,(u,v)=>grip(a+(u-.5)*(centre?.084:.84),v*tau,.00071),
      centre?thread:0x202228)
  }
  // Overlocked seam stitches, cut into individual thread-length segments.
  for(let i=0;i<154;i++){
    const a=i*tau/154,b=a+tau/154*.76
    if(Math.sin(a)<-.59)continue
    p.bar(grip(a,2,.0009),grip(b,2.23,.0009),.00138,.00146,i%2?thread:slate)
  }
  for(const side of [-1,1]){
    m.bar([side*.036,-.016,0],[side*.179,.005,0],.053,.029,slate)
    t.inlay.bar([side*.039,-.008,.009],[side*.165,.009,.009],.043,.025,black)
    m.bar([side*.04,-.036,.021],[side*.155,-.004,.021],.003,.003,steel)
    t.inlay.bar([side*.055,-.044,0],[side*.044,-.134,0],.019,.022,black)
    const x=.094*side
    const control=new CylinderGeometry(.018,.018,.016,24).rotateX(Math.PI/2)
    m.add(control.translate(x,.001,.024),0x0b1116)
    ring(m,x,.001,.031,.016,.0023,0x86919b,26)
    s.box(x,.001,.033,.014,.0026,.002,0xd3e3e3)
    if(side>0)s.box(x,.001,.033,.0026,.014,.002,0xd3e3e3)
    p.box(side*.13,.006,.025,.024,.02,.018,race?0x861910:coal,.007)
    for(let i=-2;i<=2;i++)m.box(side*.13+i*.0036,.006,.034,.0013,.011,.0015,steel)
    m.box(side*.125,-.011,.023,.031,.002,.002,slate)
  }
  t.inlay.box(0,-.005,.011,.153,.105,.045,0x0a0e12,.022)
  p.box(0,-.004,.035,.135,.094,.038,coal,.018)
  for(let i=-1;i<=1;i++)s.bar([i*.013-.006,.002,.055],[i*.013+.006,.021,.055],.008,.002,thread)
  p.box(0,-.023,.054,.043,.002,.001,black)
  return t.join()
}

const fingers=[.031,.011,-.01,-.029]
/** The thumb rests on the inboard spoke. Individually bent fingers curl
 * behind the rim, hidden knuckles fit inside a continuous dorsal shell. */
export function glove(hand:1|-1,model:VehicleModel,thread:number) {
  const t=new Trim(),p=t.hide,m=t.metal
  const leather=model==='f6'?0x152131:model==='s72'?0x60311d:model==='spyder'?0x81513b:0x242932
  const panels=model==='f6'?0xc5cdce:model==='s72'?0xb1713b:model==='apex'?0xc5c7c7:model==='spyder'?0x4c372d:0x343a43
  function pad(x:number,y:number,z:number,w:number,h:number,d:number,color:number,roll=0){
    p.add(new SphereGeometry(1,14,10).scale(w,h,d)
      .rotateZ(hand*roll).translate(x*hand,y,z),color)
  }
  pad(.201,0,.015,.04,.061,.033,leather,.367)
  pad(.215,-.022,.02,.037,.05,.031,leather,.45)
  pad(.226,-.035,.024,.033,.046,.029,panels,.41)
  for(const [i,y] of fingers.entries()){
    const x0=.178*(1-.83*y*y)
    const x=x0+.012-(i===3?.002:0)
    const q=(x:number,y:number,z:number):Point=>[x*hand,y,z]
    const tip=.013-(i===3?.002:0)
    p.line([q(x+.009,y,.022),q(x+.026,y,-.004),q(x+.013,y,-.031),
      q(x-.013,y,-.033),q(x-.024,y,-.017)],tip,leather,10)
    pad(x+.021,y,.016,.019,tip+.001,.022,i===3?black:leather)
    pad(x+.024,y,.03,.012,tip*.83,.008,slate)
  }
  pad(.171,.012,.029,.026,.029,.02,leather,-.16)
  pad(.16,.031,.026,.017,.035,.014,panels,.39)
  pad(.149,.049,.012,.012,.02,.018,leather,.25)
  p.line([[.205*hand,.034,.041],[.187*hand,.023,.047],[.176*hand,.002,.047]],.0015,black)
  for(let i=0;i<3;i++) p.line([[.209*hand,-.014-.006*i,.053],[.23*hand,-.009-.006*i,.048],
    [.244*hand,-.021-.006*i,.046]],.0026,i===1?thread:coal)
  // Rolled cuff and a textured gauntlet. Keep the arm geometry independent
  // of the wheel yaw so the wrists can rotate inward with the rim.
  for(const [x,y,z,r,h,c] of [[.236,-.07,.03,.052,.074,black],[.231,-.059,.027,.054,.018,thread],
    [.23,-.052,.026,.055,.005,coal],[.24,-.08,.03,.055,.026,coal]]){
    p.add(new CylinderGeometry(r*.93,r,h,20).scale(1,1,.78).rotateZ(.48*hand).translate(x*hand,y,z),c)
  }
  m.box(.234*hand,-.069,.07,.024,.014,.005,slate,.002)
  return t.join()
}

export function sleeve(side:1|-1){
  const t=new Trim()
  t.hide.grid(24,9,(u,v)=>{
    const a=u*tau,r=.052+.014*v+.003*Math.sin(v*27-3*Math.sin(a))
    return [side*(v*.167+Math.cos(a)*r),-.31*v,.156*v+.84*Math.sin(a)*r]
  },0x151820)
  for(const w of [0,.07]) t.hide.line([[side*(.047-w),0,.028],[side*(.075-w),-.085,.079],
    [side*(.146-w),-.225,.146]],.0028,coal)
  return t.join()
}
