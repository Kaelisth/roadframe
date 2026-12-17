
import {
  BufferGeometry, CanvasTexture, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, SRGBColorSpace,
} from 'three'
import { LocalFrame } from '../core/geo'
import { EXCURSIONS } from '../core/cities'
import { sights } from '../map/sights'
import { landing, onLine, tenjoLength as span, tenjoYaw } from '../map/tenjo'
import { brass, cream, honey, ink, oxblood, pane, scarlet } from './lacquer'
import { signs, Structure } from './structure'
import { Fabric } from './fabric'
import { Strollers } from './strollers'
import { mountainHaze } from './aerial'

const cedar=0x975933,slate=0x354152,stone=0x716863,iron=0x4d5561

/** The short, narrow floating section follows the OSM pier polygon.
 * Its freeboard matches the ferry deck. The gangway follows the surveyed
 * footpath up to the hillside, not the car's smoothed road elevation. */
function boardwalk(m:Structure,f:Fabric){
  m.box(0,-8.043,9.602,5.067,.572,19.973,iron)
  m.box(0,-7.763,9.602,5.188,.209,19.963,cedar)
  for(let j=0;j<91;j++)m.box(0,-7.637,j*.219-.248,5.156,.074,.206,[0xa5784f,0xbc905f,0xb38456][j%3])
  for(const s of signs){
    m.box(2.56*s,-8.04,9.614,.196,.433,19.813,ink)
    m.box(2.61*s,-7.98,9.614,.115,.088,19.813,cream)
    for(let i=0;i<6;i++){
      const z=i*3.781+.31
      m.post(s*2.289,-9.264,z,.293,6.998,slate)
      m.post(s*2.289,-5.71,z,.326,.147,cream)
      for(const h of [-6.13,-6.397])m.post(s*2.289,h,z,.315,.091,0xf9aa37)
      if(i===0||i===5) {
        m.post(s*2.289,-5.406,z,.237,.478,honey,3.7)
        m.post(s*2.289,-5.141,z,.421,.092,ink)
      }
      if(!i||s===1&&i===1)continue
      for(const h of [-6.624,-7.03])m.rod([s*2.289,h,z],[s*2.289,h,z-3.781],.063,iron)
    }
  }
  // A slip float and narrow approach with tubular edge rails.
  m.beam([0,-7.803,19.34],[0,-6.983,30.42],3.268,.32,slate)
  for(let i=0;i<45;i++)m.box(0,-7.587+i*.0183,19.44+i*.247,3.213,.102,.231,0xa2a5a4)
  for(let i=0;i<28;i++)m.box(0,-7.426+i*.159,30.52+i*.311,3.321,.515,.345,stone,.02,.58)
  for(const side of signs){
    for(const [z0,z1,y0,y1] of [[19.298,30.478,-7.617,-6.792],[30.478,39.224,-6.792,-2.771]]){
      for(const h of [1.066,.532])m.rod([side*1.626,y0+h,z0],[side*1.626,y1+h,z1],.071,iron)
      for(let i=0;i<=6;i++)m.post(side*1.626,(y1-y0)*i/6+y0+.421,z0+(z1-z0)*i/6,.074,1.343,iron)
      m.beam([side*1.507,y0-.258,z0],[side*1.507,y1-.419,z1],.21,.508,iron)
    }
  }
  m.box(-4.529,-5.524,41.389,23.331,5.684,8.068,stone,.02,.787)
  m.box(-4.529,-2.616,41.389,23.436,.183,8.173,0xa59b84,.01,.468)
  for(let j=-8;j<=3;j++){
    const x=j*1.924
    if(Math.abs(x)<2)continue
    m.post(x,-2.01,37.465,.133,1.167,slate)
    for(const h of [-2.173,-1.514])if(j<-2||j>2)m.rod([x,h,37.465],[x+Math.sign(j)*-1.924,h,37.465],.075,slate)
  }
  for(const x of [-12.32,-6.494]){
    m.post(x,-1.135,39.956,.078,2.762,slate)
    f.parasol(m,x,39.956,-2.51,.4,x<-8?scarlet:0x345d74)
    m.post(x,-2.18,39.956,.24,.691,iron)
    m.post(x,-1.812,39.956,1.079,.102,cedar)
    for(const s of signs)for(const d of signs){
      m.post(x+s*.742,-2.276,39.956+d*.772,.15,.514,ink)
      m.post(x+s*.742,-2.011,39.956+d*.772,.438,.079,cedar)
    }
  }
  // Ticket pavilion and lantern gates.
  m.box(4.416,-1.397,42,3.856,2.367,3.449,cream)
  m.box(4.416,-.714,42,3.91,1.344,3.509,pane,.88,-1)
  m.box(4.416,-1.413,42,4.292,.16,3.877,cedar)
  m.box(4.416,.117,42,4.412,.336,3.821,oxblood)
  for(const s of signs){
    m.beam([4.416,.957,42],[4.416,.373,42+s*2.34],4.87,.227,slate)
    m.box(4.416,.217,42+s*2.34,4.918,.123,.161,scarlet)
    for(let j=-2;j<=2;j++)m.box(4.416+j*.96,-1.173,42+s*1.746,.099,2.764,.103,oxblood)
    m.post(1.921*s-.573,-.927,41.674,.243,3.402,scarlet)
    m.post(1.921*s-.573,-2.123,41.674,.294,.816,ink)
    m.post(1.423*s-.573,.06,41.674,.38,.529,honey,2.747)
    m.post(1.423*s-.573,.414,41.674,.116,.263,ink)
  }
  m.box(-.573,.818,41.674,4.336,1.126,.232,oxblood)
  m.box(-.573,1.459,41.674,4.791,.192,.747,slate)
  m.box(-.573,1.329,41.674,4.527,.054,.363,brass)
}

/** One colour atlas for outdoor enamel lettering on the pier, forecourt
 * and both ropeway platforms. Bilingual legends remain legible at dusk. */
function enamel(parent:Group) {
  const canvas=document.createElement('canvas')
  canvas.width=1024;canvas.height=512
  const g=canvas.getContext('2d',{alpha:false})!
  g.textAlign='center';g.textBaseline='middle'
  const vertices:number[]=[],uv:number[]=[],elements:number[]=[]
  function panel(id:number,x:number,y:number,z:number,yaw:number,width:number,height:number){
    const dx=Math.cos(yaw)*width*.5,dz=-Math.sin(yaw)*width*.5
    const k=vertices.length/3
    for(const v of signs)for(const u of signs){
      vertices.push(x+dx*u,y+v*height*.5,z+dz*u)
      uv.push((id%2+.5+.493*u)*.5,1-(Math.floor(id/2)+.5-.477*v)*.25)
    }
    elements.push(k,k+1,k+2,k+2,k+1,k+3)
  }
  const copy=[
    ['河 口 湖 遊 覧 船','KAWAGUCHIKO   •   LAKE CRUISE','#872b24'],
    ['きっぷうりば','T I C K E T S','#283a4a'],
    ['河口湖畔駅','KAWAGUCHIKOHAN   STA.','#185965'],
    ['富士見台駅','FUJIMIDAI    /    1075 m','#743b2c'],
    ['富士山パノラマロープウェイ','MT. FUJI PANORAMIC ROPEWAY','#253c5b'],
    ['天 上 山 公 園','TENJŌYAMA   PARK','#325247'],
    ['河口湖大橋','Kawaguchiko Bridge','#135893'],
    ['富士吉田　 ↑ 　河口湖駅','Fujiyoshida        Kawaguchiko Sta.','#175887'],
  ]
  for(const [id,[text,latin,bg]] of copy.entries()){
    const x=(id%2)*512,y=Math.floor(id/2)*128
    g.fillStyle=bg;g.fillRect(x,y,512,128)
    g.lineWidth=3;g.strokeStyle=g.fillStyle='#faedd5'
    g.strokeRect(x+9,y+9,494,110)
    g.font='bold 56px "Noto Sans CJK JP","Yu Gothic",sans-serif'
    g.fillText(text,x+256,y+46,459)
    g.font='bold 24px "Inter Variable",sans-serif'
    g.fillText(latin,x+256,y+93,459)
  }
  function label(u:number,y:number,v:number,id:number,w:number,h:number,facing:number){
    const p=onLine(u,v)
    panel(id,p.x,y,p.z,tenjoYaw+facing*Math.PI*.5,w,h)
  }
  label(-16.449,26.478,0,2,5.94,1.343,-1)
  label(-.92,24.168,-10.659,4,11.414,1.961,-2)
  label(span+3.168,251.796,0,3,6.33,1.421,-1)
  label(span+2.943,249.293,10.673,5,7.398,1.636,0)
  const quay=(i:number,x:number,y:number,z:number,w:number,h:number,side:number)=>{
    const c=Math.cos(landing.yaw),s=Math.sin(landing.yaw)
    panel(i,landing.x+x*c+z*s,y,landing.z-x*s+z*c,landing.yaw+side*Math.PI,w,h)
  }
  for(const s of signs){
    quay(0,-.573,.818,41.674+.128*s,4.278,1.081,s>0?0:1)
    quay(1,4.416,-.442,42+1.825*s,3.074,.792,s>0?0:1)
  }
  const city=EXCURSIONS.find(place=>place.id==='fuji')!
  const bridge=sights.find(place=>place.id==='fuji')!
  const o=new LocalFrame(city.lon,city.lat).toLocal(bridge.lon,bridge.lat)
  const c=Math.cos(bridge.yaw),s=Math.sin(bridge.yaw)
  for(const [id,z,w] of [[6,-126.069,3.21],[7,235.931,4.292]])
    panel(id,o.x+c*4.282+s*z,6.22,o.z-s*4.282+c*z,bridge.yaw+Math.PI,w-.053,1.019)
  const atlas=new CanvasTexture(canvas)
  atlas.colorSpace=SRGBColorSpace
  atlas.anisotropy=4
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(vertices,3))
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geometry.setIndex(elements)
  const paint=new MeshBasicMaterial({map:atlas})
  paint.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',mountainHaze)}
  const mesh=new Mesh(geometry,paint)
  mesh.name='富士河口湖 · enamel signs'
  mesh.layers.enable(1)
  parent.add(mesh)
  return {dispose(){mesh.removeFromParent();geometry.dispose();paint.dispose();atlas.dispose()}}
}

export function quay(parent:Group){
  const root=new Group()
  root.position.set(landing.x,0,landing.z)
  root.rotation.y=landing.yaw
  root.name='河口湖 · excursion landing'
  parent.add(root)
  const kit=new Structure(),cloth=new Fabric()
  kit.mirrorCutoff=3.71
  boardwalk(kit,cloth)
  const umbrellas=cloth.build(root)
  const deck=kit.join(root,true)
  const words=enamel(parent)
  const people=new Strollers(root)
  people.walk(.21,12.921,-7.6,0,8.691,.847,5,.632)
  people.walk(-7.28,43.42,-2.53,Math.PI*.5,11.31,.772,7,.756)
  return {
    prepareView:people.prepareView.bind(people),
    update(dt:number,night:number,rain:boolean,high:boolean){deck.light(night);umbrellas.update(dt);people.update(dt,rain,high)},
    dispose(){people.dispose();words.dispose();deck.dispose();umbrellas.dispose();root.removeFromParent()},
  }
}
