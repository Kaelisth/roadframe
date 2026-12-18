import {
  BufferGeometry, CanvasTexture, CylinderGeometry, Float32BufferAttribute, Group, LinearFilter,
  Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
  type PerspectiveCamera, type Scene,
} from 'three'
import type { DrivingSeat } from '../drivingSeat'
import { Auxiliary, type AuxRender } from '../secondary'
import { Trim, upholstery, black, coal, slate, shadow, steel, tau, ring } from './trim'
import { glove, sleeve } from './grip'
import { mirrorGlass } from '../../vehicle/singleSeater'
import type { Panels, Point } from '../../vehicle/panels'
import { lapReadout } from '../../game/laps'

const teal=0x37ead5,orange=0xff4c09,gold=0xffc526,blue=0x237dff,ivory=0xdce9ec
const sides=[-1,1] as const

/** Milled faceplate, recessed encoders and two paddle banks. All of this
 * shares the glove material. The strip and LCD use a single small canvas. */
function handwheel(){
  const t=new Trim()
  const dial=(p:Panels,x:number,y:number,z:number,r:number,h:number,c:number,n=16)=>{
    p.add(new CylinderGeometry(r,r*.96,h,n).rotateX(Math.PI/2).translate(x,y,z),c)
  }
  t.inlay.box(0,.004,0,.306,.183,.041,0x25282f,.017)
  t.metal.box(0,.006,.018,.301,.18,.007,slate,.003)
  t.inlay.box(0,.006,.021,.299,.178,.007,coal,.003)
  t.hide.box(0,.019,.027,.203,.139,.011,black,.005)
  t.hide.box(0,.02,.031,.195,.132,.012,shadow,.004)
  t.hide.box(0,.031,.005,.215,.149,.018,slate,.007)
  for(const k of sides) {
    const at=(x:number,y:number,z:number):Point=>[k*x,y,z]
    const pad=(p:Panels,x:number,y:number,z:number,w:number,h:number,d:number,c:number,r=.006)=>{
      p.box(...at(x,y,z),w,h,d,c,r)
    }
    // Behind each grip: sprung up/down paddle, smaller clutch lever,
    // stainless pivot and an insulated thumb wheel.
    for(const j of [-1,1]){
      t.metal.bar(at(.061,j*.029,-.017),at(.153,j*.046,-.056),.017,.011,steel)
      pad(t.inlay,.158,j*.046,-.056,.072,.041,.008,slate,.003)
      pad(t.metal,.158,j*.046,-.052,.038,.005,.003,ivory,.001)
      if(j>0)pad(t.metal,.158,j*.046,-.052,.005,.032,.003,ivory,.001)
      t.inlay.bar(at(.104,j*.068,-.004),at(.185,j*.066,-.005),.036,.024,coal)
      dial(t.metal,k*.139,j*.074,.027,.006,.006,steel)
      dial(t.hide,k*.139,j*.074,.031,.0035,.004,black,6)
    }
    t.hide.line([at(.143,.073,.001),at(.185,.064,0),at(.191,.029,0),
      at(.189,-.044,0),at(.17,-.064,-.002),at(.133,-.07,-.007)],.017,black,12)
    t.silk.line([at(.149,.074,.017),at(.17,.072,.014),at(.181,.067,.015)],.0017,teal)
    const colors=k===1?[orange,teal,ivory]:[blue,gold,orange]
    for(let j=0;j<3;j++){
      const x=k*(.116+.006*j),y=.059-.034*j
      dial(t.hide,x,y,.026,.0147,.004,black)
      ring(t.metal,x,y,.03,.012,.0019,steel,18)
      dial(t.hide,x,y,.031,.0105,.009,colors[j])
      dial(t.silk,x,y,.036,.0086,.002,colors[j])
      dial(t.silk,x,y,.037,.0022,.002,ivory,7)
    }
    // Ridged thumbwheels and indicator stripes are real teeth, seen
    // in silhouette near the top of each knuckle.
    t.hide.add(new CylinderGeometry(.011,.011,.056,16).rotateZ(Math.PI/2).translate(.121*k,.093,.014),shadow)
    for(let j=-5;j<=5;j++)t.metal.add(new CylinderGeometry(.012,.012,.0022,14)
      .rotateZ(Math.PI/2).translate((.121+.004*j)*k,.093,.014),j===1?gold:slate)
  }
  for(let i=-2;i<=2;i++){
    const x=i*.055,y=-.065
    const hue=[0xe84c19,blue,gold,0x43dc97,0xc250ab][i+2]
    dial(t.hide,x,y,.028,.022,.013,black)
    ring(t.silk,x,y,.034,.0186,.0025,hue,26)
    dial(t.inlay,x,y,.037,.014,.009,slate)
    for(let j=0;j<12;j++){
      const a=tau*j/12
      t.metal.box(x+.0166*Math.sin(a),y+.0166*Math.cos(a),.037,.0019,.0019,.004,steel)
    }
    const alpha=1.1*i-.44,h=.0121*Math.cos(alpha),w=.0121*Math.sin(alpha)
    t.metal.bar([x+w,y+h,.044],[x-w,y-h,.044],.008,.01,slate)
    t.silk.bar([x+w,y+h,.05],[x,y,.05],.003,.002,ivory)
  }
  return t.join()
}

function clock(seconds:number) {
  const tenths=Math.floor(seconds*10)
  return Math.floor(tenths/600)+':'+String(Math.floor(tenths/10)%60).padStart(2,'0')+'.'+tenths%10
}

/** The current lap clock comes from the actual timing lines. Outside an
 * event the same panel reports wheel speed and pedal input. */
function dashboard(){
  const c=document.createElement('canvas')
  c.width=384;c.height=240
  const ctx=c.getContext('2d',{alpha:false})!
  const map=new CanvasTexture(c)
  map.name='F6 · shift lights, dashboard and timing'
  map.colorSpace=SRGBColorSpace
  map.minFilter=LinearFilter
  map.generateMipmaps=false
  const material=new MeshBasicMaterial({map,fog:false})
  const display=new Mesh(new PlaneGeometry(.187,.117),material)
  display.name='Driver · instruments'
  display.position.set(0,.02,.038)
  const box=(x:number,y:number,w:number,h:number,ink:string)=>{
    ctx.fillStyle=ink;ctx.fillRect(x,y,w,h)
  }
  const text=(value:string,x:number,y:number,size:number,ink:string)=>{
    ctx.font=`bold ${size}px Arial,sans-serif`
    ctx.fillStyle=ink;ctx.fillText(value,x,y)
  }
  let lag=0,last=''
  function update(d:DrivingSeat){
    const tach=d.tach,speed=Math.round(3.6*Math.abs(d.speed))
    const gear=d.speed<-.1?'R':speed===0&&!d.throttle&&!tach?.manual?'N':String((tach?.gear??0)+1)
    const rpm=tach?Math.round(tach.rpm/10)*10:1740
    const acceleration=Math.round(24*d.throttle)
    const session=d.session,lap=session&&lapReadout(session)
    const timer=session?clock(lap?.seconds??session.elapsed):''
    const key=[gear,rpm,speed,acceleration,d.braking,d.cruise,tach?.manual,tach?.light,timer,lap?.sector,lap?.num].join('/')
    lag+=d.dt
    if(last===key||last&&d.dt&&lag<1/23)return
    last=key;lag=0
    const white='#edfcff',turquoise='#28f3df',secondary='#81aec2',red='#ff5135'
    box(0,0,c.width,c.height,'#050c14')
    ctx.textAlign='center'
    // Shift lights progress from cool green towards amber then red.
    for(let i=0;i<15;i++){
      const x=15+i*25,fill=i<6?turquoise:i<10?'#ffc323':red
      const lit=(rpm>3510+i*341||tach?.light)
      ctx.fillStyle=lit?fill:'#202d3b'
      ctx.beginPath();ctx.arc(x,15,10,0,tau);ctx.fill()
      if(lit)box(x-4,11,8,8,white)
    }
    box(0,34,384,2,'#172c40')
    box(129,42,116,147,tach?.light?'#a71e0d':'#143145')
    text(gear,186,156,130,white)
    text(tach?.manual?'SEQ':d.cruise?'TOUR':'AUTO',186,183,23,turquoise)
    text('KM/H',63,72,23,secondary)
    text(String(speed),63,139,65,white)
    text(d.braking?'BRAKE':'THR',59,180,22,d.braking?red:secondary)
    text('RPM',315,72,23,secondary)
    text(String(rpm),315,114,45,tach?.light?red:white)
    if(timer){
      text(lap?'L'+lap.num+'  S'+lap.sector:'TIME',315,146,22,secondary)
      text(timer,315,181,32,turquoise)
    }else{
      text('RF  /  06',315,161,26,turquoise)
    }
    for(let i=0;i<24;i++)box(3+15.86*i,206,13,23,d.braking?red:i<acceleration?turquoise:'#263844')
    map.needsUpdate=true
  }
  return {display,update,dispose(){
    display.geometry.dispose();material.dispose();map.dispose()
    c.width=c.height=0
  }}
}

/** A single horizontal rear capture feeds the two real wing mirrors.
 * Side alignment is set by the mirror housings on the sprung chassis.
 * These quads stay on layer zero to avoid sampling their own target. */
function wingMirrors(){
  const aux=new Auxiliary('F6 · rear road',472,82,21.2,190)
  const g=new BufferGeometry(),p:number[]=[],uv:number[]=[],indices:number[]=[]
  const [x,y,z,w,h]=mirrorGlass
  for(const k of sides){
    const i=p.length/3
    for(const j of sides)for(const a of sides){
      p.push(k*x+w*.49*a,y+h*.48*j,z+.007)
      uv.push(.5-.224*k-.216*a,.5+j*.496)
    }
    indices.push(i,i+1,i+2,i+2,i+1,i+3)
  }
  g.setAttribute('position',new Float32BufferAttribute(p,3))
  g.setAttribute('uv',new Float32BufferAttribute(uv,2))
  g.setIndex(indices)
  const glass=new MeshBasicMaterial({color:0xc5dfef,fog:false})
  const wings=new Mesh(g,glass)
  wings.matrixAutoUpdate=false
  wings.visible=false
  wings.name='Driver · wing mirrors'
  const rear=new Vector3()
  let inFrame=false,last=-Infinity
  function fit(d:DrivingSeat,camera:PerspectiveCamera){
    inFrame=!!d.body&&camera.aspect>1
    if(d.body){
      d.body.updateWorldMatrix(true,false)
      wings.matrix.copy(d.body.matrixWorld)
      wings.matrixWorldNeedsUpdate=true
    }
  }
  const render:AuxRender=(renderer,scene,camera,high)=>{
    wings.visible=inFrame&&high
    if(!wings.visible){
      if(aux.image){aux.dispose();glass.map=null;glass.needsUpdate=true}
      return
    }
    const now=performance.now()
    if(now-last<57 && aux.image)return
    const eye=aux.eye
    camera.getWorldDirection(rear).multiplyScalar(-1)
    eye.position.copy(camera.position).addScaledVector(rear,2.23)
    rear.y-=.144
    eye.lookAt(rear.add(eye.position))
    const first=!glass.map
    glass.map=aux.capture(renderer,scene)
    if(first)glass.needsUpdate=true
    last=now
  }
  return {wings,fit,render,dispose(){
    wings.removeFromParent()
    aux.dispose();glass.dispose();g.dispose()
  }}
}

export function formula(scene:Scene,side:1|-1){
  const root=new Group(),column=new Group(),yoke=new Group()
  const trim=upholstery(),dash=dashboard(),mirror=wingMirrors()
  const geo:BufferGeometry[]=[]
  function part(g:BufferGeometry,label:string,parent:Group){
    const mesh=new Mesh(g,trim.material)
    mesh.name='Driver · '+label
    parent.add(mesh)
    geo.push(g)
    return mesh
  }
  root.name='Driver · F6 cockpit'
  root.add(column)
  column.add(yoke)
  part(handwheel(),'steering wheel',yoke)
  yoke.add(dash.display)
  const arms=sides.map(k=>({
    k,hand:part(glove(k,'f6',orange),k===1?'right glove':'left glove',yoke),
    forearm:part(sleeve(k),'gauntlet',column),
  }))
  scene.add(root,mirror.wings)
  let back=0,tip=0,rate=0
  const wrist=new Vector3()
  function update(camera:PerspectiveCamera,d:DrivingSeat){
    root.position.copy(camera.position)
    root.quaternion.copy(camera.quaternion)
    const s=Math.tan(camera.fov*Math.PI/360)/Math.tan(35.5*Math.PI/180)
    const slim=Math.max(.534,Math.min(1,camera.aspect*1.295))
    const speed=Math.abs(d.speed)
    const strength=Math.min(1,speed*.109)
    const mix=1-Math.exp(-d.dt*11)
    const push=d.dt?Math.max(-1,Math.min(1,(speed-back)/d.dt/19)):0
    tip+=(push*.015-tip)*mix
    rate+=(d.steering*strength-rate)*mix
    back=speed
    // Work in physical metres in front of the shroud. Moving the
    // column forward on narrow displays would put it behind the nose.
    const size=.674
    column.position.set(-.009*s*rate,-s*size*(.24-.065*(1-slim)+tip),-.509*size)
    column.scale.set(s*slim*size,s*slim*size,slim*size)
    column.rotation.set(-.326+tip,0,-.026*rate)
    yoke.rotation.z=-1.17*d.steering
    for(const {k,forearm} of arms){
      forearm.position.copy(wrist.set(.24*k,-.082,.031).applyQuaternion(yoke.quaternion))
      forearm.rotation.z=yoke.rotation.z*.54
    }
    trim.ambient.value=d.preset==='day'?1.068:d.preset==='dusk'?.751:.38
    trim.glow.value=d.preset==='day'?.32:.77
    dash.update(d);mirror.fit(d,camera)
    root.updateMatrixWorld()
  }
  return {model:'f6' as const,side,root,update,render:mirror.render,dispose(){
    root.removeFromParent()
    for(const g of geo)g.dispose()
    trim.material.dispose();dash.dispose();mirror.dispose()
  }}
}
