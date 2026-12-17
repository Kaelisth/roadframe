import { CylinderGeometry, Group, TorusGeometry } from 'three'
import { lakeside, onLine, tenjoLength as length, tenjoYaw } from '../map/tenjo'
import { foothold } from '../map/foothold'
import type { Grade } from '../map/grade'
import { Panels } from '../vehicle/panels'
import { brass, cream, honey, ink, lacquer, oxblood, pane, scarlet } from './lacquer'
import { signs, Structure, type Point3 } from './structure'

const steel=0x505862,light=0xadbbc0,wood=0x814a2d,white=0xebe1cd
const supports=[[0,27.72],[61,64.65],[302,204],[381.2,248.9],[length,252.91]]

// Spanwise catenary in the plane of the rope. The support stations and
// the two opposite traveller carriages must use exactly this function.
export function cableHeight(x:number) {
  const a=909
  for(let j=1;j<supports.length;j++){
    const [u,y]=supports[j-1],[v,h]=supports[j]
    if(x>v)continue
    const mid=.5*(v+u)-a*Math.asinh((h-y)/(2*a*Math.sinh(.5*(v-u)/a)))
    return y+a*(Math.cosh((x-mid)/a)-Math.cosh((u-mid)/a))
  }
  return supports[supports.length-1][1]
}

const ride=172,stop=21
export function cabinAt(time:number,side:number) {
  const duration=ride+stop
  const t=time/duration
  const angle=Math.min(1,(t-Math.floor(t))*duration/ride)
  const dir=(Math.floor(t)%2?-1:1)*side
  const ramp=13/ride,a=Math.min(angle,1-angle)
  const u=(a<ramp?.5*a*a/ramp:a-ramp*.5)/(1-ramp)
  const x=length*((dir>0)===(angle<.5)?u:1-u)
  return {x,y:cableHeight(x),z:side*3.26,speed:dir*Math.min(1,a/ramp)}
}

function tram(b:Panels,side:number){
  const base=side<0?0xc93625:0x22578b
  // Local bottom at -6.74. Hinged carriage runs behind a pair of
  // fixed ropes. The yoke remains vertical even on the steep spans.
  b.box(0,-6.584,0,5.12,.325,2.443,ink,.106)
  b.box(0,-6.002,0,5.32,1.084,2.53,base,.209)
  b.box(0,-5.477,0,5.33,.152,2.537,brass,.055)
  b.box(0,-4.764,0,5.28,1.33,2.467,pane,.146)
  b.box(0,-4.076,0,5.301,.252,2.478,cream,.088)
  b.box(0,-3.911,0,5.443,.157,2.519,base,.077)
  b.box(0,-3.778,0,4.39,.223,1.946,light,.092)
  for(const s of signs){
    for(let j=-3;j<=3;j++){
      b.box(.818*j,-4.766,1.228*s,.055,1.357,.063,cream)
      if(Math.abs(j)===1)b.box(.82*j,-5.917,1.266*s,.051,.99,.059,cream)
    }
    for(let i=-2;i<=2;i++)b.box(s*2.616,-4.765,i*.518,.069,1.341,.055,cream)
    b.box(2.653*s,-5.95,0,.021,.219,2.04,cream)
    b.box(2.654*s,-4.207,0,.073,.164,.428,honey)
    b.box(0,-6.093,s*1.26,4.827,.102,.026,cream)
    b.box(0,-5.284,s*1.247,.042,2.339,.063,ink)
    for(const d of signs){
      b.box(2.653*s,-5.95,d*.642,.117,.215,.191,honey)
      b.bar([s*1.479,-3.709,d*.617],[s*.307,-2.395,d*.617],.127,.159,steel)
      b.bar([s*.318,-2.492,d*.617],[s*.309,-.221,d*.184],.103,.123,cream)
      b.bar([s*.314,-2.484,d*.613],[-s*.309,-.53,d*.202],.043,.055,steel)
      b.add(new CylinderGeometry(.187,.187,.177,14).rotateX(Math.PI/2).translate(s*.401,-.153,d*.164),ink)
    }
    b.box(0,-3.644,s*.619,3.271,.128,.179,steel)
    b.add(new TorusGeometry(.197,.036,6,24).translate(1.602,-5.833,s*1.268),brass)
  }
  b.box(0,-.313,0,1.48,.25,.44,steel)
}

function pylons(m:Structure,g:Grade){
  for(const [x,y] of supports.slice(1,-1)){
    const pos=onLine(x)
    const ground=foothold(g,pos.x,pos.z,true)
    const levels=Math.ceil((y-3-ground)/3.66)
    const corner=(j:number,i:number,k:number):Point3=>{
      const f=j/levels
      const w=2.548-f*1.541
      return [x+i*w,ground-.09+(y-.836-ground)*f,k*w]
    }
    for(const a of signs)for(const b of signs){
      const bottom=corner(0,a,b),top=corner(levels,a,b)
      const p=onLine(bottom[0],bottom[2]),floor=foothold(g,p.x,p.z,true)
      m.box(bottom[0],floor-1.64,bottom[2],1.246,4.51,1.246,0x938a7e)
      m.beam([bottom[0],Math.min(bottom[1],floor),bottom[2]],top,.21,.219,steel)
      for(let j=0;j<levels;j++){
        const v=corner(j,a,b)
        const t=j%2?-1:1
        const dx=a===b*t?-a:a,dz=a===b*t?b:-b
        m.beam(v,corner(j+1,dx,dz),.094,.094,light)
        m.beam(corner(j,dx,dz),corner(j+1,a,b),.07,.07,steel)
        if(a!==b)m.beam(v,corner(j,-a,b),.114,.125,steel)
        else m.beam(v,corner(j,a,-b),.114,.125,steel)
      }
    }
    m.box(x,y-.257,0,1.046,1.369,2.683,steel)
    m.box(x,y+1.19,0,1.283,.557,9.294,light)
    for(const s of signs){
      m.beam([x,y-1.113,1.154*s],[x,y+.964,3.274*s],.198,.241,steel)
      m.box(x,y+.546,3.754*s,.201,1.183,.223,steel)
      m.box(x,y+.131,3.591*s,.69,.109,.635,light)
      m.box(x,y+1.663,s*4.318,.22,.411,.213,0xff4e36,5.6)
    }
  }
  for(let i=1;i<supports.length;i++){
    const a=supports[i-1][0],b=supports[i][0]
    const n=Math.ceil((b-a)/6.5)
    for(let j=0;j<n;j++){
      const u=a+(b-a)*j/n,v=a+(b-a)*(j+1)/n
      for(const s of signs)for(const strand of [-1,0,1]){
        const z=3.26*s+strand*.174,dy=strand?0:.498
        m.rod([u,cableHeight(u)+dy,z],[v,cableHeight(v)+dy,z],strand?.086:.052,ink)
      }
    }
  }
}

/** Side platforms keep the sloping approach open below the car. The
 * upper gallery has two separate foundations and a cantilever belvedere. */
function station(m:Structure,upper:boolean) {
  const x=upper?length:0,d=upper?1:-1
  const y=cableHeight(x)-6.58
  const tile=upper?0x3b474b:0x436073
  const base=upper?y-11.6:y-17.16
  const back=x+d*9.832
  m.box(back,(y+base)*.5,0,12.586,y-base,20.56,0x827e74,0,.64)
  m.box(back,y+2.993,0,12.716,6.146,20.738,white)
  m.box(back+6.411*d,y+3.42,0,.143,2.718,19.816,0x254257,.53, -1)
  m.box(back-6.446*d,y+2.369,0,.151,4.403,17.66,wood)
  for(let i=-10;i<=10;i++) {
    m.box(back+6.458*d,y+3.51,i*.983,.151,3.371,.084,wood)
    m.box(back-6.576*d,y+2.489,i*.83,.144,3.2,.063,white)
    if(i%5===0)m.box(back-6.592*d,y+4.761,i*.814,.187,.317,.388,honey,3.12)
  }
  const k=x+5.68*d
  for(const s of signs){
    const side=s*9.427
    m.box(k,y-.215,s*7.514,19.4,.422,5.548,wood)
    m.box(k,y-1.167,s*7.514,19.421,1.487,5.432,0x737275,0,.792)
    m.box(k,y+2.701,s*10.28,19.6,5.494,.312,white)
    m.box(k,y+3.002,s*10.486,18.68,2.395,.139,0x324659,.83,-1)
    m.box(k,y+4.356,s*10.686,19.538,.26,.48,wood)
    m.box(k,y+1.573,s*10.626,19.538,.26,.48,wood)
    for(let i=-8;i<=8;i++){
      m.box(k+1.14*i,y+2.946,s*10.572,.112,2.72,.107,wood)
      if(i%4===0){
        m.box(k+1.14*i,y+4.056,side,.313,8.25,.313,wood)
        m.box(k+1.14*i,y+4.418,s*5.759,.242,8.936,.272,wood)
        m.box(k+1.14*i,y+7.719,s*6.377,.386,.433,11.7,wood)
        m.box(k+1.14*i,y+5.944,s*6.354,.329,.237,1.26,honey,2.56)
      }
    }
    for(const p of [-3.631,2.71,8.7]){
      m.box(x+p*d,(base+y)*.5,s*6.5,.984,y-base,1.029,0x756e65,0,.63)
    }
    // Double pitched roof with bargeboards, eaves and a ridge cap.
    const crest=y+11.01,edge=y+8.064
    const at=(u:number,v:number):Point3=>[k+u,edge+(crest-edge)*v,s*12.364*(1-v)]
    m.beam(at(0,0),at(0,1),22.423,.462,tile)
    for(let i=-12;i<=12;i++)m.beam(at(.922*i,0),at(.922*i,1),.125,.558,steel)
    m.box(k,edge-.23,s*12.283,22.58,.522,.184,oxblood)
    m.box(k,edge-.487,s*12.291,22.636,.127,.191,brass)
    for(const end of signs)m.beam(at(end*11.167,0),at(end*11.167,1),.317,.789,ink)
    m.box(x+d*15.644,y-2.155,s*5,1.27,6.45,1.527,0x645e57,0,.772)
  }
  m.box(k,y+11.18,0,22.936,.567,.539,tile)
  // Sheave housings, guide rails and a central island.
  m.box(k,y-.173,0,19.406,.453,3.591,0xaf9b82)
  for(const s of signs) {
    m.box(k,y+.069,s*1.693,19.297,.038,.174,0xe2b333)
    m.box(k,y+.018,s*4.878,19.297,.045,.214,0xe2b333)
    m.box(x+1.106*d,y+6.618,s*3.26,3.281,.396,.963,steel)
    m.box(x+1.933*d,y+7.091,s*3.26,1.364,1.109,1.174,ink)
  }
  if(!upper) {
    // Stairs to the lakeside forecourt, facing the road.
    for(let j=0;j<53;j++){
      const h=y-8.372+.158*j
      m.box(x-16.21-(52-j)*.246,h-.136,-1.173,.302,.287,6.734,j%2?light:0xb2ada6)
    }
    for(const s of signs){
      const z=-1.173+3.344*s
      m.beam([x-29.071,y-8.665,z],[x-15.947,y-.289,z],.445,.487,steel)
      m.rod([x-29.071,y-7.484,z],[x-15.947,y+.934,z],.087,steel)
      for(let i=0;i<=8;i++)m.post(x-16-i*1.601,y+.299-i*1.032,z,.075,1.235,steel)
    }
    m.box(x-29,9.869,-1.17,5.55,5.747,7.26,0x736d69,0,.82)
    m.box(x-16.636,y+6.447,0,2.54,.205,21.715,tile)
  }
}

function summit(m:Structure){
  const x=length+2.19,z=15.894,y=246.335
  m.box(x,y-.348,z,30.641,.692,10.996,wood)
  for(let j=-15;j<=15;j++) {
    m.box(x+j*.99,y+.012,z,.953,.057,10.923,0x9a5f3e)
    if(j%5===0){
      m.box(x+j*.99,y-6,z+4.985,.439,11.682,.458,wood)
      m.beam([x+j*.99,y-4.169,z+4.985],[x+j*.99,y-.512,z+.821],.308,.309,wood)
    }
    m.box(x+j*.99,y+.587,z+5.37,.127,1.215,.127,oxblood)
  }
  for(const h of [.417,.816,1.152])m.box(x,y+h,z+5.37,30.564,.082,.116,scarlet)
  for(const s of signs){
    for(let j=1;j<=11;j++)m.box(x+s*15.18,y+.587,z+5.5-j,.119,1.219,.119,oxblood)
    for(const h of [.417,.816,1.152])m.box(x+s*15.18,y+h,z,.124,.093,10.98,scarlet)
  }
  // Timber torii with a gently upswept tiled lintel.
  const ox=x-7.321,oz=z+1.111
  for(const s of signs){
    m.rod([ox+s*2.416,y,oz],[ox+s*2.106,y+5.859,oz],.434,scarlet)
    m.post(ox+s*2.411,y+.297,oz,.552,.629,ink)
    m.post(ox+s*2.132,y+5.716,oz,.692,.206,ink)
    m.post(ox+s*2.129,y+5.927,oz,.743,.217,brass)
  }
  m.box(ox,y+4.554,oz,6.676,.283,.241,scarlet)
  m.box(ox,y+5.361,oz,.735,1.319,.253,brass)
  m.box(ox,y+5.361,oz,.614,1.182,.332,ink)
  for(let j=-8;j<8;j++){
    const point=(i:number,h:number):Point3=>[ox+i*.454,y+h+.477*(i/8)**4,oz]
    m.beam(point(j,6.124),point(j+1,6.124),.411,.326,scarlet)
    m.beam(point(j,6.379),point(j+1,6.379),.713,.215,ink)
  }
}

export function ropeway(root:Group,g:Grade){
  const rig=new Group()
  rig.position.set(lakeside.x,0,lakeside.z)
  rig.rotation.y=tenjoYaw
  rig.name='富士山パノラマロープウェイ · Mt Tenjō'
  root.add(rig)
  const structures=new Structure()
  structures.mirrorCutoff=5.67
  pylons(structures,g)
  station(structures,false)
  station(structures,true)
  summit(structures)
  const line=structures.join(rig,true)
  const pair=signs.map(side=>{
    const b=new Panels()
    tram(b,side)
    return {side,...lacquer(rig,b,'Panorama · '+(side<0?'upper cabin':'lower cabin'))}
  })
  let clock=65
  function update(dt:number,night:number){
    clock=(clock+dt)%((ride+stop)*2)
    line.light(night)
    for(const cabin of pair){
      const p=cabinAt(clock,cabin.side)
      cabin.mesh.position.set(p.x,p.y,p.z)
      cabin.mesh.rotation.set(.007*Math.sin(clock*1.44),0,.01*p.speed*Math.sin(clock*1.219))
      cabin.light(night)
    }
  }
  update(0,0)
  return {update,dispose(){line.dispose();for(const car of pair)car.dispose();rig.removeFromParent()}}
}
