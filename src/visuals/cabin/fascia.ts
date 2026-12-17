import { CylinderGeometry } from 'three'
import type { VehicleModel } from '../../vehicle/garage'
import type { Point } from '../../vehicle/panels'
import {rallyConsole} from './tripmaster'
import { chromeRings } from './analogue'
import { Trim,tau,ring,black,shadow,coal,slate,steel } from './trim'

function turbine(t:Trim,x:number,y:number,z:number,copper:boolean) {
  const accent=copper?0xca8a52:0x737a85
  const face=(r:number,d:number,h:number,color:number)=>{
    t.metal.add(new CylinderGeometry(r,r,h,36).rotateX(Math.PI*.5).translate(x,y,z+d),color)
  }
  face(.073,-.014,.036,0x393b40)
  face(.067,0,.011,shadow)
  ring(t.metal,x,y,z+.002,.073,.0039,black)
  ring(t.metal,x,y,z+.012,.064,.0039,steel)
  ring(t.metal,x,y,z+.016,.059,.0019,accent)
  for(let i=0;i<16;i++){
    t.inlay.grid(1,3,(u,v)=>{
      const a=i*tau/16+v*.34+u*.22
      const r=.015+v*.043
      return [x+r*Math.cos(a),y+r*Math.sin(a),z+.011+.014*u]
    },i<8?0x282e34:0x495159)
  }
  face(.019,.02,.021,0x21252b)
  ring(t.metal,x,y,z+.031,.016,.0019,0x858489,24)
  t.metal.box(x,y,z+.032,.026,.009,.006,slate)
  t.silk.box(x,y,z+.035,.012,.0017,.001,0xa9b3bf)
}

function cowl(t:Trim,piping:number) {
  // Folded hood over the cluster, swept backwards at the shoulder.
  const curve=(a:number,v:number,r=0):Point=>{
    const i=(a-.5)*2.98, scale=.982+v*.08
    const y=Math.cos(i)
    return [Math.sin(i)*(.252+r)*scale,-.429+Math.pow(y,.55)*(.219+r)*scale,
      -.933+.231*v-.032*y]
  }
  t.hide.grid(52,5,(a,v)=>curve(a,v),coal)
  t.hide.grid(52,3,(a,v)=>curve(a,v,-.019),black)
  t.hide.grid(52,3,(a,u)=>curve(a,1,-.019*u),slate)
  const lip=Array.from({length:44},(_,i)=>curve(i/43,1,-.008))
  t.inlay.line(lip,.0029,black)
  t.metal.line(lip,.00135,piping)
  const seam=(a:number)=>curve(a,.951,.001)
  for(let j=0;j<63;j++)t.hide.bar(seam(j/63),seam((j+.62)/63),.00162,.0017,piping)
  t.hide.box(0,-.409,-.848,.466,.307,.048,black,.022)
  t.inlay.box(0,-.392,-.821,.406,.267,.023,0x0b0d14,.011)
  t.metal.box(0,-.384,-.809,.375,.203,.014,slate,.006)
}

export function fascia(model:VehicleModel,side:1|-1,thread:number) {
  const t=new Trim(),p=t.hide,m=t.metal,s=t.silk
  // X is measured from the steering column, +Z toward the driver.
  p.box(0,-.611,-1.087,3.74,.59,.313,black)
  for(const sign of [-1,1])p.box(sign*1.048,-.617,-.828,1.654,.59,.215,black)
  const crest=(x:number)=>-.338+.042*Math.cos(x*1.51)-Math.abs(x)*.019
  // The instrument well physically cuts through the crash pad. Recess
  // its centre behind the LCD, including the piping at the front edge.
  const edge=(x:number)=>-.722-.235*Math.min(1,Math.max(0,(.257-Math.abs(x))/.05))
  const front=(x:number,v:number):Point=>[x,crest(x)-.162*v,edge(x)+.02*Math.sin(v*3.14)+.011*v]
  for(const [a,b] of [[-1.9,-.257],[-.257,-.207],[-.207,.207],[.207,.257],[.257,1.9]]){
    const pieces=Math.max(5,Math.ceil((b-a)*(model==='s72'?19:32)))
    p.grid(pieces,14,(u,v)=>{
      const x=a+(b-a)*u
      return [x,crest(x)+.019*Math.sin(v*3.14),-1.27+v*(edge(x)+1.27)]
    },model==='s72'?0x352c26:model==='spyder'?0x423327:0x292d32)
    p.grid(pieces,10,(u,v)=>front(a+(b-a)*u,v),model==='s72'?0x794530:model==='spyder'?0x81452d:coal)
  }
  // Windscreen seal at the cowl.
  const base=(x:number,y=0,z=0):Point=>[x,crest(x)+y,-1.241+z+.036*x*x]
  p.line(Array.from({length:53},(_,i)=>base((i-26)*.056,.013)),.013,shadow)
  if(model!=='s72')for(const y of [.147,.233]){
    for(let j=0;j<164;j++) {
      const x=(j-82)*.017
      if(Math.abs(x)<.268)continue
      const a=front(x,y),b=front(x+.0104,y)
      a[2]+=.002;b[2]+=.002
      p.bar(a,b,.00168,.002,thread)
    }
  }
  for(const sign of [-1,1]){
    // A foam seal, louvred demister slots, a narrow metal rail and
    // the stitching follow the same compound dash profile.
    const contour=(a:number,v:number)=>Array.from({length:21},(_,i)=>front(sign*(a+i*.076),v))
    if(model==='s72'){
      m.line(contour(.245,.168),.0037,0xad9982,4)
      m.line(contour(.245,.889),.0022,0x9e855f,4)
    }
    m.line(contour(.244,.364),.0052,0x9da3aa)
    t.inlay.line(contour(.244,.424),.0067,black)
    s.line(contour(.244,.422).map(([x,y,z])=>[x,y,z+.0055]),.00181,thread)
    for(let j=0;j<58;j++){
      const x=sign*(.282+j*.018)
      p.box(x,crest(x)+.017,-1.076,.0145,.005,.094,shadow)
    }
    const top=crest(sign*.754)
    p.box(sign*.76,top+.021,-.901,.281,.017,.085,slate,.008)
    for(let j=0;j<6;j++)p.box(sign*.76,top+.03,-.931+j*.011,.26,.002,.006,shadow)
    turbine(t,sign*.341,-.45,-.686,model==='spyder'||model==='s72')
    if(model==='s72')continue
    // Fixed up/down paddles behind the steering rim.
    m.box(sign*.128,-.328,-.651,.055,.145,.016,0x42454b,.008)
    m.box(sign*.128,-.265,-.645,.048,.031,.006,0x25282e,.003)
    s.box(sign*.128,-.265,-.641,.019,.0026,.001,steel)
    if(sign>0)s.box(sign*.128,-.265,-.641,.0026,.019,.001,steel)
  }
  p.box(0,-.552,-.798,3.8,.102,.194,black)
  for(const sign of [-1,1]){
    const x=sign*.76
    t.inlay.box(x,-.471,-.682,.56,.083,.035,black,.015)
    for(let j=0;j<6;j++)m.box(x,-.499+j*.011,-.659,.542,.004,.023,0x454c54)
    for(const i of [-1,1])m.box(x+i*.131,-.47,-.643,.058,.021,.011,steel,.005)
  }
  if(model!=='r4')for(let i=0;i<3;i++) m.bar([-side*(.501+i*.032),-.37,-.674],
    [-side*(.474+i*.032),-.333,-.682],.014,.006,thread)
  cowl(t,thread)
  if(model==='s72')chromeRings(t)
  if(model==='r4')rallyConsole(t,side)
  return t.join()
}
