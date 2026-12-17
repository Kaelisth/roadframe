import {
  CanvasTexture, Color, CylinderGeometry, Float32BufferAttribute, MeshStandardMaterial,
  SphereGeometry, SRGBColorSpace, type BufferGeometry,
} from 'three'
import { Panels } from '../vehicle/panels'

const red=0x8b2524,dark=0x492122,panel=0x742427,bronze=0xb67537,gold=0xedc56e,cream=0xf7deac
const iron=0x22202a,willow=0x9a5734,glass=0x364652
const head=0x00ff05,tail=0xff00aa,saloon=0x00ffff,front=0xff00ff,side=0x00ff00
const markers=[head,tail,saloon,front,side]

function skins(g:BufferGeometry) {
  const c=g.getAttribute('color'),codes=new Float32Array(c.count),color=new Color()
  for(let i=0;i<c.count;i++) {
    const kind=markers.indexOf(color.fromBufferAttribute(c,i).getHex())
    if(kind<0)continue
    codes[i]=kind+1
    c.setXYZ(i,1,1,1)
  }
  g.setAttribute('enamel',new Float32BufferAttribute(codes,1))
  return g
}

function curvedRoof(b:Panels) {
  const top=(x:number,z:number)=>3.55-.16*(x/1.249)**2-.055*Math.max(0,Math.abs(z)-4.03)**2
  for(let i=0;i<2;i++)b.grid(16,8,(u,v)=>{
    const x=(2*u-1)*1.249,z=(2*v-1)*4.827
    return [x,top(x,z)-i*.094,z]
  },i?willow:0x322d31,i===0)
  for(const s of [-1,1]){
    b.grid(16,1,(u,v)=>{
      const x=(2*u-1)*1.249,z=s*4.827
      return [x,top(x,z)-.094+.094*v,z]
    },red,s<0)
    b.box(s*1.232,3.296,0,.092,.158,9.56,red)
    b.box(s*1.249,3.363,0,.058,.028,9.56,gold)
    b.box(s*1.156,3.191,0,.082,.06,9.476,dark)
    b.box(s*.58,3.624,0,.072,.22,7.38,panel)
    for(let i=-6;i<=6;i++)
      b.box(s*.62,3.626,i*.56,.02,.142,.45,glass)
    b.box(0,3.648,s*3.68,1.156,.2,.074,panel)
  }
  b.box(0,3.749,0,1.365,.09,7.665,iron,.041)
  b.box(0,3.8,0,1.236,.05,7.556,0x46413e)
  for(const z of [-3.9,-2.7,-1.3,0,1.3,2.7,3.9]){
    b.box(0,3.372,z,2.336,.08,.089,dark)
    b.box(0,3.318,z,.34,.064,.25,saloon)
  }
}

function person(b:Panels,x:number,z:number,side:number,uniform:number,skin:number,hat=false){
  const y=hat?.899:1.39
  const hair=hat?iron:0x382226
  b.add(new CylinderGeometry(.194,.219,.65,7).scale(1,1,.84).translate(x,y+.33,z),uniform)
  b.add(new SphereGeometry(.149,7,6).scale(.87,1.24,1).translate(x,y+.822,z),skin)
  b.add(new SphereGeometry(.155,7,4,0,Math.PI*2,0,1.456).scale(.93,1,1).translate(x,y+.89,z),hair)
  for(const s of [-1,1]){
    const fx=hat?0:side,fz=hat?-1:0
    b.box(x+.123*fx+s*.051*fz,y+.843,z+.136*fz-s*.052*fx,.026,.017,.025,0x302327)
    b.box(x+.116*fx+s*.052*fz,y+.866,z+.133*fz-s*.051*fx,.036,.009,.036,hair)
    b.box(x+s*.117*fz,y+.811,z-s*.14*fx,.043,.066,.049,skin)
    b.bar([x,y+.539,z+s*.169],[x+.108*side,y+.225,z+s*.197],.11,.098,uniform)
    b.bar([x+.108*side,y+.225,z+s*.197],[x+side*.315,y+.128,z+s*.095],.089,.09,uniform)
    b.box(x+side*.329,y+.112,z+s*.095,.109,.079,.087,skin)
    const a=hat?0:.317*side
    b.box(x+a*.5,y-.032,z+s*.094,Math.abs(a)+.17,.18,.159,0x222736)
    b.bar([x+a,y,z+s*.094],[x+a+side*.053,.924,z+s*.132],.137,.152,0x2a2c35)
    b.box(x+a+side*.095,.898,z+s*.132,.256,.113,.141,iron)
  }
  b.box(x+(hat?0:side*.126),y+.799,z-(hat?.147:0),.031,.049,.035,skin)
  if(hat){
    b.add(new CylinderGeometry(.163,.159,.115,9).translate(x,y+.985,z),iron)
    b.box(x,y+.922,z-.091,.27,.027,.29,iron)
    b.box(x,y+.992,z-.161,.06,.035,.016,gold)
  }
}

/** Double-ended California Street grip car. The lettering shares the
 * material with all the timber, metalwork and passengers in the batch. */
export function californiaCar(){
  const b=new Panels()
  b.box(0,.525,0,1.45,.332,8.5,iron)
  b.box(0,.753,0,2.124,.15,9.353,dark)
  b.box(0,.829,0,2.164,.066,9.384,willow)
  b.box(0,1.328,0,1.968,.936,4.588,panel)
  b.box(0,2.478,0,1.923,1.376,4.526,glass)
  b.box(0,3.186,0,2.005,.144,4.667,cream)
  for(const s of [-1,1]) {
    for(const z of [-3.276,-2.078,2.078,3.276]){
      b.add(new CylinderGeometry(.328,.328,.122,14).rotateZ(Math.PI/2)
        .translate(s*.533,.328,z),iron)
      b.add(new CylinderGeometry(.225,.225,.045,10).rotateZ(Math.PI/2)
        .translate(s*.621,.328,z),0x454145)
      b.box(s*.773,.42,z,.155,.224,.26,iron)
    }
    b.box(s*1.027,.736,0,.087,.132,9.23,red)
    b.box(s*1.06,.722,0,.037,.023,9.23,gold)
    b.box(s*1.114,.513,0,.281,.1,8.813,dark)
    b.box(s*1.236,.528,0,.061,.054,8.835,gold)
    for(let i=-4;i<=4;i++)b.bar([s*.936,.667,i],[s*1.181,.435,i],.063,.081,iron)
    for(let i=-4;i<=4;i++)b.box(s*.987,2.431,i*.557,.072,1.456,.092,cream)
    for(let i=-3.5;i<=3.5;i++) {
      const z=i*.557
      b.box(s*.966,2.862,z,.021,.282,.421,saloon)
      b.box(s*.987,2.68,z,.062,.069,.518,cream)
      b.box(s*.991,1.267,z,.02,.63,.501,red)
      b.box(s*1.012,1.26,z,.02,.552,.42,panel)
      b.box(s*1.021,1.16,z,.012,.286,.353,red)
    }
    b.box(s*1.038,1.74,0,.115,.088,4.59,bronze)
    b.box(s*1.02,1.693,0,.047,.033,4.565,gold)
    b.box(s*1.014,1.565,0,.038,.254,4.33,side)
    b.box(s*.997,.928,0,.064,.039,4.562,gold)
    // Outside seats under the two open platforms.
    for(const z of [-3.224,3.224]) {
      b.box(s*.08,1.332,z,.108,.854,1.747,dark)
      for(let j=0;j<5;j++) {
        b.box(s*(.148+.097*j),1.295,z,.084,.069,1.755,willow)
        b.box(s*.149,1.402+j*.094,z,.063,.076,1.755,bronze)
      }
      for(const dz of [-.84,.84]) {
        b.box(s*.464,1.035,z+dz,.088,.477,.093,dark)
        b.bar([s*.15,1.632,z+dz],[s*.568,1.382,z+dz],.053,.053,gold)
      }
    }
    for(const z of [-4.451,-3.109,-2.287,2.287,3.109,4.451]){
      b.box(s*.996,2.046,z,.079,2.41,.079,red)
      b.box(s*.996,3.07,z,.148,.25,.134,bronze)
      b.bar([s*.99,2.829,z],[s*.632,3.319,z],.062,.055,dark)
      b.line([[s*1.023,1.17,z],[s*1.106,1.244,z],[s*1.106,2.379,z],[s*1.023,2.436,z]],.02,gold)
    }
    for(const x of [-.92,-.393,.393,.92]){
      b.box(x,2.428,s*2.279,.071,1.482,.087,cream)
      b.box(x,1.328,s*2.298,.055,.93,.072,red)
    }
    b.box(0,1.365,s*4.533,1.965,1.013,.178,red)
    b.box(0,1.864,s*4.55,2.015,.081,.204,bronze)
    b.box(0,1.83,s*4.639,1.961,.033,.037,gold)
    b.box(0,1.003,s*4.639,1.961,.04,.038,gold)
    b.box(0,2.998,s*4.544,1.993,.395,.165,dark)
    b.box(0,2.998,s*4.641,1.864,.314,.032,front)
    b.box(0,2.774,s*4.54,2.011,.058,.156,cream)
    b.box(0,2.32,s*4.545,.069,.884,.07,cream)
    for(const a of [-1,1]) {
      b.box(a*.91,2.31,s*4.556,.083,.905,.081,cream)
      b.line([[a*.973,.878,s*4.64],[a*1.067,1.077,s*4.67],[a*1.056,1.716,s*4.666],[a*.955,1.831,s*4.64]],.028,gold)
      b.box(a*.747,1.474,s*4.643,.165,.185,.122,dark)
      b.box(a*.747,1.474,s*4.716,.103,.117,.043,s>0?tail:gold)
      b.bar([a*.776,.692,s*4.528],[a*.865,.187,s*4.992],.083,.058,iron)
    }
    for(let i=-6;i<=6;i++)
      b.bar([i*.132,.581,s*4.687],[i*.143,.242,s*4.969],.024,.034,iron)
    b.box(0,.241,s*4.959,1.908,.079,.069,iron)
    b.box(0,.63,s*4.666,2.186,.136,.158,iron)
    b.box(0,.744,s*4.685,2.077,.054,.177,bronze)
    for(const [r,offset,tint] of [[.266,4.656,iron],[.229,4.738,gold],[.188,4.797,s<0?head:tail]]){
      b.add(new CylinderGeometry(r,r,.087,18).rotateX(Math.PI/2).translate(0,1.384,s*offset),tint)
    }
    b.add(new CylinderGeometry(.081,.138,.163,9).translate(.384,3.615,s*4.291),gold)
    b.box(.382,3.723,s*4.291,.076,.083,.072,iron)
  }
  b.bar([.345,.849,-2.65],[.316,1.929,-2.774],.083,.073,iron)
  b.box(.316,1.948,-2.777,.408,.054,.075,bronze)
  person(b,.635,-3.541,-1,0x233853,0xa26041,true)
  person(b,-.358,-3.678,-1,0x315267,0xce956e)
  person(b,-.358,-2.687,-1,0xd9b56d,0xe8bb9a)
  person(b,.338,3.113,1,0x2e756b,0xb47352)
  person(b,-.321,3.649,-1,0x24262e,0xe2b490)
  curvedRoof(b)
  return skins(b.finish())
}

export function cableMaterial() {
  const canvas=document.createElement('canvas')
  canvas.width=1024;canvas.height=256
  const c=canvas.getContext('2d')!
  c.textAlign='center'
  c.fillStyle='#241d16';c.fillRect(0,0,1024,172)
  c.fillStyle='#ffedb4'
  c.font='bold 109px Georgia, serif';c.fillText('CALIFORNIA ST',512,108,991)
  c.font='bold 39px Georgia, serif';c.fillText('V A N   N E S S       ◆       M A R K E T',512,154,998)
  c.fillStyle='#791b1e';c.fillRect(0,172,1024,84)
  c.fillStyle='#ffdf94';c.font='bold 59px Georgia, serif';c.fillText('54     ·     S A N  F R A N C I S C O     ·     54',512,237,991)
  const map=new CanvasTexture(canvas)
  map.colorSpace=SRGBColorSpace
  map.anisotropy=4
  const body=new MeshStandardMaterial({vertexColors:true,roughness:.56,metalness:.17})
  const light={value:0}
  body.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{cableLight:light,signboard:{value:map}})
    shader.vertexShader='attribute float enamel; attribute float clearance; varying float vClear; varying vec4 vCarPanel;\n'+
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCarPanel=vec4(position,enamel); vClear=clearance;')
    shader.fragmentShader='uniform sampler2D signboard; uniform float cableLight; varying float vClear; varying vec4 vCarPanel;\n'+
      shader.fragmentShader.replace('#include <color_fragment>',`
        #include <color_fragment>
        if(vClear<.999 && fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))>vClear)discard;
        float tag=vCarPanel.w;
        if(tag>3.5){
          vec3 p=vCarPanel.xyz;
          vec2 st=tag<4.5?vec2(p.x*sign(p.z)/1.865+.5, .664+(p.y-2.998)*2.05)
            :vec2(-p.z*sign(p.x)/4.33+.5,.165+(p.y-1.565)*1.16);
          diffuseColor.rgb=texture2D(signboard,st).rgb;
          totalEmissiveRadiance+=diffuseColor.rgb*(.28+cableLight*.89);
        }else if(tag>2.5){
          diffuseColor.rgb=vec3(.19,.26,.29);
          totalEmissiveRadiance+=vec3(1.,.72,.38)*cableLight*1.13;
        }else if(tag>.5){
          vec3 lens=tag<1.5?vec3(4.2,3.5,2.3):vec3(2.,.044,.01);
          diffuseColor.rgb=lens*.26;
          totalEmissiveRadiance+=lens*(.29+cableLight);
        }`)
  }
  return {body,light,map}
}
