import {
  CanvasTexture,CylinderGeometry,DoubleSide,DynamicDrawUsage,InstancedMesh,LinearFilter,
  Mesh,MeshBasicMaterial,Object3D,PlaneGeometry,SRGBColorSpace,
} from 'three'
import {engineNote,gearText,type TachReading} from '../../vehicle/gearbox'
import { Panels,type Point } from '../../vehicle/panels'
import { Trim,black,steel,shadow,tau,ring } from './trim'

const parchment=0xefdec1,red=0xf13a16
const zero=.743*Math.PI,sweep=1.513*Math.PI

/** An enamel face, two concentric chrome trim rings and damped hands.
 * The paired pointers use one instance buffer above the engraved scales. */
export function analogue(){
  const canvas=document.createElement('canvas')
  canvas.width=768
  canvas.height=384
  const g=canvas.getContext('2d',{alpha:false})!
  const tex=new CanvasTexture(canvas)
  tex.name='S72 · enamel gauges'
  tex.colorSpace=SRGBColorSpace
  tex.minFilter=LinearFilter
  tex.generateMipmaps=false
  const mat=new MeshBasicMaterial({map:tex,fog:false})
  mat.color.setScalar(1.489)
  const mesh=new Mesh(new PlaneGeometry(.368,.184),mat)
  mesh.name='Driver · instruments'
  mesh.position.set(0,-.384,-.8)
  const warm='#ffdfb3',caution='#ff553a'
  g.fillStyle='#050708'
  g.fillRect(0,0,768,384)

  function label(s:string,x:number,y:number,size:number,tint:string) {
    g.font=`700 ${size}px "Barlow",sans-serif`
    g.fillStyle=tint;g.textAlign='center'
    g.fillText(s,x,y)
  }
  for(let i=0;i<2;i++){
    const x=i?576:192,n=i?35:40
    const arc=(from:number,to:number,r:number,w:number,tint:string)=>{
      g.strokeStyle=tint;g.lineWidth=w;g.beginPath()
      g.arc(x,192,r,zero+from*sweep,zero+to*sweep)
      g.stroke()
    }
    arc(0,1,159,3,warm)
    if(i)arc(.806,1,157,9,caution)
    for(let j=0;j<=n;j++){
      const v=j/n,a=zero+v*sweep
      const color=i&&v>.8?caution:warm
      const main=j%5===0
      arc(v-.003,v+.003,main?149:155,main?24:10,color)
      if(main)label(String(i?j/5:j*4),x+115*Math.cos(a),201+115*Math.sin(a),27,color)
    }
    label(i?'RPM':'KM/H',x,147,19,warm)
    if(i)label('× 1000',x,245,19,warm)
  }
  const p=new Panels()
  p.grid(1,1,(u,v)=>[u*.085-.011,(2*v-1)*(.0028-.00168*u),.003*u],red)
  p.box(-.009,0,0,.024,.006,.003,0xbdb8a8)
  p.add(new CylinderGeometry(.009,.009,.006,16).rotateX(Math.PI/2),0x8f948d)
  p.add(new CylinderGeometry(.006,.006,.008,16).rotateX(Math.PI/2),0x222321)
  const pointer=new MeshBasicMaterial({vertexColors:true,fog:false,side:DoubleSide})
  pointer.color.setScalar(1.73)
  const needles=new InstancedMesh(p.finish(),pointer,2)
  needles.instanceMatrix.setUsage(DynamicDrawUsage)
  needles.frustumCulled=false
  needles.name='S72 · speed and crankshaft'
  mesh.add(needles)
  const pose=new Object3D()
  let gear=0,v=0,revs=810,last=''
  function update(dt:number,speed:number,throttle:number,brake:boolean,cruise:boolean,tach?:TachReading){
    const note=tach??engineNote(speed,throttle,gear)
    gear=note.gear
    const target=Math.abs(speed)*3.6
    const f=dt>0 ? 1-Math.exp(-19*dt):last?0:1
    v+=(target-v)*f
    revs+=(note.rpm-revs)*f
    for(let i=0;i<2;i++){
      pose.position.set(i?.092:-.092,0,.008)
      pose.rotation.z=-zero-sweep*Math.min(1,i?revs/7000:v/160)
      pose.updateMatrix()
      needles.setMatrixAt(i,pose.matrix)
    }
    needles.instanceMatrix.needsUpdate=true
    const letter=gearText(speed,throttle,note)
    const kmh=String(Math.round(target)).padStart(3,'0')
    const key=kmh+letter+Number(brake)+Number(cruise)+Number(tach?.light??false)
    if(key===last)return
    last=key
    g.fillStyle='#080705'
    g.fillRect(142,224,100,56)
    for(let i=0;i<3;i++){
      g.fillStyle='#372e26'
      g.fillRect(146+31*i,226,29,41)
      label(kmh[i],161+31*i,258,33,warm)
    }
    g.fillStyle='#050607'
    for(const x of [192,576])g.fillRect(x-55,280,110,45)
    label(brake?'BRAKE':cruise?'CRUISE':'S72',192,308,21,brake?caution:warm)
    label(letter,576,310,letter.length>1?32:38,tach?.light?caution:warm)
    tex.needsUpdate=true
  }
  return {mesh,update,dispose(){
    mesh.removeFromParent()
    mesh.geometry.dispose();mat.dispose();tex.dispose()
    needles.dispose();needles.geometry.dispose();pointer.dispose()
    canvas.width=canvas.height=0
  }}
}

export function chromeRings(t:Trim){
  for(const side of [-1,1]){
    const x=side*.092
    ring(t.metal,x,-.384,-.797,.089,.0046,steel,40)
    ring(t.hide,x,-.384,-.795,.083,.0028,black,36)
    ring(t.silk,x,-.384,-.793,.081,.00075,parchment,36)
  }
}

/** Wood-rimmed wheel, drilled aluminium spokes and a brass centre cap. */
export function walnut(){
  const t=new Trim(),m=t.metal
  const contour=(u:number,v:number,r:number):Point=>{
    const a=u*tau,b=v*tau
    const z=r*Math.sin(b)+.0024*Math.max(0,-Math.sin(b))*Math.sin(53*a)
    const d=.182+Math.cos(b)*r
    return [d*Math.cos(a),d*Math.sin(a),z]
  }
  t.inlay.grid(128,16,(u,v)=>contour(u,v,.0188),0x8b471e)
  for(const offset of [.14,.206,.252,.319,.368]){
    t.hide.grid(128,1,(u,v)=>contour(u,.008*v+offset+.006*Math.sin(21*u+offset),.0191),
      offset===.252?0xae7142:0x58351b)
  }
  ring(m,0,0,-.001,.164,.0027,steel,96)
  for(const angle of [.053,Math.PI-.053,Math.PI*1.5]){
    const point=(r:number,d:number,z:number):Point=>[r*Math.cos(angle)-d*Math.sin(angle),
      r*Math.sin(angle)+d*Math.cos(angle),z]
    const foot=(r:number)=>.022-.019*r/.182
    m.grid(10,5,(u,v)=>{
      const r=.036+u*.143
      return point(r,(v*2-1)*(.016+.021*(1-u)**2),foot(r)-.004*(2*v-1)**2)
    },steel)
    for(let i=0;i<3;i++){
      const r=.076+i*.035,d=.014-i*.002
      t.hide.add(new CylinderGeometry(d,d,.005,16).rotateX(Math.PI/2).translate(...point(r,0,foot(r)-.001)),black)
      ring(m,...point(r,0,foot(r)+.00093),d,.0015,0x575252,16)
    }
  }
  m.add(new CylinderGeometry(.058,.053,.021,42).rotateX(Math.PI/2).translate(0,0,.02),steel)
  t.hide.add(new CylinderGeometry(.038,.046,.021,42).rotateX(Math.PI/2).translate(0,0,.034),shadow)
  ring(m,0,0,.041,.036,.0031,0xe0ba7d,36)
  for(let i=-1;i<=1;i++)t.silk.bar([i*.011-.0054,-.008,.045],[i*.011+.0054,.009,.045],.007,.001,0xf9b444)
  for(let j=0;j<6;j++){
    const a=j*tau/6
    m.add(new CylinderGeometry(.004,.004,.007,6).rotateX(Math.PI/2)
      .translate(.048*Math.sin(a),.048*Math.cos(a),.031),0x31363a)
  }
  return t.join()
}
