import { shadowFor } from './caster'
import {
  CanvasTexture,DoubleSide,Group,Mesh,MeshStandardMaterial,SRGBColorSpace,
  BufferGeometry,Float32BufferAttribute, type Camera,Vector3,
} from 'three'
import { hotel as survey } from '../map/belvedere'
import type { Grade } from '../map/grade'
import { terrace } from './terrace'
import { Panels } from '../vehicle/panels'
import { Structure,signs,type Point3 } from './structure'
import { frontage } from './marquee'
import { Masonry,type Opening } from './masonry'
import { mountainHaze } from './aerial'

const {length:l,half:h,base,heights:[deck,eave,ridge],drum:[cx,cz,r]}=survey
const oxide=0x903326,shadow=0x271c1c,iron=0x38382f,ivory=0xe8dcc2
const zinc=0xa8acae,zincSeam=0x797f86,oak=0x57301e,gold=0xc29545
type Edge=readonly [number,number,number,number]
type Wall=ReturnType<typeof frontage>
type Workshop={core:Structure;trim:Structure;stone:Masonry;panels:Panels}
const bay=[2.44,6.11,9.8,13.51,16.91,20.13,23.5,27.19,30.82,34.51]
const ends=[h-2.69,h,h+2.69]
const floors=[38.55,41.52,44.35,47.17,51.17]

function point(wall:Wall,u:number,y:number,d:number):Point3 {
  const [x,z]=wall.at(u,d)
  return [x,y,z]
}

// A recess cut into the relief mesh, timber returns, shaped lintels,
// divided sash, pine shutters on strap hinges and stone sill.
function casement(w:Wall,f:Wall,o:Opening,i:number,shutters:boolean){
  const {u,y,w:W,h:H}=o
  const open=shutters&&i%13!==2
  const glass=[0x2b3940,0x3e494e,0x142832,0x41474a,0x242832][i%5]
  const warm=i%5===1||i%9===3
  const leaf=[0x204633,0x194935,0x31583d,0x244c40][i%4]
  w.bar(u,y,-.21,W+.108,H+.14,.056,warm?0x4b3930:glass,warm?7.2:.12,-1)
  for(const s of signs){
    w.bar(u+s*(W*.5-.028),y,-.04,.105,H+.03,.32,oak)
    w.bar(u,y+s*(H*.5-.035),-.042,W+.081,.105,.32,oak)
    f.bar(u+s*(W*.5-.106),y,-.108,.046,H-.12,.061,ivory)
    f.bar(u,y+s*(H*.5-.105),-.11,W-.19,.05,.052,ivory)
  }
  w.bar(u,y,-.086,.045,H-.168,.072,ivory)
  for(const k of [-.19,.21])f.bar(u,y+k*H,-.1,W-.18,.039,.052,ivory)
  w.bar(u,y+H*.5+.094,.014,W+.48,.169,.19,0x772e21)
  f.bar(u,y+H*.5+.179,.063,W+.55,.044,.222,0x493331)
  w.bar(u,y-H*.5-.062,.027,W+.23,.121,.3,0xb6a991)
  if(!shutters)return
  for(const s of signs){
    const mid=u+s*(open?.807:.256)*W
    w.bar(mid,y,.104,W*.495,H-.043,.068,leaf)
    f.bar(mid-s*W*.217,y,.146,.041,H-.061,.013,0x153322)
    f.bar(mid+s*W*.217,y,.146,.041,H-.061,.013,0x153322)
    for(let j=0;j<12;j++)f.bar(mid,y-H*.436+H*j*.0792,.15,W*.395,.025,.016,0x477257)
    for(const j of signs)f.bar(mid,y+j*H*.36,.153,W*.47,.049,.018,iron)
  }
}

function balcony(m:Structure,a:Wall,b:Wall,u:number,y:number,n:number){
  const w=n*3.45-1.18
  a.bar(u,y-1.1,.54,w,.172,1.27,0x853829)
  a.bar(u,y-.095,1.112,w,.075,.083,iron)
  b.bar(u,y-.91,1.108,w,.04,.055,iron)
  for(const s of signs){
    a.bar(u+w*s*.5,y-.095,.56,.06,.068,1.12,iron)
    for(let i=1;i<7;i++)b.bar(u+w*s*.5,y-.57,i*.16,.034,.96,.032,iron)
  }
  const count=Math.ceil(w/.142)
  for(let i=0;i<=count;i++){
    const d=u-w*.5+w*i/count
    b.bar(d,y-.57,1.112,.03,.96,.029,iron)
    if(i%4===0)b.bar(d,y-.407,1.115,.08,.08,.039,gold)
    if(i%7===1)m.beam(point(a,d,y-1.647,.034),point(a,d,y-1.176,.98),.068,.072,iron)
  }
}

function exterior(kit:Workshop,edge:Edge,direction:'valley'|'summit'|'restaurant'|'gable'){
  const {core,trim,stone}=kit
  const a=frontage(edge,core),b=frontage(edge,trim)
  const holes:Opening[]=[]
  const front=direction==='restaurant',side=direction==='valley'||direction==='summit'
  const bays=side?bay:ends
  for(const [i,u] of bays.entries()){
    const lowest=front?3:direction==='summit'?u<13?2:3:direction==='gable'?u>7?3:u>4?2:0:0
    for(let j=lowest;j<floors.length;j++){
      if(direction==='valley'&&j===0&&i>4)continue
      const y=floors[j]
      const o={u,y,w:j<1?.78:1.036,h:j<1?1.16:1.755}
      holes.push(o)
      casement(a,b,o,17*i+3*j+(side?4:2),j>=1)
    }
  }
  stone.wall(edge,base,eave-.18,0xc2aa91,holes)
  core.box(...point(a,a.len*.5,base-4,-.19),a.len,8.18,.38,0x7a7163,0,1.4,a.yaw)
  a.bar(a.len*.5,eave-.513,.1,a.len+.41,.185,.324,oak)
  for(let i=.29;i<a.len;i+=.57)trim.beam(point(a,i,eave-.704,.028),point(a,i,eave-.27,.545),.09,.114,0x67452e)
  a.bar(a.len*.5,eave-.286,.335,a.len+1.38,.185,.758,shadow)
  a.bar(a.len*.5,eave-.164,.7,a.len+1.51,.155,.127,zincSeam)
  for(const u of [.264,a.len-.264]){
    const foot=direction==='valley'?37.7:direction==='summit'?42.55:front?45.28:40.5
    core.rod(point(a,u,foot,.127),point(a,u,eave-.65,.127),.098,0x6a5340)
    trim.rod(point(a,u,eave-.7,.132),point(a,u,eave-.209,.654),.106,0x6a5340)
  }
  if(direction==='valley')for(const y of [44.35,47.17,51.17]){
    for(const u of [4.29,18.52,32.65])balcony(trim,a,b,u,y,2)
  }
  if(direction==='summit'){
    for(let i=0;i<9;i++) {
      const u=18.5+i*1.225
      const d=i*.094
      a.bar(u,42.83+d,.73,1.226,.23,1.58,0x908273)
      b.bar(u,43.44+d,1.42,.054,1.22,.054,iron)
    }
    trim.beam(point(a,18.44,44.04,1.42),point(a,28.4,44.8,1.42),.055,.052,iron)
  }
  return a
}

// Standing seams continue around the hips. The first course curves
// outwards at the eaves, below the steep wall of the mansard.
function mansard({panels,core,trim}:Workshop) {
  const outline=(inset:number)=>[
    [inset,-h-inset],[inset,h+inset],[-l-inset,h+inset],[-l-inset,-h-inset],
  ]
  const e=eave-.12,k=eave+2.39
  for(let j=0;j<4;j++){
    const p=(u:number,v:number):Point3=>{
      const over=v<=1?.06+.69*(1-v)**4-.203*v:-.143-(v-1)*(h-.144)
      const b=outline(over),[x,z]=b[j],[X,Z]=b[(j+1)%4]
      return [x+(X-x)*u,v<1?e+(k-e)*v:k+(ridge-k)*(v-1),z+(Z-z)*u]
    }
    panels.grid(1,9,(u,v)=>p(u,v),zinc)
    panels.grid(1,1,(u,v)=>p(u,1+v),0x838c93)
    const intervals=j%2?52:16
    for(let i=0;i<intervals;i++){
      const u=i/intervals
      const course=i===0?core:trim
      for(let n=0;n<5;n++){
        const ts=[0,.11,.27,.51,1,2]
        course.beam(p(u,ts[n]),p(u,ts[n+1]),.041,.052,zincSeam)
      }
    }
    core.beam(p(0,1),p(1,1),.115,.112,0xc3c5bc)
    const [x,z]=outline(.192)[j],[X,Z]=outline(.192)[(j+1)%4]
    const edge:Edge=[x,z,X,Z]
    const a=frontage(edge,core),b=frontage(edge,trim)
    function dormer(center:number,y:number,d:number,s:number){
      const deep=d<0?2.27:.46
      a.bar(center,y,d-deep*.5,1.003*s,1.42*s,deep,zincSeam)
      a.bar(center,y,d,.858*s,1.396*s,.075,0x201c19)
      a.bar(center,y,d+.043,.696*s,1.219*s,.05,0x3e4c53,.14,-1)
      b.bar(center,y,d+.085,.057*s,1.275*s,.04,ivory)
      for(const i of signs){
        b.bar(center,y+i*.211*s,d+.085,.71*s,.041,.04,ivory)
        b.bar(center+i*.36*s,y,d+.088,.046,1.275*s,.04,ivory)
        b.bar(center,y+i*.631*s,d+.092,.724*s,.044,.04,ivory)
        const a0=point(a,center,y+.943*s,d-deep*.42)
        core.beam(a0,point(a,center+i*.637*s,y+.706*s,d-deep*.42),deep*1.36,.099,shadow)
        trim.beam(point(a,center,y+.946*s,d+.171),point(a,center+i*.65*s,y+.712*s,d+.171),.063,.051,zincSeam)
      }
      a.bar(center,y+.759*s,d-deep*.4,.736*s,.162*s,deep,0xc6c0b0)
    }
    for(const u of j%2?bay:ends)dormer(u+.192,e+1.311,.066,1)
    if(j%2===0)dormer(a.len*.5,k+.631,-.911,.814)
  }
  core.box(-l/2,ridge,0,l-2*h+.19,.103,.122,zincSeam)
  for(const x of [-7.75,-11.83,-26.17,-31.77]){
    core.box(x,ridge-.14,-1.3,.839,1.89,.59,0x767678,0,2.48)
    core.box(x,ridge+.871,-1.3,1.03,.14,.79,0x47443d)
    for(const s of signs)core.post(x+.211*s,ridge+1.13,-1.3,.222,.413,0x87523a)
  }
  core.post(-l+h,ridge+1.63,0,.061,3.36,iron)
  core.post(-l+h,ridge+3.33,0,.089,.11,gold,.3)
}

// Raised slab-serif capitals above the terrace, separate from the curved
// enamel menu fascia. No font library, external signage or photo decals.
function capitals(w:Wall,m:Structure) {
  for(let i=0;i<5;i++){
    const mid=w.len*.5+(2-i)*1.22
    const ink=0x9f301a
    const line=(x:number,y:number,X:number,Y:number)=>{
      m.beam(point(w,mid-x,49.225+y,.101),point(w,mid-X,49.225+Y,.101),.106,.116,ink,.123)
    }
    const bar=(x:number,y:number,width:number)=>line(x-width*.5,y,x+width*.5,y)
    const stem=(x:number,bottom=true,top=true)=>{
      line(x,-.554,x,.554)
      if(top)bar(x,.554,.29)
      if(bottom)bar(x,-.554,.29)
    }
    if(i===0){stem(-.303);stem(.303);bar(0,0,.62)}
    if(i===1){
      for(const s of signs){
        line(.324*s,-.416,.324*s,.416)
        bar(0,.554*s,.416)
        for(const k of signs)line(.33*s,.39*k,.172*s,.566*k)
      }
    }
    if(i===2){
      stem(0,true,false);bar(0,.554,.737)
      for(const s of signs)line(.321*s,.57,.321*s,.28)
    }
    if(i>=3){
      stem(-.247);bar(.044,-.554,.703);line(.345,-.58,.345,-.279)
      if(i===3){
        bar(.044,.554,.703);line(.345,.581,.345,.322)
        bar(-.063,.019,.47);line(.141,-.13,.141,.177)
      }
    }
  }
}

const arc=(theta:number,off=0)=>[cx-(r+off)*Math.cos(theta),cz+(r+off)*Math.sin(theta)] as const
function restaurant({core,trim,panels}:Workshop) {
  const table=(edge:Edge,i:number,door:boolean)=>{
    const a=frontage(edge,core),b=frontage(edge,trim),w=a.len
    a.bar(w*.5,38.29,-.135,w+.009,3.105,.291,0xb3a693,0,1.92)
    a.bar(w*.5,40.53,-.111,w+.014,1.811,.266,0xc9bca2)
    a.bar(w*.5,43.268,-.143,w+.018,3.917,.326,i%2?0x832b20:0x803223)
    for(let k=0;k<10;k++)
      b.bar((k+.5)*w/10,43.28,.032,.026,3.88,.023,k%3?0x602118:0x984432)
    for(const y of [39.852,41.597,43.119,45.18]){
      const first=y<40
      a.bar(w*.5,y,.045,w+.044,first?.12:.064,.16,first?0x93826e:0x522720)
    }
    for(const j of [0,1]){
      if(door&&!j)continue
      const y=j?43.093:40.74
      const closed=i===11||i===14||(!j&&i%6===2)
      const tall=j?1.579:1.429
      a.bar(w*.5,y,.071,w-.101,tall,.1,closed?0xc1baab:0x202e37,closed?0:((i+3*j)%8===1?7:.21),closed?0:-1)
      for(const s of signs) {
        b.bar(w*.5+(w*.5-.119)*s,y,.148,.075,tall,.062,ivory)
        a.bar(w*.5,y+(tall-.067)*s*.5,.133,w-.16,.072,.074,ivory)
      }
      if(closed){
        for(let l=1;l<10;l++)b.bar(w*l/10,y,.129,.011,tall-.14,.023,0x877465)
      } else {
        b.bar(w*.5,y+.38,.127,w-.22,.03,.048,0xb5a085)
        b.bar(w*.5,y,.129,.029,tall-.134,.038,0x978c7c)
        b.bar(w*.5,y+.25,.131,w-.26,.131,.023,0x363b3b)
      }
    }
  }
  const bays=13
  for(let i=0;i<bays;i++){
    const a=Math.PI*(.5-i/bays),b=Math.PI*(.5-(i+1)/bays)
    table([...arc(a),...arc(b)],i,i===6)
  }
  for(const s of signs){
    const edge=(j:number)=>cx+j*(-l-cx)/5
    for(let j=0;j<5;j++){
      const z=cz+s*r,a=edge(j),b=edge(j+1)
      table(s>0?[b,z,a,z]:[a,z,b,z],j+15+(s>0?5:0),false)
    }
  }
  panels.grid(40,1,(u,v)=>{const [x,z]=arc(Math.PI*(u-.5),.042)
    return [cx+(x-cx)*v,deck,cz+(z-cz)*v]},0x796e62)
  core.box((cx-l)*.5,deck-.134,cz,-l-cx+.117,.264,r*2+.084,0x73665b)
  // Wrought iron safety railing across the roof terrace.
  for(let i=0;i<33;i++){
    const angle=(j:number)=>(j/33-.5)*Math.PI
    const at=(j:number,y:number):Point3=>{const [x,z]=arc(angle(j),.026);return [x,y,z]}
    if(i%3===0)trim.beam(at(i,deck),at(i,deck+.329),.035,.04,iron)
    trim.beam(at(i,deck+.32),at(i+1,deck+.32),.048,.042,iron)
  }
  const door=cx-r
  core.box(door-.111,40.76,cz,.16,1.911,1.424,oak)
  for(const s of signs){
    core.box(door-.211,40.79,cz+s*.32,.064,1.512,.554,0x374243,.433,-1)
    trim.box(door-.256,40.67,cz+s*.091,.05,.4,.041,gold)
    core.post(door-1.032,41.023,cz+s*.917,.069,2.361,iron)
    trim.beam([door-.084,41.65,cz+s*.91],[door-1.02,41.649,cz+s*.91],.044,.048,iron)
  }
  for(let i=0;i<3;i++)core.box(door-.46,39.653+.164*i,cz,.33+2*(.37-.127*i),.166,2.221,0xb5a794)
  core.box(door-.529,41.944,cz,1.449,.147,3.28,oxide)
  core.box(door-.545,42.032,cz,1.51,.05,3.372,0x9b9995)
  for(let j=-5;j<=5;j++)trim.box(door-.54,42.077,cz+j*.297,1.427,.037,.019,zincSeam)
  trim.box(door-.791,41.833,cz,.351,.06,1.57,0xf6ca74,3.84)
}

/** Art-directed 1960s summer interior. The original building has been
 * shuttered for years. This scene represents a working hotel on the pass. */
function nameboard(group:Group) {
  const canvas=document.createElement('canvas')
  canvas.width=1536;canvas.height=216
  const c=canvas.getContext('2d')!
  c.fillStyle='#123934';c.fillRect(0,0,1536,216)
  c.strokeStyle=c.fillStyle='#ffd070';c.lineWidth=3
  c.strokeRect(10,10,1516,196)
  c.textAlign='center'
  c.font='bold 94px Georgia, "Times New Roman", serif'
  c.fillText('GLETSCHER - RESTAURANT',768,98,1464)
  c.font='bold 96px Georgia, "Times New Roman", serif'
  c.fillText('BELVEDERE',768,186,694)
  for(const s of signs){
    for(let i=0;i<3;i++){
      c.beginPath();c.arc(768+s*(357+i*31),153,12-2*i,0,Math.PI*2);c.fill()
    }
    c.beginPath();c.moveTo(768+s*451,153);c.lineTo(768+s*679,153);c.stroke()
  }
  const sign=new CanvasTexture(canvas)
  sign.colorSpace=SRGBColorSpace;sign.anisotropy=4
  const g=new BufferGeometry()
  const p:number[]=[],uv:number[]=[],faces:number[]=[]
  for(let i=0;i<=28;i++) {
    const u=i/28,[x,z]=arc((u-.5)*1.305,.089)
    p.push(x,44.132,z,x,45.088,z);uv.push(u,0,u,1)
    const k=i*2
    if(i)faces.push(k-2,k,k-1,k-1,k,k+1)
  }
  g.setAttribute('position',new Float32BufferAttribute(p,3))
  g.setAttribute('uv',new Float32BufferAttribute(uv,2))
  g.setIndex(faces);g.computeVertexNormals()
  const m=new MeshStandardMaterial({map:sign,roughness:.462,emissiveMap:sign,emissive:0xffd999})
  const panel=new Mesh(g,m)
  group.add(panel)
  return {
    light(night:number){m.emissiveIntensity=.11+night*1.18},
    dispose(){panel.removeFromParent();g.dispose();m.dispose();sign.dispose()},
  }
}

export function belvedere(parent:Group,grade:Grade) {
  const root=new Group(),detail=new Group()
  root.name='Hôtel Belvédère · Rhonegletscher'
  root.position.set(survey.origin[0],0,survey.origin[1])
  root.rotation.y=-Math.atan2(survey.axis[1],survey.axis[0])
  parent.add(root);root.add(detail)
  const kit={core:new Structure(),trim:new Structure(),panels:new Panels(),stone:new Masonry()}
  const front=exterior(kit,[-l,h,-l,-h],'restaurant')
  capitals(front,kit.core)
  exterior(kit,[0,-h,0,h],'gable')
  exterior(kit,[0,h,-l,h],'valley')
  exterior(kit,[-l,-h,0,-h],'summit')
  mansard(kit)
  restaurant(kit)
  const frontage=terrace(root,detail,kit,grade)
  const stone=kit.stone.build(root),main=kit.core.join(root,true),small=kit.trim.join(detail,true)
  const folded=kit.panels.finish()
  const m=new MeshStandardMaterial({vertexColors:true,roughness:.55,metalness:.383,side:DoubleSide})
  m.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 vSheet;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vSheet=position;')
    shader.fragmentShader='varying vec3 vSheet;\n'+shader.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        bool pavement=vSheet.y<44.65;
        if(pavement){
          // Asphalt and concrete retain their rough mineral response,
          // even where a tilted parking bay slopes under the guard wall.
          vec3 f=fract(vSheet.xzx*vec3(.1513,.1291,.1311)*149.);
          f+=dot(f,f.yzx+32.46);
          float fleck=fract(f.x*(f.y+f.z));
          diffuseColor.rgb*=.783+.248*(fleck-.5);
        }`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        if(pavement)roughnessFactor=.92;`)
      .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
        if(pavement)metalnessFactor=0.;`)
      .replace('#include <fog_fragment>',mountainHaze)
  }
  const sheets=new Mesh(folded,m)
  sheets.name='Terne metal · flared skirts'
  sheets.castShadow=sheets.receiveShadow=true
  sheets.customDepthMaterial=shadowFor(m)
  sheets.layers.enable(1)
  root.add(sheets)
  const lettering=nameboard(root)
  const pos=new Vector3()
  let quality=true
  return {
    update(high:boolean,night:number,dt:number){
      frontage.tick(dt)
      quality=high
      stone.quality(high)
      main.light(night);small.light(night);lettering.light(night)
    },
    prepareView(camera:Camera){
      pos.set(-l/2,eave-6,0)
      root.localToWorld(pos)
      const range=pos.distanceTo(camera.position)
      root.visible=range<1780
      detail.visible=range<(quality?177:61)
    },
    dispose(){
      root.removeFromParent()
      stone.dispose();main.dispose();small.dispose();lettering.dispose()
      folded.dispose();m.dispose();frontage.dispose()
    },
  }
}
