import { CylinderGeometry } from 'three'
import type { Panels, Point } from './panels'
import type { Rim } from './options'

const tau=Math.PI*2
const nickel=0xc2c6c9,steel=0x757e84,polished=0xe8e7df,black=0x33383b

/** A real rolled outer lip, stepped barrel and separately surfaced blades.
 * Both front faces are supplied so all four wheels share the rotor phase
 * and brake cutout shader without reflecting the steering transform. */
export function forged(wheel:Panels,side:number,pattern:Exclude<Rim,'stock'>){
  const p=(r:number,a:number,d:number):Point=>[side*d,r*Math.cos(a),r*Math.sin(a)]
  const rim=(r0:number,r1:number,d0:number,d1:number,metal:number)=>
    wheel.grid(48,1,(u,v)=>p(r0+(r1-r0)*v,tau*u,d0+v*(d1-d0)),metal)
  rim(.233,.244,.129,.139,steel)
  rim(.244,.241,.139,.155,polished)
  rim(.241,.228,.155,.156,nickel)
  rim(.228,.223,.156,.122,black)
  rim(.222,.224,.121,.145,steel)
  rim(.057,.086,.155,.135,steel)
  if(pattern==='mesh'){
    // Ten Y spokes fork into a two-depth diamond basket.
    for(let i=0;i<10;i++) {
      const a=i*tau/10
      wheel.bar(p(.055,a,.143),p(.102,a,.158),.022,.022,nickel)
      for(const d of [-1,1]){
        wheel.bar(p(.09,a,.156),p(.225,a+.445*d,.137),.016,.014,nickel)
        wheel.bar(p(.155,a+.155*d,.151),p(.229,a+.098*d,.143),.013,.014,steel)
      }
    }
  }else{
    const blade=pattern==='blade',count=blade?6:18
    for(let i=0;i<count;i++){
      const a=i*tau/count
      const sample=(u:number,v:number,d=0)=>{
        const sweep=blade?.27*u*u:-.163*u
        const width=blade?.131+.34*(1-u)**3:.124+.066*Math.sin(Math.PI*u)
        const axial=blade?.139+.016*Math.sin(3.5*u)+.012*v:.161-.035*v-.007*u
        return p(.055+u*.177,a+sweep+v*width,axial+d)
      }
      wheel.grid(blade?6:3,2,sample,blade?nickel:steel)
      wheel.grid(blade?6:3,1,(u,v)=>sample(u,.81+.17*v,.001),polished)
      for(const e of [0,1])wheel.grid(blade?6:3,1,(u,v)=>sample(u,e,-.017*v),black)
      if(blade)wheel.bar(sample(.22,.45,-.016),sample(.914,1.68,-.005),.022,.019,steel)
    }
  }
  const lock=(r:number,h:number,d:number,steps:number,c:number)=>
    wheel.add(new CylinderGeometry(r,r,h,steps).rotateZ(Math.PI/2).translate(d*side,0,0),c)
  lock(.065,.018,.153,24,nickel)
  lock(.027,.009,.164,12,black)
  lock(.018,.009,.17,6,steel)
  for(let i=0;i<5;i++){
    const a=tau*i/5
    wheel.add(new CylinderGeometry(.008,.009,.012,6).rotateZ(Math.PI/2).translate(...p(.043,a,.165)),black)
  }
}
