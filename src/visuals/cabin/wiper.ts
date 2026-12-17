import { CylinderGeometry,Group,Mesh,type MeshStandardMaterial } from 'three'
import { Trim,black,slate,shadow,coal } from './trim'

import {armRatio,swingAt} from '../../core/wipers'

function blade(){
  const t=new Trim(),p=t.hide,m=t.metal
  const pin=(x:number,y:number,r:number,z:number)=>{
    m.add(new CylinderGeometry(r,r,.018,12).rotateX(Math.PI/2).translate(x,y,z),slate)
    p.add(new CylinderGeometry(.69*r,.69*r,.019,6).rotateX(Math.PI/2).translate(x,y,z),black)
  }
  p.bar([0,0,.045],[.358,.015,.028],.017,.015,coal)
  m.bar([.21,.012,.03],[.578,.002,.011],.009,.011,black)
  m.bar([.03,.009,.043],[.331,.023,.025],.002,.004,slate)
  pin(.015,.002,.018,.048)
  pin(.586,0,.011,.011)
  p.box(.583,-.001,.008,.068,.017,.017,shadow,.005)
  for(const sign of [-1,1]){
    const x=.604+sign*.172
    m.bar([.591,.001,0],[x,0,-.01],.008,.011,coal)
    m.bar([x-.068,0,-.014],[x+.068,0,-.014],.007,.007,slate)
  }
  const curve=(v:number)=>1-(v-.5)**2*4
  p.grid(22,1,(u,v)=>[.232+.768*u,.002*(curve(u)-1)+v*.011-.006,-.03+.008*curve(u)],shadow)
  m.grid(22,1,(u,v)=>[.232+.768*u,.003*curve(u)+.002+v*.004,-.03+.016*curve(u)],slate)
  return t.join()
}

export function wiperPair(material:MeshStandardMaterial){
  const mount=new Group(),geometry=blade()
  const blades=[0,1].map(i=>{
    const w=new Mesh(geometry,material)
    w.name='Driver · wiper '+(i+1)
    mount.add(w)
    return w
  })
  function place(seconds:number,side:1|-1,aspect:number){
    const angle=swingAt(Math.max(0,seconds))
    const arm=armRatio(aspect)
    for(const [i,w] of blades.entries()){
      const depth=1.362+i*.044,span=2*depth*Math.tan(35*Math.PI/180)
      w.position.set(-side*((i===0?.142:.58)-.5)*aspect*span,-.196*span,-depth)
      w.rotation.z=-side*angle
      w.scale.set(-side*span*arm,span*arm,span*arm)
    }
  }
  return {mount,place,dispose(){
    mount.removeFromParent()
    geometry.dispose()
  }}
}
