import { shadowFor } from './caster'
import {
  Color,BufferGeometry,DoubleSide,Float32BufferAttribute,Group,InstancedBufferAttribute,
  InstancedMesh,Mesh,MeshStandardMaterial,Object3D,
} from 'three'
import { hotel,toPass } from '../map/belvedere'
import type { Grade } from '../map/grade'
import { bodyGeometry,fleetPaint } from '../vehicle/fleet'
import type { Panels,Point } from '../vehicle/panels'
import type { Structure } from './structure'
import type { Masonry } from './masonry'
import { mountainHaze } from './aerial'
type Site={core:Structure;trim:Structure;stone:Masonry;panels:Panels}
type XZ=[number,number]
type Height=(u:number,v:number)=>number

function guests(root:Group,alt:Height,panels:Panels){
  const colors=[0x651b14,0x364453,0xd9d5c7,0x445362,0xe0ded7,0xb2955c,0x16293b,0x6f777b]
  const rows=[
    [-66,-.21,0],[-69,-.21,0],[-78,-.06,1],[-81,-.05,2],[-87,.159,2],
    [-60,-17.796,0],[-63,-18.28,1],[-75,-19.569,2],[-78,-19.832,0],
    [-84,-20.133,0],[-87,-20.117,1],[-90,-20.37,0],[-99,-20.37,2],
  ]
  const geometry=bodyGeometry()
  const style=new InstancedBufferAttribute(new Float32Array(rows.length*3),3)
  geometry.setAttribute('aDrive',style)
  const material=fleetPaint({value:0})
  const cars=new InstancedMesh(geometry,material,rows.length)
  cars.name='Rhonegletscher · visitors'
  cars.layers.enable(1);cars.receiveShadow=cars.castShadow=true
  cars.customDepthMaterial=shadowFor(material)
  const obj=new Object3D()
  for(const [i,[x,z,body]] of rows.entries()){
    const angle=(i%3===0?0:Math.PI)+(Math.sin(i*13.5)*.045)+(z< -10?-.049:.039)
    obj.position.set(x,alt(x,z)+.311,z)
    obj.rotation.set(Math.atan((alt(x,z-1.31)-alt(x,z+1.31))/2.62),0,
      Math.atan((alt(x+.9,z)-alt(x-.9,z))/1.8),'ZXY')
    obj.rotateY(angle)
    obj.scale.setScalar(body===2?.899:.939)
    obj.updateMatrix()
    cars.setMatrixAt(i,obj.matrix)
    cars.setColorAt(i,new Color(colors[(i*37+3)%colors.length]))
    style.setXYZ(i,body,0,(i%4-2)*.053)
    // Elliptic ambient footprint follows the fall of the apron.
    panels.grid(16,2,(u,v)=>{
      const a=u*2*Math.PI,p=x+Math.cos(a)*1.12*v,q=z+Math.sin(a)*2.12*v
      return [p,alt(p,q)+.319,q]
    },0x191919)
  }
  cars.computeBoundingSphere()
  root.add(cars)
  return {dispose(){cars.removeFromParent();cars.dispose();material.dispose();geometry.dispose()}}
}

// The two OSM service roads on the glacier side are open aisles within
// one visitor terrace. Their road indices stay separate for driving.
function visitorLot({core,panels}:Site,H:Height){
  const bounds=[
    [-112,-14.1,2.6],[-105,-20.42,2.3],[-99,-22.98,2.15],[-92,-23.43,2.03],
    [-79,-22.46,1.86],[-65,-21.53,2.45],[-58,-20.16,5.11],[-53,-19.26,8.18],[-48,-17.47,8.23],
  ]
  for(let i=1;i<bounds.length;i++){
    const [a,b,c]=bounds[i-1],[A,B,C]=bounds[i]
    panels.grid(Math.ceil(A-a),33,(u,v)=>{
      const x=a+(A-a)*u,z=(b+(B-b)*u)*(1-v)+(c+(C-c)*u)*v
      return [x,H(x,z)+.294,z]
    },0x505259)
    for(const side of [0,1]){
      const z=side?c:b,Z=side?C:B
      const point=(u:number,d:number):Point=>{
        const p=a+u*(A-a),q=z+u*(Z-z)
        return [p,H(p,q)+d,q]
      }
      const count=Math.ceil((A-a)/2)
      for(let j=0;j<count;j++){
        const p=point(j/count,.384),q=point((j+1)/count,.384)
        core.beam(p,q,.203,.188,0x9f9784)
        if(!side||i>=bounds.length-1)continue
        const t=point(j/count,.716),l=point((j+1)/count,.716)
        core.beam(p,t,.058,.055,0x4a4c43)
        core.beam(t,l,.068,.065,0x4f5147)
      }
    }
  }
  const stripe=(x:number,z:number,X:number,Z:number,color:number,y=.311)=>{
    panels.grid(6,1,(u,v)=>{
      const len=Math.hypot(X-x,Z-z),p=x+u*(X-x)+(Z-z)*(v-.5)*.089/len
      const q=z+u*(Z-z)-(X-x)*(v-.5)*.089/len
      return [p,H(p,q)+y,q]
    },color)
  }
  for(let i=0;i<=14;i++){
    const x=-58.5-i*3,z=-15.03+Math.max(-2.83,(x+58.5)*.134)
    stripe(x,z,x-.379,z-4.47,0xd1cbbb)
    if(i>=2&&i<13)stripe(x,-2.27,x+.16,1.496,0xbfbbae)
  }
  for(const side of [-1,1]){
    for(let i=1;i<6;i++){
      const u=-51.2-i*.843
      stripe(u,-10.421,u,-9.98,0xe2d8bb,.329)
    }
    stripe(-85.823,-9.771,-87.72,-9.771+side*.674,0xede7cf)
  }
  stripe(-85.82,-9.771,-91,-9.771,0xede7cf)
  for(let i=0;i<6;i++){
    const x=-65-i*7.58,z=-21.11-i*.22
    core.box(x,H(x,z)+.363,z,.43,1.007,.412,0x777066,0,2.1)
  }
}

function walk(kit:Site,H:Height) {
  const {core,trim,panels}=kit
  const stone=0xaaa69c
  // Forecourt around the bowed dining room, two stone steps up from
  // the road, and the postal bus pull-out along the uphill facade.
  const [cx,cz,r]=hotel.drum
  const curve=(u:number,s:number):XZ=>[cx-(r+s)*Math.cos(u),cz+(r+s)*Math.sin(u)]
  const sections:XZ[]=[]
  for(let i=0;i<=22;i++)sections.push(curve((i/22-.5)*Math.PI,1.68))
  const inside:XZ[]=sections.map((_,i)=>curve((i/22-.5)*Math.PI,-.122))
  for(let j=0;j<7;j++){
    const x=j===0?-39.92:-37.47+(j-1)*7.47
    sections.push([x,j===0?6.24:Math.max(5.234,6.456-.048*(x+30))])
    inside.push([x,j===0?4.73:5.096])
    sections.unshift([x,-9.798])
    inside.unshift([x,j<2?-5.798:-5.02])
  }
  for(let i=1;i<sections.length;i++){
    const [x,z]=sections[i-1],[X,Z]=sections[i]
    const [a,b]=inside[i-1],[A,B]=inside[i]
    const distance=Math.hypot(X-x,Z-z),n=Math.ceil(distance)
    const p=(u:number,v:number):Point=>{
      const k=x+u*(X-x),l=z+u*(Z-z)
      const U=(1-v)*k+v*(a+u*(A-a)),V=(1-v)*l+v*(b+u*(B-b))
      return [U,H(U,V)+.453,V]
    }
    panels.grid(n,4,p,stone)
    for(let k=0;k<n;k++){
      const P=p(k/n,0),Q=p((k+1)/n,0)
      P[1]-=.248;Q[1]-=.248
      core.beam(P,Q,.143,.553,k%2?0xbdb5a0:0xb1aa99)
      if(k===0)trim.beam(p(.036,.05),p(.036,1),.016,.027,0x6f6d66)
    }
  }
  const paint=(a:number,b:number,c:number,d:number)=>{
    const site=(t:number):Point=>{
      const x=a+t*(c-a),z=b+t*(d-b)
      return [x,H(x,z)+.481,z]
    }
    for(let k=0;k<6;k++)core.beam(site(k/6),site((k+1)/6),.126,.024,0xffc134,.11)
  }
  for(let j=0;j<4;j++){
    const x=-35.72+8.65*j
    paint(x,-9.16,x+8.19,-6.55);paint(x,-6.55,x+8.19,-9.16)
  }
  // The wall below the uphill road, visible from the eastern approach.
  for(let i=0;i<=20;i++){
    const a=i*.703,b=(i+1)*.703,x= -5.32,z= -5.32
    const u=i===0?40.7:H(a,x-2)+.3,v=H(b,z-2)+.3
    kit.stone.wall([b,z,a,x],35.1,v,0x918b78,[],4.71,.43,v-u,-a)
    core.beam([a,u,x],[b,v,z],.40,.22,0xb6aea0)
  }
}

/** The downhill parapet is swept outside the same centreline mitres as
 * the carriageway. Heights are sampled at the deck, not down in the cut. */
function parapet({stone,core,trim}:Site,H:Height) {
  const path:[number,number,number][]=[
    [-55.2,-2.4,0],[-54.4,3.4,0],[-51.3,7.3,0],[-46.3,9.6,0],
    [-26.4,10,0],[-14.5,9.3,1],[6.2,8.2,1],[16,6.9,0],[66.6,-4.3,0],
    [76.8,-4.7,0],[88.4,-3,1],[95,-2,0],
  ]
  const poles=path.map(([x,z],i)=>{
    const axis=(n:number)=>{
      n=Math.max(1,Math.min(path.length-1,n))
      const dx=path[n][0]-path[n-1][0],dz=path[n][1]-path[n-1][1],span=Math.hypot(dx,dz)
      return [-dz/span,dx/span]
    }
    const [a,b]=axis(i),[c,d]=axis(i+1)
    const mul=3.618/(1+a*c+b*d)
    return [x+(a+c)*mul,z+(b+d)*mul] as XZ
  })
  let phase=0
  for(let i=1;i<poles.length;i++){
    const [x,z]=poles[i-1],[X,Z]=poles[i]
    const length=Math.hypot(X-x,Z-z),nx=(z-Z)/length,nz=(X-x)/length
    const steps=Math.ceil(length/2.32)
    const level=(t:number)=>H(path[i-1][0]*(1-t)+path[i][0]*t,path[i-1][1]*(1-t)+path[i][1]*t)+
      (path[i][2]===1 && path[i-1][2]===1?.41:.36)
    const at=(t:number,d:number,y:number):Point=>[x+(X-x)*t+nx*d,level(t)+y,z+(Z-z)*t+nz*d]
    for(let j=0;j<steps;j++) {
      const a=j/steps,b=(j+1)/steps
      const p=at(a,.203,.627),q=at(b,.203,.627)
      const low=at(a,-.206,.627),hi=at(b,-.206,.627)
      stone.wall([q[0],q[2],p[0],p[2]],q[1]-9,q[1],0xb3a897,[],5.622,.694,q[1]-p[1],phase+length/steps)
      stone.wall([low[0],low[2],hi[0],hi[2]],low[1]-1.39,low[1],0xaaa08f,[],4.22,.293,low[1]-hi[1],-phase)
      core.beam(at(a,0,.683),at(b,0,.683),.51,.143,0xaa9a80)
      core.beam(at(a,0,-.087),at(b,0,-.087),.388,1.357,0x716e65)
      if((j+2*i)%3===0){
        trim.beam(at(a,-.244,.513),at(a+.129/steps,-.244,.513),.047,.148,0x423f38)
        trim.beam(at(a,-.275,.52),at(a+.122/steps,-.275,.52),.02,.083,0xe6d09b,1.6)
      }
      phase+=length/steps
    }
  }
}

// A folded woven flag. White cross and field share precisely the same wind
// phase. The fixed edge stays attached to the angled brass-topped staff.
function bunting(group:Group,kit:Site) {
  const geo=new BufferGeometry(),p:number[]=[],st:number[]=[],ix:number[]=[]
  for(const s of [-1,1]){
    const [cx,cz,r]=hotel.drum
    const root:Point=[cx-r*.618,44.641,cz+r*.784*s]
    const tip:Point=[root[0]-1.06,root[1]+1.455,root[2]+1.29*s]
    kit.core.rod(root,tip,.049,0x35302b)
    kit.trim.post(tip[0],tip[1],tip[2],.112,.114,0xcbad51)
    for(let i=0;i<=9;i++)for(let j=0;j<=7;j++){
      const u=i/9,v=j/7,k=p.length/3
      const d=.93-v*.53
      p.push(root[0]-1.06*d-u*1.06,root[1]+1.455*d-u*(.151+.28*u),
        root[2]+1.29*d*s+s*u*.421)
      st.push(u,v)
      if(i&&j)ix.push(k-9,k-1,k-8,k-1,k,k-8)
    }
  }
  geo.setAttribute('position',new Float32BufferAttribute(p,3));geo.setAttribute('uv',new Float32BufferAttribute(st,2))
  geo.setIndex(ix);geo.computeVertexNormals()
  const mat=new MeshStandardMaterial({side:DoubleSide,roughness:.925})
  const phase={value:0}
  mat.onBeforeCompile=shader=>{
    shader.uniforms.uBreeze=phase
    shader.vertexShader='uniform float uBreeze;\nvarying vec2 vCross;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`#include <begin_vertex>
        vCross=uv;
        float wave=uBreeze-uv.x*8.+uv.y*1.7+position.z*.751;
        transformed.yz+=uv.x*vec2(.123*sin(wave),.177*cos(wave*.94));`)
    shader.fragmentShader='varying vec2 vCross;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`#include <color_fragment>
        vec2 f=abs(vCross-.5);
        float mark=max(min(f.x,f.y)-.096,max(f.x,f.y)-.325);
        diffuseColor.rgb=mix(vec3(.92,.902,.85),vec3(.714,.003,.013),smoothstep(-.008,.009,mark));`)
      .replace('#include <fog_fragment>',mountainHaze)
  }
  const flags=new Mesh(geo,mat)
  flags.name='Swiss flags · glacier terrace'
  group.add(flags)
  return {tick(dt:number){phase.value=(phase.value+dt*4.245)%628.31853},dispose(){
    flags.removeFromParent();mat.dispose();geo.dispose()
  }}
}

export function terrace(root:Group,detail:Group,kit:Site,grade:Grade){
  const H=(a:number,b:number)=>{const {x,z}=toPass(a,b);return grade.elevation(x,z)}
  visitorLot(kit,H)
  walk(kit,H)
  parapet(kit,H)
  const parking=guests(detail,H,kit.panels),flags=bunting(root,kit)
  return {tick:flags.tick,dispose(){parking.dispose();flags.dispose()}}
}
