
import {
  BufferAttribute, BufferGeometry, CylinderGeometry, DoubleSide, DynamicDrawUsage, Group,
  Mesh, MeshBasicMaterial, SphereGeometry, TorusGeometry, Vector3, type Camera,
} from 'three'
import { Panels, type Point } from '../vehicle/panels'
import { WalkerBatch } from './walkerBatch'
import { Structure } from './structure'
import { Fabric } from './fabric'
import { brass, cream, honey, ink, lacquer, oxblood, pane, plank, scarlet } from './lacquer'
import { lakeCourse, waterline } from './lakeCourse'

const sides=[-1,1]
const sumi=0x302834,wood=0x78332a,roroko=0x99201b

// Flared hull, raised gunwales at the stem and swept transom. Distinct
// continuous strakes share the curvature of the waterline and main deck.
function hull(b:Panels){
  const sheer=(z:number)=>1.34+.616*Math.max(0,-(z+6.6)/5.76)**2+.25*Math.max(0,(z-7.9)/3.6)**2
  const width=(z:number)=>Math.max(.035,3.357-.103*Math.max(0,-z-6.725)**2-.046*Math.max(0,z-6.5)**2)
  function outer(s:number,u:number,v:number,lift=0):Point{
    const z=-11.25+u*22.01
    const bow=Math.max(0,-(z+5.75)/5.5)
    return [s*(width(z)*(.816+.234*v-.053*v*v)+lift),-1.17+v*(1.17+sheer(z)),z-(v-.29)*1.74*bow*bow]
  }
  for(const s of sides){
    const seams=[0,.342,.41,.443,.49,.61,.72,.82,.863,.955,1]
    const paint=[0x412421,0x793330,roroko,ink,sumi,ink,sumi,brass,oxblood,brass]
    for(let i=1;i<seams.length;i++){
      const a=seams[i-1],d=seams[i]
      b.grid(39,1,(u,v)=>outer(s,u,a+(d-a)*v),paint[i-1],s>0)
    }
    b.grid(39,1,(u,v)=>{
      const [x,y,z]=outer(s,u,1)
      return [v*x,y,z]
    },plank,s<0)
    b.grid(1,6,(u,v)=>{
      const [x,y,z]=outer(s,1,v)
      return [x*u,y,z]
    },ink,s<0)
    for(const v of [.463,.811,1]){
      b.line(Array.from({length:22},(_,i)=>outer(s,i/21,v,.021)),v===.463?.116:.077,v===1?sumi:ink,6)
    }
    for(let j=0;j<=18;j++){
      const u=.043+.907*j/18
      const a=outer(s,u,.49,.072),d=outer(s,u,.942,.062)
      b.bar(a,d,.076,.102,brass)
      const [x,y,z]=outer(s,u,.694,.15)
      b.add(new SphereGeometry(.078,6,4).translate(x,y,z),brass)
    }
    // Open foredeck and aft viewing balcony. Top rails sweep up at the stem.
    for(let i=0;i<=25;i++){
      const [x,y,z]=outer(s,i/25,1)
      b.box(.971*x,y+.439,z,.084,.895,.099,scarlet)
      b.box(.971*x,y+.915,z,.11,.103,.126,brass)
      if(i%2===0&&i>3&&i<23)b.box(x,y+.22,z,.06,.389,.533,wood)
    }
    for(const h of [.359,.801])b.line(Array.from({length:25},(_,i)=>{
      const [x,y,z]=outer(s,i/24,1)
      return [.971*x,y+h,z]
    }),h>.4?.071:.045,scarlet)
    b.bar([s*.13,1.97,-12.45],[s*.18,3.18,-13.041],.36,.19,brass)
    b.bar([s*.091,1.68,-12.29],[s*1.39,2.541,-11.704],.153,.152,brass)
    for(let j=0;j<3;j++){
      const z=6.85+j*1.127,x=s*(width(z)+.113)
      b.add(new TorusGeometry(.376,.079,6,16).rotateY(Math.PI/2).translate(x,1.14,z),ink)
      b.line([[x,1.398,z],[x-.18*s,2.179,z]],.025,cream)
    }
  }
  b.line([[0,.114,-11.854],[0,1.554,-12.36],[0,3.2,-13.033]],.171,ink,8)
  b.box(0,3.24,-13.054,.582,.119,.531,brass)
  for(const h of [1.941,2.355])b.box(0,h,10.77,4.946,.103,.093,scarlet)
  for(let j=-3;j<=3;j++)b.box(j*.58,1.971,10.77,.086,.89,.081,scarlet)
}

function roof(b:Panels,cy:number,cz:number,w:number,d:number){
  const y=(u:number,v:number)=>cy+w*(.134*(1-u*u)+.038*v*v+.065*u**4*v**4)
  for(const s of sides){
    const p=(u:number,v:number,lift=0):Point=>[s*w*u,y(u,v)+lift,cz+v*d]
    b.grid(10,20,(u,v)=>p(u,2*v-1),sumi,s>0)
    b.grid(10,2,(u,v)=>p(u,s,-.185*v),oxblood)
    b.grid(20,2,(u,v)=>p(1,2*u-1,-.185*v),oxblood)
    const trim=(side:boolean,h:number)=>b.line(Array.from({length:10},(_,k)=>side?p(1,2*k/9-1,h):p(k/9,s,h)),.045,brass)
    trim(true,-.09);trim(false,-.09)
    const count=Math.ceil(d*3.15)
    for(let j=-count;j<=count;j++){
      const v=j/count
      b.line([p(0,v,.021),p(.57,v,.027),p(1,v,.022)],.048,ink)
      b.add(new CylinderGeometry(.057,.057,.081,6).rotateZ(Math.PI/2).translate(...p(1,v,.023)),brass)
    }
    b.bar([s*.123,cy+w*.145,cz+s*(d-.55)],[s*.19,cy+w*.213,cz+s*(d+.22)],.13,.18,brass)
  }
  b.line([[0,cy+w*.19,cz-d],[0,cy+w*.136,cz],[0,cy+w*.19,cz+d]],.138,ink,8)
}

function gallery(b:Panels){
  b.box(0,2.55,.701,4.996,2.441,12.635,oxblood)
  b.box(0,3.021,.71,5.03,1.301,12.68,pane)
  for(const s of sides){
    for(const h of [1.66,2.244,3.659,3.843])b.box(s*2.51,h,.688,.133,.099,12.8,h===2.244?brass:scarlet)
    for(let j=-6;j<=6;j++){
      const z=.718+j*1.041
      b.box(s*2.536,2.604,z,.15,2.466,.131,scarlet)
      b.box(s*2.536,3.629,z,.251,.228,.331,brass)
      if(j<6)b.box(s*2.528,3.023,z+.52,.045,1.233,.03,wood)
      if(j%2!==0)continue
      const x=s*2.949
      b.bar([s*2.534,3.596,z],[s*3.29,3.947,z],.124,.118,scarlet)
      b.box(x,3.686,z,.041,.46,.041,brass)
      b.add(new SphereGeometry(.234,10,7).scale(1,1.55,1).translate(x,3.243,z),j%4?honey:scarlet)
      for(const v of [-1,1])b.box(x,3.245+.347*v,z,.206,.122,.186,ink)
    }
    // Prow mon and parade rails. Four little diamonds reference Kai's
    // traditional water chestnut motif without a billboard texture.
    for(let i=-3;i<=3;i++)b.box(i*.731,2.988,.71+s*6.353,.082,1.596,.112,scarlet)
    b.box(0,3.682,.71+s*6.355,5.206,.095,.11,brass)
    b.box(0,2.243,.71+s*6.355,5.206,.095,.11,brass)
    for(const dx of sides){
      b.box(dx*2.182,2.512,s*6.333+.64,.32,2.28,.25,wood)
      b.box(dx*2.182,3.53,s*6.333+.64,.5,.32,.42,brass)
    }
  }
  roof(b,3.94,.685,3.365,6.948)
  b.box(0,5.134,.352,3.321,1.759,5.059,scarlet)
  b.box(0,5.387,.352,3.348,.971,5.1,pane)
  b.box(0,4.829,.352,3.487,.118,5.212,brass)
  for(const s of sides){
    for(let j=-2;j<=2;j++){
      b.box(1.688*s,5.387,.352+1.24*j,.11,1.16,.112,scarlet)
      b.box(.807*j,5.387,.352+2.566*s,.097,1.16,.092,scarlet)
    }
    for(let j=-4;j<=4;j++)b.box(2.349*s,4.824,.35+j*.804,.061,.796,.084,scarlet)
    b.box(s*2.351,5.215,.352,.078,.112,6.7,scarlet)
    b.box(s*2.351,4.862,.352,.053,.059,6.7,brass)
    b.box(s*1.987,5.68,-1.837,.217,.246,.244,honey)
    // Bench, hatch and caulked individual deck boards.
    b.box(s*1.237,1.622,7.397,1.753,.472,.469,wood)
    b.box(s*1.237,1.899,7.397,1.867,.087,.523,cream)
    for(let i=0;i<13;i++){
      const x=s*(.067+i*.225)
      for(const k of sides){
        const points:Point[]=[]
        for(let j=0;j<=14;j++){
          const z=k<0?-5.6-.401*j:7+.263*j
          if(x>2.965-.109*Math.max(0,-z-6.725)**2-.05*Math.max(0,z-6.5)**2)break
          points.push([x,1.355+.616*Math.max(0,-(z+6.6)/5.76)**2+.25*Math.max(0,(z-7.9)/3.6)**2,
            z-1.24*(Math.max(0,-(z+5.75)/5.5)**2)])
        }
        if(points.length>2)b.line(points,.009,wood,3)
      }
    }
  }
  b.box(0,4.31,.35,4.859,.214,6.735,wood)
  b.box(0,4.456,.35,4.913,.114,6.786,brass)
  b.box(0,4.314,-2.999,4.93,.539,.182,oxblood)
  for(let h=0;h<4;h++)b.bar([h<2?-.326:.006,4.286+(h%2)*.176,-3.106],[h<2?-.104:.228,4.286+(h%2)*.176,-3.106],.107,.061,brass)
  roof(b,6.011,.35,2.12,2.904)
}

// Under 140 pixels across, rivets and roof tiles are subpixel. Keep the
// outline of both decks, each lantern, tyre and posts in the reflection.
export function silhouette(b:Panels){
  for(const s of sides){
    const rail=(t:number):Point=>{
      const z=-12.35+t*23.11
      const taper=Math.max(0,-z-5.65)
      const width=Math.max(.166,3.32-.0712*taper*taper-.044*Math.max(0,z-6.61)**2)
      return [s*width,1.399+.017*taper*taper,z]
    }
    for(const [a,k,tint] of [[-2.22,-.758,ink],[-.758,-.643,brass],[-.643,0,sumi],[0,.083,brass]]){
      b.grid(14,1,(u,v)=>{
        const [x,y,z]=rail(u)
        return [x*(1+.052*(a+v*(k-a))),y+(a+v*(k-a)),z]
      },tint,s>0)
    }
    b.grid(14,1,(u,v)=>{
      const [x,y,z]=rail(u)
      return [x*v,y,z]
    },plank,s<0)
    for(let i=0;i<13;i++){
      const [x,y,z]=rail(i/13),[a,c,d]=rail((i+1)/13)
      b.bar([x,y+.782,z],[a,c+.782,d],.134,.132,scarlet)
      b.box(x,y+.419,z,.113,.799,.11,scarlet)
    }
    b.box(s*2.512,2.441,.704,.098,.182,12.72,scarlet)
    for(let i=-3;i<=3;i++){
      b.box(s*2.541,2.946,i*2.09+.713,.17,2.29,.133,scarlet)
      b.box(s*2.943,3.245,i*2.09+.716,.49,.765,.45,i%2?scarlet:honey)
    }
    for(const [y,w,d,z] of [[3.851,3.43,14,.713],[6.019,2.14,5.9,.31]]){
      b.bar([0,y+w*.117,z],[s*w,y,z],.219,d,ink)
      b.box(s*w,y-.037,z,.157,.134,d,brass)
    }
    b.box(s*2.27,5.111,.35,.109,.106,6.868,scarlet)
    for(let j=-2;j<=2;j++)b.box(s*1.644,5.472,.367+1.228*j,.113,.98,.122,scarlet)
    for(let j=0;j<3;j++)b.box(s*(3.262-.113*j),1.09,6.93+j*1.11,.21,.782,.758,ink)
  }
  b.box(0,.56,10.674,4.654,1.76,.189,ink)
  b.box(0,1.929,.702,5.07,1.1,12.66,scarlet)
  b.box(0,3.012,.702,5.07,1.378,12.66,pane)
  b.box(0,4.606,.29,4.332,.582,6.46,scarlet)
  b.box(0,5.49,.328,3.288,1.219,5.109,pane)
  b.box(0,2.28,-12.351,.374,1.808,.244,brass)
}

export function pleasureBoat(){
  const b=new Panels()
  hull(b)
  gallery(b)
  return b
}

function turbulence(root:Group,route:ReturnType<typeof lakeCourse>){
  const rows=48,span=new Float32Array((rows+1)*6),uv=new Float32Array((rows+1)*4)
  const indices:number[]=[]
  for(let i=0;i<=rows;i++){
    const j=i*2
    uv.set([-1,i/rows,1,i/rows],i*4)
    if(i>0)indices.push(j-2,j-1,j,j,j-1,j+1)
  }
  const g=new BufferGeometry()
  const points=new BufferAttribute(span,3).setUsage(DynamicDrawUsage)
  g.setAttribute('position',points)
  g.setAttribute('uv',new BufferAttribute(uv,2))
  g.setIndex(indices)
  const m=new MeshBasicMaterial({transparent:true,depthWrite:false,side:DoubleSide,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
  m.forceSinglePass=true
  const clock={value:0}
  m.onBeforeCompile=s=>{
    s.uniforms.uSeconds=clock
    s.vertexShader='varying vec2 vRibbon;\n'+s.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvRibbon=uv;')
    s.fragmentShader=`
      varying vec2 vRibbon;
      uniform float uSeconds;
      float lather(vec2 p){
        vec2 i=floor(p),d=fract(p);d*=d*(3.-2.*d);
        vec4 a=vec4(i.xy,i.xy+1.);
        vec4 r=fract(vec4(a.xzxz)*.352+vec4(a.yyww)*.741);
        r=fract(r*(r+37.)*10.74);
        return mix(mix(r.x,r.y,d.x),mix(r.z,r.w,d.x),d.y);
      }
    `+s.fragmentShader.replace('#include <color_fragment>',`
      float t=vRibbon.y;
      vec2 uv=vec2(vRibbon.x*(5.2+15.*t),t*81.-uSeconds*4.69);
      float a=lather(uv*1.04),b=lather(2.67*uv+a);
      float p=abs(vRibbon.x);
      float rim=(p-.694+.09*(a-.5))/(.057+.109*t);
      float aft=smoothstep(.24,.36,t)*exp(-p*p*4.33);
      float lace=exp(-rim*rim)+aft*.89+.26*exp(-abs(rim)*.74);
      float waves=sin((t*18.+p*2.)*6.283-uSeconds*3.46);
      float froth=smoothstep(.24,.92,.394*a+.434*b+.297*lace+.125*waves);
      diffuseColor.a*=smoothstep(0.,.098,t)*(1.-smoothstep(.39,1.,t))*lace*(.36+.621*froth);
    `)
  }
  const mesh=new Mesh(g,m)
  mesh.name='Kawaguchiko · wake'
  mesh.frustumCulled=false
  root.add(mesh)
  const mark=new Vector3(),tangent=new Vector3()
  return {
    update(time:number,night:number,speed:number,position:Vector3,heading:Vector3){
      mesh.visible=speed>.28
      if(!mesh.visible)return
      clock.value=time
      m.opacity=.897*speed
      m.color.setRGB(.728,.891,.973).multiplyScalar(1-.935*night)
      for(let i=0;i<=rows;i++){
        const ahead=10.56-i*1.67
        if(ahead>-9.3)mark.copy(position).addScaledVector(heading,ahead)
        else route.location(time+ahead/(5.28*Math.max(.44,speed)),mark,tangent)
        const dir=ahead>-9.3?heading:tangent
        const width=(ahead>5.54?(.48+(10.56-ahead)*.84):4.71+(5.54-ahead)*.244)
        for(let k=0;k<2;k++){
          const w=(2*k-1)*width
          points.setXYZ(i*2+k,mark.x+dir.z*w,waterline+.014,mark.z-dir.x*w)
        }
      }
      points.needsUpdate=true
    },
    dispose(){mesh.removeFromParent();g.dispose();m.dispose()},
  }
}

export function sailing(root:Group){
  const ship=new Group()
  root.add(ship)
  const panels=pleasureBoat(),full=panels.indexCount
  silhouette(panels)
  const distant=panels.indexCount-full
  const deck=lacquer(ship,panels,'Lake excursion · lacquered two-deck ferry')
  const body=deck.mesh.geometry
  body.setDrawRange(0,full)
  const centre=new Vector3()
  let detailed=true
  const fabric=new Fabric(),mast=new Structure()
  fabric.flag(mast,0,8.42,4.639,-1.38,2.154,'JP',1.441)
  for(const s of sides){
    mast.rod([0,4.59,8.42],[s*1.8,1.48,9.72],.033,cream)
    mast.post(s*1.613,3.101,8.684,.067,3.529,ink)
    mast.post(s*1.613,4.952,8.684,.155,.213,honey,4.3)
  }
  const poses=[
    [-1.95,-8.81,1.462,-1.89],[.27,-10.07,1.547,-3.14],[1.17,-9.826,1.544,-4.],
    [2.777,-7.02,1.349,1.6],[-2.64,-7.9,1.37,-1.07],
    [-1.42,9.97,1.497,.29],[.817,9.782,1.441,-.36],[1.588,9.967,1.49,.28],
    [-1.294,-2.54,4.517,2.79],[1.384,-2.47,4.517,3.38],
  ].map(([x,z,height,yaw],i)=>({x,z,height,yaw,metres:3.49*i,gait:0}))
  const visitors=new WalkerBatch(poses,poses.map((_,i)=>({seed:(i*.67+.263)%1})))
  visitors.mesh.name='Lake excursion · passengers'
  ship.add(visitors.mesh)
  const ensign=fabric.build(ship),spar=mast.join(ship)
  const route=lakeCourse()
  const foam=turbulence(root,route)
  const position=new Vector3(),tangent=new Vector3()
  let t=route.start
  function update(dt:number,night:number,rain:boolean,high:boolean){
    detailed=high
    t=(t+dt)%route.period
    const speed=route.location(t,position,tangent)
    const swell=(rain?.014:.007)*(.53+.47*speed)
    ship.position.copy(position)
    ship.position.y+=.029*Math.sin(1.86*t)
    ship.rotation.set(.005*Math.sin(1.416*t),Math.atan2(-tangent.x,-tangent.z),swell*Math.sin(1.04*t),'YXZ')
    spar.light(night)
    deck.light(night)
    visitors.model.time.value=t
    ensign.update(dt)
    foam.update(t,night,high?speed:0,position,tangent)
  }
  update(0,0,false,true)
  return {ship,update,
    prepareView(camera:Camera){
      ship.getWorldPosition(centre)
      const d=centre.distanceTo(camera.position)
      const main=camera.layers.isEnabled(0)
      const scale=Math.min(3.5,Math.abs(camera.projectionMatrix.elements[5])*.535)
      if(main&&d<scale*(detailed?148:75))body.setDrawRange(0,full)
      else body.setDrawRange(full,distant)
      visitors.mesh.visible=main&&d<238
      if(visitors.mesh.visible)visitors.prepareView(camera,245)
    },
    dispose(){visitors.dispose();deck.dispose();spar.dispose();ensign.dispose();foam.dispose();ship.removeFromParent()},
  }
}
