import { CylinderGeometry, SphereGeometry, TorusGeometry } from 'three'
import type { Panels, Point } from './panels'
import type { VehicleModel } from './garage'

const black=0x090d12,grip=0x15191e,gunmetal=0x455162,brushed=0xafbbc3
const earth=0x935537
const sphere=(x:number,y:number,z:number,a:number,b:number,c:number)=>
  new SphereGeometry(1,18,10).scale(a,b,c).translate(x,y,z)

/** The dashboard, driver and seat shells are part of the opaque trim draw.
 * Side is the local seat offset, based on the destination's drive side. */
export function interior(trim:Panels,metal:Panels,model:VehicleModel,driver:1|-1) {
  const open=model==='spyder',track=model==='apex'||model==='r4',leather=model==='vx'?0x532015:open?earth:model==='s72'?0x92452b:0x25303a
  const stitch=model==='vx'?0xebae63:model==='r4'?0xee4619:(open||model==='s72')?0xe0b381:track?0xd2e83e:0xac4b24
  trim.box(0,.415,.04,1.54,.22,1.76,black)
  trim.box(0,.64,.717,1.48,.36,.16,grip)
  trim.box(0,.79,.892,1.5,.132,.37,grip,.047)
  trim.box(0,.645,.023,.219,.264,1.37,grip,.041)
  metal.box(0,.781,.05,.149,.019,.26,gunmetal,.009)
  metal.add(new CylinderGeometry(.019,.025,.14,10).translate(0,.866,.058),brushed)
  trim.add(sphere(0,.927,.058,.034,.033,.038),black)
  for(const s of [-1,1]) {
    const x=.379*s
    trim.box(s*.753,.654,-.013,.118,.356,1.42,grip,.039)
    trim.box(s*.737,.779,-.013,.053,.063,1.29,leather,.018)
    trim.box(x,.553,.078,.509,.117,.54,leather,.053)
    // Rolled bolsters, ribbed insert, two shoulder slots and twin piping.
    trim.grid(16,12,(u,v)=>{
      const w=u*2-1
      const width=.263-.089*v*v+.027*Math.sin(v*4.67)
      return [x+w*width,.543+.46*v,.328+v*.065-.109*w*w-.006*Math.cos(v*37)]
    },leather)
    trim.box(x,.816,.466,.375,.452,.109,grip,.049)
    trim.box(x,1.063,.468,.314,.212,.119,leather,.057)
    for (const side of [-1,1]) {
      const x0=x+side*.136
      trim.add(sphere(x+side*.205,.776,.356,.061,.229,.082),leather)
      trim.box(x+side*.079,.951,.373,.091,.037,.026,black,.009)
      trim.line([[x+side*.184,.583,.247],[x+side*.208,.811,.283],[x0,1.03,.359],[x0,1.116,.421]],.004,stitch)
      trim.line([[x+side*.153,.822,.506],[x+side*.128,1.058,.533],[x+side*.093,1.133,.504]],.004,stitch)
      if (track) trim.bar([x+side*.163,.62,.28],[x+.085*side,.959,.352],.049,.025,stitch)
      metal.box(x+side*.102,.977,.46,.023,.129,.023,brushed)
    }
    if (open) {
      const p:Point[]=[]
      for (let i=0;i<=14;i++) {
        const a=i*Math.PI/14
        p.push([x+.198*Math.cos(a),1.014+.224*Math.sin(a),.637])
      }
      metal.line([[x+.198,.806,.663],...p,[x-.198,.806,.663]],.031,brushed,9)
      trim.box(x,.855,.641,.523,.081,.17,grip,.027)
    }
  }
  const seat=.379*driver
  trim.box(0,.742,-.529,1.513,.197,.363,black,.064)
  trim.box(0,.788,-.502,1.506,.112,.337,leather,.044)
  trim.box(seat,.814,-.433,.473,.132,.25,black,.053)
  metal.box(0,.784,-.325,1.333,.012,.041,brushed)
  trim.add(new TorusGeometry(.16,.016,7,37).rotateX(-.41).translate(seat,.797,-.226),black)
  trim.add(new CylinderGeometry(.049,.052,.123,18).rotateX(1.11).translate(seat,.782,-.281),grip)
  for (const s of [-1,1]) metal.bar([seat,.791,-.257],[seat+s*.149,.817,-.239],.021,.026,gunmetal)
  trim.line([[0,.976,-.551],[0,model==='vx'?1.055:1.123,-.525]],.009,grip)
  trim.box(0,.989,-.542,.213,.061,.045,grip,.015)
  metal.box(0,.989,-.519,.181,.048,.006,brushed)
  // Seated driver, full-face helmet and gloved hands on the wheel.
  trim.add(sphere(seat,.768,.234,.197,.231,.129),0x192027)
  trim.add(sphere(seat,.91,.22,.211,.091,.11),grip)
  for(const s of [-1,1]) {
    const hand:Point=[seat+s*.14,.856,-.25]
    const elbow:Point=[seat+s*.193,.786,-.015]
    trim.line([[seat+s*.158,.899,.193],elbow,hand],.057,grip,7)
    trim.add(sphere(...hand,.045,.057,.039),black)
    trim.line([[seat+s*.15,.936,.19],[seat+s*.191,.917,.097],[seat+s*.22,.824,.017]],.011,stitch)
  }
  if(model==='r4'){
    crew(trim,metal,seat,true)
    crew(trim,metal,-seat,false)
    return
  }
  const y=open?1.071:1.043
  trim.add(sphere(seat,y,.229,.127,.144,.142),0x272e35)
  trim.add(sphere(seat,y+.018,.156,.129,.084,.104),black)
  trim.line([ [seat-.119,y+.036,.216],[seat-.118,y+.044,.288],[seat-.061,y+.059,.353],
    [seat,y+.062,.362],[seat+.066,y+.056,.349],[seat+.119,y+.041,.262],[seat+.118,y+.035,.217] ],.007,stitch)
  for(const s of [-1,1]) metal.add(new CylinderGeometry(.02,.02,.011,10).rotateZ(Math.PI*.5)
    .translate(seat+.123*s,y+.017,.211),gunmetal)
  if (track) {
    for(const s of [-1,1]) {
      trim.line([[s*.62,.643,1.26],[s*.54,1.139,.721],[s*.487,1.192,.55],[s*.49,1.158,-.19]],.027,stitch)
      trim.line([[s*.528,1.139,.722],[-s*.544,.742,1.18]],.024,stitch)
    }
  }
}

/** Helmets, intercom and the co-driver's ring binder behind the R4 glass. */
function crew(p:Panels,m:Panels,x:number,driver:boolean) {
  const white=0xf6f4e5,orange=0xf74722,night=0x102551,mint=0x4edacc
  const base=driver?1.172:1.146,depth=driver?.193:.147
  p.add(sphere(x,.862,.213,.20,.183,.129),night)
  p.add(sphere(x,1.013,.224,.183,.116,.117),night)
  p.add(sphere(x,base,depth,.143,.153,.157),white)
  p.add(sphere(x,base+.004,depth-.082,.146,.089,.108),0x031022)
  p.add(sphere(x,base-.079,depth-.034,.134,.061,.148),white)
  // Bands conform to the helmet, including under its overhanging peak.
  for(const [j,colour] of [orange,night,mint].entries()){
    p.grid(26,2,(u,v)=>{
      const a=Math.PI*(u*1.153-.07),b=.39*(j-1)+.17*(2*v-1)
      const r=Math.cos(b)
      return [x+.145*Math.sin(b),base+.155*r*Math.sin(a),depth+.16*r*Math.cos(a)]
    },colour)
  }
  for(const s of [-1,1]){
    const a=x+s*.136
    m.add(new CylinderGeometry(.035,.035,.019,12).rotateZ(Math.PI*.5).translate(a,base,depth),gunmetal)
    p.add(new CylinderGeometry(.023,.023,.022,10).rotateZ(Math.PI*.5).translate(a,base,depth),orange)
    p.line([[x+.131*s,1.009,.283],[x+.129*s,.963,.118],[x+.105*s,.903,.093],
      [x+.043*s,.762,.089],[x+.146*s,.719,.171]],.023,orange)
    if(!driver){
      const hand:Point=[x+s*.129,.882,-.021]
      p.line([[x+s*.158,.953,.197],[x+s*.19,.771,.085],hand],.051,night,7)
      p.add(sphere(...hand,.04,.057,.037),white)
    }
  }
  p.line([[x+.137,base,.2],[x+.158,base-.143,.293],[x+.197,.908,.299],
    [x+.196,.841,.155]],.005,black)
  if(driver)return
  // A pad tipped toward the seat. Grooves and pace-note lines are meshes.
  const point=(u:number,v:number,d=0):Point=>[x+u,.886+.849*v+d,-.053-.528*v+d]
  p.bar(point(-.129,0),point(.129,0),.154,.095,night)
  p.grid(2,2,(u,v)=>point((u-.5)*.241,(v-.5)*.307,.086),white)
  for(let i=0;i<9;i++){
    const v=.123-i*.03
    p.bar(point(-.094,v,.087),point(i%3?.074:.045,v,.087),.004,.004,i%4?night:orange)
    m.add(new TorusGeometry(.007,.002,3,7).rotateY(1.57).translate(...point(i*.025-.1,.14,.089)),brushed)
  }
}
