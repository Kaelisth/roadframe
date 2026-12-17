import {
  BoxGeometry, CylinderGeometry, Group, InstancedMesh, Mesh, MeshStandardMaterial,
  Object3D, SphereGeometry, TorusGeometry,
} from 'three'
import { Panels, type Point } from '../vehicle/panels'
import { waterfront } from '../map/sights'
import { brass, cream, honey, ink, lacquer, plank } from './lacquer'

const crimson=0xac3633,teal=0x196a75,umber=0x663732,enamel=0xebb66d

// +Z points forward. The hoof shapes are fixed carvings. An eccentric
// gives each of the jumping horses an offset in its reciprocation.
function carving(distant=false){
  const b=new Panels(),white=0xfff0d5,mane=0x3b2824
  function oval(x:number,y:number,z:number,w:number,h:number,d:number,tint:number,tilt=0){
    b.add(new SphereGeometry(1,distant?4:7,distant?2:4).scale(w,h,d).rotateX(tilt).translate(x,y,z),tint)
  }
  oval(0,0,0,.236,.26,.631,white)
  oval(0,.23,.431,.193,.463,.217,white,.36)
  if(distant){
    oval(0,.532,.679,.156,.152,.33,white,.512)
    b.box(0,.18,-.098,.531,.17,.56,crimson)
    b.bar([0,.06,-.537],[0,-.36,-.84],.177,.142,mane)
    for(const s of [-1,1])for(const f of [-1,1]){
      b.bar([s*.132,-.012,.326*f],[s*.141,-.63+.14*f*s,.44*f+s*.261],.115,.109,white)
    }
    return b.finish()
  }
  oval(0,.306,.351,.144,.469,.166,mane,.42)
  oval(0,.527,.673,.149,.145,.314,white,.512)
  oval(0,.404,.891,.132,.117,.094,mane)
  b.bar([0,.09,-.539],[0,.02,-.76],.166,.16,mane)
  b.bar([0,.02,-.76],[0,-.41,-.9],.136,.093,mane)
  b.box(0,.21,-.09,.529,.14,.53,crimson)
  b.box(0,.307,-.093,.36,.125,.453,umber)
  for(const sign of [-1,1]) {
    b.bar([sign*.079,.572,.51],[sign*.14,.836,.479],.084,.081,white)
    b.box(sign*.131,.616,.682,.048,.058,.072,ink)
    b.box(sign*.216,.019,-.05,.071,.372,.347,teal)
    b.box(sign*.222,-.17,-.05,.09,.067,.354,brass)
    b.bar([sign*.132,.451,.794],[sign*.214,.302,.095],.026,.019,brass)
    for(const front of [-1,1]){
      const x=sign*.136
      const knee:Point=[x,-.316+.101*front*sign,front*.362+.073*front]
      const hoof:Point=[x,-.684+.151*front*sign,knee[2]+.257*sign]
      b.bar([x,-.025,.336*front],knee,.13,.136,white)
      b.bar(knee,hoof,.085,.084,white)
      b.box(x,hoof[1],hoof[2],.12,.1,.164,mane)
    }
  }
  return b.finish()
}

function joinery(b:Panels){
  // Ornamental centre drum and a pair of carved friezes under the canopy.
  function cylinder(top:number,bottom:number,y:number,h:number,tint:number){
    b.add(new CylinderGeometry(top,bottom,h,48).translate(0,y,0),tint)
  }
  for(const [r,y,h,tint]of [[8.84,.352,.33,umber],[8.71,.553,.127,brass],[8.58,.642,.087,plank],
    [3.21,2.54,3.73,teal],[3.49,.912,.54,crimson],[3.47,3.84,.47,crimson],[3.68,3.67,.11,brass],
    [8.93,4.44,.69,enamel],[8.97,4.13,.142,crimson],[9.07,4.82,.19,brass]])cylinder(r,r,y,h,tint)
  for(const [r,y]of [[8.65,.46],[9.06,4.97],[9.05,4.047],[3.54,1.21],[3.54,3.47]]) {
    b.add(new TorusGeometry(r,.049,4,64).rotateX(Math.PI/2).translate(0,y,0),honey)
  }
  for(let j=0;j<24;j++){
    const a=j*Math.PI/12,w=Math.PI/12
    const pt=(u:number,r:number,y:number):Point=>[Math.cos(u)*r,y,Math.sin(u)*r]
    const tile=(r:number,lo:number,hi:number,gap:number,tint:number)=>{
      b.grid(3,1,(u,v)=>pt(a+gap+(w-gap*2)*u,r,lo+(hi-lo)*v),tint,true)
    }
    tile(3.234,1.31,3.45,.042,j%2?0x8596a6:0xffdeb8)
    tile(8.982,4.22,4.64,.033,j%2?teal:crimson)
    b.grid(5,3,(u,v)=>pt(a+w*u,9.16-7.94*v,4.94+v*1.49-.301*Math.sin(v*Math.PI)),j%2?cream:crimson)
    b.bar(pt(a,8.56,4.052),pt(a,2.96,3.93),.16,.17,brass)
    b.bar(pt(a,8.47,4),pt(a,3.96,3.941),.049,.081,honey)
    for(const [r,theta]of [[7.91,a],[6.22,a+.12]]){
      b.add(new CylinderGeometry(.045,.044,3.54,5).translate(r*Math.cos(theta),2.33,r*Math.sin(theta)),brass)
    }
    for(let k=0;k<4;k++) {
      const p=pt(a+w*k/4,9.018,4.705)
      b.box(...p,.128,.128,.128,honey)
    }
    const c=pt(a+.011,9.038,4.393)
    b.add(new SphereGeometry(.286,8,5).translate(...c),brass)
    b.box(...pt(a+.011,9.245,4.393),.168,.181,.168,honey)
  }
  cylinder(.41,1.34,6.57,.53,brass)
}

function pavilion(b:Panels) {
  const iron=0x534d48,marble=0xe6ded0
  b.box(0,.049,0,24.36,.18,24.33,0xaca497)
  b.box(0,.161,0,22.24,.133,22.24,marble)
  b.box(0,7.423,0,22.24,.726,22.24,0x8c8379)
  b.box(0,7.78,0,22.62,.173,22.62,cream)
  b.box(0,7.958,0,20.61,.24,20.61,iron)
  b.box(0,8.107,0,20.34,.101,20.34,0xb1bcb9)
  for(const s of [-1,1]){
    for(const d of [-1,1])b.box(9.643*s,3.64,9.643*d,.202,7.02,.202,iron)
    b.box(10.94*s,6.987,0,.26,.119,22.1,honey)
    b.box(0,6.987,10.94*s,22.1,.119,.26,honey)
    for(let j=-5;j<=5;j++){
      b.box(10.68*s,3.58,j*2.105,.054,6.96,.053,0x707d87)
      b.box(j*2.105,3.58,10.68*s,.053,6.96,.054,0x707d87)
    }
  }
}

export function carousel(root:Group){
  const site=waterfront.carousel
  const house=new Group(),platform=new Group()
  house.name='Jane’s Carousel · Empire Fulton Ferry'
  house.position.set(site.x,0,site.z)
  house.rotation.y=site.yaw
  house.add(platform)
  root.add(house)
  const frame=new Panels(),drum=new Panels()
  pavilion(frame)
  joinery(drum)
  const cap=lacquer(house,frame,'Glass pavilion · bronze and stone')
  const carousel=lacquer(platform,drum,'1922 · travelling lights and canopy')
  const windows=new Mesh(new BoxGeometry(21.23,6.87,21.23),
    new MeshStandardMaterial({color:0x86bace,metalness:.62,roughness:.096,depthWrite:false,
      transparent:true,opacity:.179,envMapIntensity:1.38}))
  windows.position.y=3.68
  windows.name='Acrylic enclosure'
  house.add(windows)
  const ivory=carving(),silhouette=carving(true)
  const horses=new InstancedMesh(ivory,new MeshStandardMaterial({vertexColors:true,roughness:.39}),48)
  horses.name='Forty-eight painted horses'
  platform.add(horses)
  const o=new Object3D()
  const coats=[0xfff7e7,0xaf623a,0xedcb8a,0xffffff,0x654340,0xddba95,0xaf7756]
  for(let k=0;k<48;k++){
    horses.setColorAt(k,horses.material.color.setHex(coats[k*5%7]))
  }
  horses.material.color.setHex(0xffffff)
  let time=0
  return {
    update(dt:number,night:number,high:boolean,radius:number) {
      time+=dt
      house.visible=radius<962
      if(!house.visible)return
      cap.light(.079+.45*night)
      carousel.light(.136+.864*night)
      platform.rotation.y=-time*.344
      windows.visible=radius<(high?490:133)
      horses.visible=radius<(high?374:214)
      horses.geometry=radius<(high?197:57)?ivory:silhouette
      if(!horses.visible)return
      for(let j=0;j<48;j++){
        const r=j%2===0?7.91:6.22,theta=Math.floor(j/2)*Math.PI/12+(j%2)*.12
        o.position.set(r*Math.cos(theta),1.87+Math.sin(time*1.81+theta*4+j%2*Math.PI)*.224,r*Math.sin(theta))
        o.rotation.y=-theta
        o.updateMatrix()
        horses.setMatrixAt(j,o.matrix)
      }
      horses.instanceMatrix.needsUpdate=true
    },
    dispose(){
      cap.dispose()
      carousel.dispose()
      horses.dispose()
      ivory.dispose()
      silhouette.dispose()
      horses.material.dispose()
      windows.geometry.dispose()
      windows.material.dispose()
      house.removeFromParent()
    },
  }
}
