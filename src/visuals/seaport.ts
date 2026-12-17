import { CylinderGeometry, Group, TorusGeometry } from 'three'
import { Panels, type Point } from '../vehicle/panels'
import { waterfront } from '../map/sights'
import { Fabric } from './fabric'
import { Structure, signs } from './structure'
import { brass, cream, ink, pane, plank, honey, lacquer } from './lacquer'

const lead=0x2b3033,copper=0x994b33,maroon=0x742327,ruby=0xc8332b
const hemp=0xa6865f,wood=0x764729,iron=0x3c4141,ivory=0xdbcdbc

function post(b:Panels,x:number,z:number,lo:number,hi:number,r:number,tint:number,taper=1) {
  b.add(new CylinderGeometry(r*taper,r,hi-lo,10).translate(x,.5*(lo+hi),z),tint)
}

/** Taper the bow and flare the stern independently. Each stripe is a row
 * on the same hull, including the boot topping through the water plane. */
function hull(b:Panels,long:boolean) {
  const L=long?42.32:19.81,beam=long?6.61:3.843
  const flank=(t:number)=>beam*(1-.991*Math.max(0,(-t-.55)/.45)**2-.72*Math.max(0,(t-.68)/.32)**2)
  const deck=(t:number)=>(long?5.18:3.36)+1.57*Math.max(0,-(t+.42)/.58)**2+.881*Math.max(0,(t-.66)/.34)**2
  function at(side:number,t:number,v:number):Point{
    const w=flank(t)*(.856+.387*v-.247*v*v)
    return [side*w,-1.486+v*(1.486+deck(t)),t*L-(v-.58)*Math.max(0,-t-.68)*4]
  }
  const bands=long?[0,.248,.33,.725,.757,.867,.967,1]:[0,.289,.33,.397,.936,.97,1]
  const paint=long?[copper,maroon,ink,cream,lead,ink,brass]:[maroon,ink,ivory,ruby,maroon,lead]
  for(const s of signs) {
    for(let k=1;k<bands.length;k++){
      const a=bands[k-1],step=bands[k]-a
      b.grid(46,1,(u,v)=>at(s,u*2-1,a+v*step),paint[k-1],s>0)
    }
    const count=long?31:17
    for(let j=0;j<count;j++){
      const rail=(t:number,y:number):Point=>{
        const p=at(s,t,1);p[1]+=y
        return p
      }
      const lo=j/count*2-1,hi=lo+2/count
      b.bar(rail(lo,0),rail(lo,1.04),.061,.061,cream)
      for(const h of [.52,1.03])b.bar(rail(lo,h),rail(hi,h),h>.6?.095:.042,.061,h>.6?wood:ivory)
    }
  }
  for(const s of signs)b.grid(3,6,(u,v)=>{
    const p=at(1,s,v)
    return [p[0]*(2*u-1),p[1],p[2]]
  },long?ink:ruby,s<0)
  b.grid(46,4,(u,v)=>{
    const a=at(1,u*2-1,1)
    return [a[0]*(v*2-1),a[1]+.06*Math.sin(v*Math.PI),a[2]]
  },plank)
  for(const s of signs){
    const x=s*beam*.79
    for(const z of [-.66,-.43,.31,.76]){
      const y=deck(z)
      post(b,x,L*z,y,y+.61,.171,iron)
      post(b,x,L*z,y+.53,y+.71,.27,lead)
    }
  }
}

function house(b:Panels,z:number,y:number,w:number,h:number,d:number,paint:number) {
  b.box(0,y+h*.5,z,w,h,d,paint)
  b.box(0,y+.15,z,w+.1,.3,d+.16,lead)
  b.box(0,y+h,z,w+.37,.26,d+.38,ivory)
  b.box(0,y+h+.17,z,w+.18,.18,d+.2,wood)
  for(const s of signs){
    const n=Math.max(3,Math.round(d/1.43))
    for(let j=0;j<n;j++){
      const p=z+((j+.5)/n-.5)*d
      b.box(s*w*.5,y+h*.64,p,.14,h*.39,.79,wood)
      b.box(s*(w*.5+.066),y+h*.64,p,.064,h*.32,.64,pane)
    }
    for(let j=-1;j<=1;j++)
      b.box(j*w*.26,y+h*.64,z+s*d*.5,.84,h*.33,.11,pane)
  }
}

function wavertree(b:Panels) {
  hull(b,true)
  house(b,31.21,5.14,9.22,2.19,9.7,ivory)
  house(b,-11.24,5.21,6.24,2.46,9.22,wood)
  for(const z of [9.1,-29.3]){
    b.box(0,5.52,z,6.57,.68,7.8,cream)
    for(let j=0;j<11;j++)b.box(0,5.92,z+(j-5)*.674,6.34,.17,.62,0x835239)
  }
  for(const s of signs){
    // Two suspended lifeboats and their davits.
    const x=5.33*s
    for(const end of [-1,1]){
      b.bar([x,5.18,2+3*end],[x,9.42,2+3*end],.184,.17,ivory)
      b.bar([x,9.42,2+3*end],[x+s*1.12,9.42,2+3*end],.153,.18,ivory)
      b.bar([x+s*1.08,9.42,2+3*end],[x+s*1.08,7.73,2+3*end],.055,.051,lead)
    }
    for(const side of signs)b.grid(13,3,(u,v)=>[6.41*s+side*(.59+.41*v)*Math.sin(u*Math.PI),
      6.95+v*1.09+(u-.5)**2,2+(u-.5)*7.37],cream)
    b.grid(13,2,(u,v)=>[6.41*s+(2*v-1)*Math.sin(u*Math.PI),8.04+(u-.5)**2,2+(u-.5)*7.37],ivory)
  }
  for(const [i,z]of [-23.16,1.38,23.76].entries()){
    const h=[44.29,46.53,40.4][i],fore=i===0?-52.4:z-23.32
    post(b,0,z,5.18,h,.49,0xb87d36,.273)
    for(const q of [.43,.704,.93]){
      const y=h*q
      post(b,0,z,y-.17,y+.18,q<.5?2.11:.82,lead)
      post(b,0,z,y+.16,y+.29,q<.5?2.23:1.05,brass)
    }
    for(let j=0;j<6;j++){
      const w=(11.72-j*.989)*(i===2?.876:1),y=12.5+(h-15)*j/5
      b.bar([-w,y,z-.25],[w,y,z-.25],.295,.256,ink)
      // Furled canvas scallops underneath the yards. Cloth, stays and
      // running rigging remain separate from the standing shrouds.
      b.grid(41,5,(u,v)=>{
        const k=2*Math.PI*v,bulge=Math.sin(Math.PI*9*u)**2
        return [(2*u-1)*w*.924,y-.283-.145*bulge+.27*Math.sin(k),z-.38+.28*Math.cos(k)]
      },j%2?0xe5d9b9:0xf0e7d7)
      for(const s of signs){
        b.bar([w*s,y,z-.25],[0,Math.min(h,y+5.1),z],.057,.057,lead)
        if(j%2===0)b.bar([w*s,y,z-.25],[s*5,6.12,z+(i===2?9:14)],.048,.049,hemp)
      }
    }
    for(const s of signs) {
      for(let k=-3;k<=3;k++)
        b.bar([s*6.36,5.68,z+k*1.42],[s*.56,.44*h,z],.066,.066,lead)
      b.bar([s*6.41,5.6,z],[0,h*.91,z],.078,.078,lead)
      for(let j=0;j<18;j++){
        const u=j/19,x=s*(6.36-u*5.8),y=5.71+u*(.44*h-5.71)
        b.bar([x,y,z-(1-u)*4.26],[x,y,z+(1-u)*4.26],.041,.041,hemp)
      }
    }
    for(const r of [.43,.72,.968])b.bar([0,h*r,z],[0,9.24,fore],.081,.075,lead)
    b.bar([0,h,z],[0,9,Math.min(40,z+22.72)],.084,.084,lead)
    post(b,0,z,h,h+.53,.213,honey)
  }
  b.bar([0,6.22,-36.54],[0,10.26,-54.39],.421,.424,wood)
  for(const s of signs)b.bar([s*5,5.55,-32.78],[0,10,-54.29],.068,.072,lead)
  b.add(new TorusGeometry(.74,.082,5,18).translate(0,8.61,32.65),wood)
  for(let j=0;j<6;j++) {
    const a=j*Math.PI/6,x=.89*Math.cos(a),y=.89*Math.sin(a)
    b.bar([-x,8.61-y,32.65],[x,8.61+y,32.65],.057,.06,brass)
  }
}

const stencil:Record<string,string[]>={
  A:['00173740','0242'],M:['0007234740'],B:['0007374645340443413000'],
  R:['00073746453404','2440'],O:['011030414637170601'],S:['463717060504344341301001'],
  E:['47070040','0434'],
}
function nameplate(b:Panels) {
  // The painted station name follows the hull on either side. Use
  // actual relief strokes to stay legible all the way down to the dock.
  for(const s of signs)for(const [n,letter]of [...'AMBROSE'].entries()){
    const at=(u:number,v:number):Point=>{
      const y=.838+v*.303,f=(y+1.486)/4.846
      return [s*(3.843*(.856+.387*f-.247*f*f)+.053),y,s*(5.97-n*1.86-u*.322)]
    }
    for(const word of stencil[letter]){
      for(let i=2;i<word.length;i+=2){
        const a=at(+word[i-2],+word[i-1]),d=at(+word[i],+word[i+1])
        b.bar(a,d,.164,.164,cream)
      }
    }
  }
}

function ambrose(b:Panels) {
  hull(b,false)
  nameplate(b)
  house(b,1.18,3.33,5.61,2.68,19.17,ivory)
  house(b,-5.69,6.01,5.14,2.48,4.17,cream)
  const tan=0xeebc68
  post(b,0,.37,6,12.27,1.27,tan,.931)
  post(b,0,.37,11.43,12.4,1.321,lead)
  post(b,0,.37,12.38,12.62,1.44,iron)
  for(const z of [-11.33,11.52]){
    post(b,0,z,3.37,17.7,.681,tan,.8)
    for(let n=0;n<14;n++)b.box(.592,5.5+n*.756,z,.16,.07,.71,lead)
    post(b,0,z,16.03,16.35,1.852,iron)
    post(b,0,z,16.35,17.47,1.073,honey)
    post(b,0,z,17.48,17.89,1.32,lead,.68)
    post(b,0,z,17.89,18.46,.637,ruby)
    for(let k=0;k<10;k++)post(b,Math.sin(.628*k)*1.54,z+Math.cos(.628*k)*1.54,16.35,17.48,.046,lead)
    b.add(new TorusGeometry(1.54,.064,4,22).rotateX(Math.PI/2).translate(0,17.4,z),iron)
    for(const s of signs){
      const edge=z<0?-16.61:16.37
      b.bar([0,14.17,z],[s*3.16,4.26,edge],.072,.072,ink)
      b.bar([0,13.33,z],[s*3.74,4.26,Math.sign(z)*7.3],.071,.072,ink)
      b.bar([0,12.67,z],[s*3.46,12.67,z],.118,.131,tan)
      b.bar([0,14.67,z],[s*3.46,12.67,z],.051,.052,ink)
    }
  }
  for(const s of signs) {
    b.box(3.26*s,5.06,5.12,.704,.631,4.1,cream)
    b.bar([s*.52,15.18,-11.4],[s*.52,15.18,11.4],.036,.036,ink)
    for(let j=-4;j<=4;j++)b.box(s*2.75,6.78,j*2.04,.063,1.01,.062,tan)
    b.box(2.75*s,7.21,0,.076,.089,16.41,cream)
  }
}

export function museumShip(root:Group,long:boolean){
  const site=long?waterfront.wavertree:waterfront.ambrose
  const vessel=new Group()
  vessel.name=long?'Wavertree · 1885':'Lightship Ambrose · 1907'
  vessel.position.set(site.x,-5,site.z)
  vessel.rotation.y=site.yaw
  root.add(vessel)
  const b=new Panels()
  if(long)wavertree(b)
  else ambrose(b)
  const body=lacquer(vessel,b,vessel.name+' · iron, canvas and hemp')
  const rig=new Structure(),cloth=new Fabric()
  cloth.flag(rig,0,long?39.17:17.86,long?7.61:6.6,-1.23,long?4.12:2.66,'US',long?5.82:3.61)
  const flag=cloth.build(vessel)
  const posts=rig.join(vessel)
  let seconds=long?0:3.29
  return {
    update(dt:number,night:number,high:boolean,r:number) {
      seconds+=dt
      vessel.visible=r<(high?1240:898)
      if(!vessel.visible)return
      vessel.position.y=-5+.044*Math.sin(seconds*1.343)
      vessel.rotation.z=(long?.0038:.0063)*Math.sin(seconds*1.113)
      body.light(night)
      posts.light(night)
      flag.update(dt)
    },
    dispose(){
      body.dispose()
      posts.dispose()
      flag.dispose()
      vessel.removeFromParent()
    },
  }
}
