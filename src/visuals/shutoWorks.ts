import { LocalFrame } from '../core/geo'
import { Grade } from '../map/grade'
import { shutoHeight } from '../map/shuto'
import { roadSurfaceY } from '../map/roadSurface'
import type { Crossing } from '../map/eastRiver'
import table from '../data/atlas/shuto.json'
import { signs,type Structure } from './structure'
import {
  BufferGeometry,CanvasTexture,Color,Float32BufferAttribute,Mesh,MeshBasicMaterial,
  SRGBColorSpace,type Group,
} from 'three'

const teal=0x4d726c,ink=0x293537,metal=0x82908d,silver=0xc6c8be
const cement=0xa3a9a3,amber=0xf2b655,oyster=0xfff5d9
const portals=[6,12,17,23,28,33]
const equipment=[3,15,21,30,35]
const axis:Crossing={offset:0,east:1,south:0,transverse:0,bias:roadSurfaceY('motorway',3),shuto:'main',valley:true}
const level=(x:number,z:number)=>shutoHeight(axis,x,z,true)+axis.bias!

/** In the local section, u follows the road towards Aoyama and v points
 * to the river side. Do not tilt an entire portal with the hillside. */
export function sections(){
  const ground=Grade.at(new LocalFrame(),true)!
  return table.supports.map(([x,z,yaw,span,...posts])=>{
    const dx=Math.sin(yaw),dz=Math.cos(yaw)
    const outer=span*.5+3.88
    const top=Math.min(...[-outer,0,outer].map(v=>level(x+v*dx,z+v*dz)))-1.17
    const left=Math.min(-outer,...posts)-.95,right=Math.max(outer,...posts)+.95
    return {x,z,yaw,left,right,top,posts:posts.map(v=>{
      const u=x+v*dx,w=z+v*dz
      return {v,x:u,z:w,base:ground.elevation(u,w)}
    })}
  })
}

function piers(s:Structure){
  for(const {x,z,yaw,top,left,right,posts} of sections()){
    const center=(left+right)*.5,w=right-left
    const wide=w>24,height=wide?1.51:1.14
    s.site(x,z,yaw,()=>{
      s.box(0,top-height*.5,center,1.78,height,w,teal)
      for(const d of [0,-height])s.box(0,top+d,center,2.06,.142,w+.08,metal)
      const ribs=Math.ceil(w/2.09)
      for(let j=0;j<=ribs;j++){
        const v=left+.07+(w-.14)*(j/ribs)
        s.box(0,top-height*.5,v,2.03,height,.108,0x638983)
      }
      for(const {v,base} of posts){
        const h=top-height-base
        if(h<1)continue
        s.post(0,base+h*.5-.39,v,1.66,h+1.03,cement)
        s.post(0,base+.63,v,2.04,1.01,0x657474)
        s.post(0,base+1.17,v,1.82,.18,amber)
        s.post(0,base+h-.15,v,1.96,.57,teal)
        s.box(0,base+h-.04,v,1.97,.3,2.53,metal)
        for(const sign of signs){
          if(v+sign*2.5>right||v+sign*2.5<left)continue
          s.beam([0,base+h-1.26,v+sign*.37],[0,base+h+.23,v+sign*2.72],.69,1.42,teal)
        }
      }
      for(let i=-2;i<=2;i++){
        const v=i*3.25
        s.box(0,top+.112,v,1.44,.32,1.52,ink)
        if(i%2){
          s.box(0,top-height-.124,v,1.23,.153,.591,ink)
          s.box(0,top-height-.227,v,1.105,.058,.483,oyster,1.6)
        }
      }
    })
  }
}

function portal(s:Structure,i:number,road:number,top:number){
  const electronic=equipment.includes(i)
  const h=top+(electronic?6.74:7.31)
  for(const sign of signs){
    const k=sign*road
    for(const u of [-.33,.33]){
      s.post(u,h-.77,k,.156,1.93,metal)
      s.rod([u,h-.77,road],[u,h-.77,-road],.176,metal)
      s.rod([u,h+.073,road],[u,h+.073,-road],.167,metal)
    }
    s.post(0,(h+top)/2,k,.312,h-top,silver)
    s.post(0,top+1.03,k,.49,.94,ink)
    s.box(0,h-.41,k,1.07,1.09,.23,teal)
    const v=sign*(road-4.02-(i===35?3.5:0))
    const w=electronic?5.62:6.61,height=electronic?1.17:2.32
    s.box(sign*.498,h-.17,v,.153,height,w,0x39524f)
    s.box(sign*.48,h-.17-height*.5,v,1.38,.086,w+.62,metal)
    for(let k=-2;k<=2;k++){
      s.box(sign*.375,h-.17,v+k*1.461,.12,height+.116,.073,metal)
      s.box(sign*1.08,h-.067-height*.5,v+k*1.461,.161,.103,.51,metal)
      if(!electronic)s.box(sign*1.08,h-.012-height*.5,v+k*1.461,.172,.044,.441,oyster,.97)
    }
  }
  for(let j=0;j<16;j++){
    const v=road*(j/8-1)
    s.rod([.308,h-(j%2?.77:0),v],[.308,h-(j%2?0:.77),v+road*.125],.074,silver)
    s.box(0,h+.092,v,.832,.092,.092,teal)
  }
}

// Shibuya entrance on the uphill ramp. Rotate the canopy by the bearing
// of the five surveyed ramp sections, leaving a single open ETC lane.
const toll={x:-509.72,z:429.82,yaw:.654}
const ramp:Crossing={...axis,shuto:'sangen-in'}
const entrance=(u:number,v:number)=>shutoHeight(ramp,
  toll.x+Math.cos(toll.yaw)*u+Math.sin(toll.yaw)*v,
  toll.z-Math.sin(toll.yaw)*u+Math.cos(toll.yaw)*v,true)+ramp.bias!
const canopy=entrance(0,0)+6.18
function entranceGate(s:Structure) {
  s.site(toll.x,toll.z,toll.yaw,()=>{
    const y=canopy
    s.box(0,y,1.63,15.27,.52,11.23,teal)
    s.box(0,y+.298,1.63,15.39,.128,11.37,silver)
    s.box(0,y-.313,1.63,15.19,.12,11.16,cement)
    for(const side of signs){
      s.box(side*7.657,y-.096,1.63,.065,.111,11.25,oyster,.74)
      s.box(0,y-.096,1.63+side*5.645,15.3,.111,.068,oyster,.74)
    }
    for(let k=-6;k<7;k+=3){
      s.box(k,y-.41,1.62,.124,.161,10.95,metal)
      for(const sign of signs)s.box(k,y-.49,sign*1.55,.36,.156,1.2,oyster,2.21)
    }
    for(const v of [-3.03,2.91,6.44]){
      for(const u of [-5.42,4.91]){
        const bottom=entrance(u,v)-.39,h=y-.26-bottom
        s.box(u,bottom+h*.5,v,.432,h,.426,silver)
        s.box(u,bottom+.66,v,.59,1.48,.59,ink)
        s.box(u,y-1.185,v,.713,2.04,.717,metal)
        for(let k=0;k<3;k++)s.box(u,bottom+.742+k*.21,v,.602,.118,.601,amber)
      }
      for(let k=0;k<9;k++){
        const u=k*1.56-6.24
        s.box(u,entrance(u,v)-.14,v,1.57,.62,v>4?1.86:1.46,cement)
      }
    }
    const base=entrance(0,4)
    s.box(0,base-.42,4.632,14.62,1.11,4.56,cement)
    s.box(.52,base+.62,4.686,5.64,1.19,3.89,teal)
    s.box(.52,base+1.92,4.686,5.49,1.58,3.76,0x254253)
    for(const level of [1.195,2.57])s.box(.52,base+level,4.69,5.72,.11,3.92,silver)
    s.box(.52,base+2.787,4.69,6.08,.312,4.31,metal)
    for(let k=-2;k<=3;k++)s.box(k,base+1.87,2.798,.076,1.36,.094,metal)
    s.box(-7.12,y+.919,0,.325,1.21,4.85,ink)
    for(const sign of signs){
      s.post(-6.94,y+.41,sign*1.76,.113,.73,metal)
      s.box(-7.33,y+.897,sign*1.971,.131,.54,.56,0x40ff95,2.23)
      s.box(-4.627,y-.644,sign*1.236,.571,.767,.384,ink)
      s.box(-4.951,y-.762,sign*1.236,.17,.249,.213,0x393240)
      s.post(-6.55,entrance(-6.55,sign*2.61)+1.146,sign*2.61,.181,2.28,silver)
      s.box(-6.55,entrance(-6.55,sign*2.61)+2.16,sign*2.61,.49,.75,.51,ink)
      s.box(-6.809,entrance(-6.55,sign*2.61)+2.255,sign*2.61,.094,.226,.226,0x45ff91,1.78)
    }
  })
}

export function expressWorks(s:Structure){
  piers(s)
  entranceGate(s)
  table.frames.forEach(([x,z,yaw,w],i)=>{
    const y=level(x,z)
    s.site(x,z,yaw,()=>{
      if(equipment.includes(i)||portals.includes(i))portal(s,i,w*.5+4.07+(i===35?3.5:0),y)
      // Avoid lighting masts in the gaps where the merge lanes open.
      if(i===6||i===11||i===13||i===14||i>=31)return
      for(const sign of signs){
        const v=sign*(w*.5+3.95)
        s.fixture(()=>{
          s.post(0,y+4.48,v,.119,8.74,metal)
          s.rod([0,y+8.77,v],[0,y+9.37,v-sign*.54],.096,metal)
          s.rod([0,y+9.37,v-sign*.54],[0,y+9.44,v-sign*1.94],.078,silver)
          s.box(0,y+9.478,v-sign*2.29,.442,.173,1.21,ink)
          s.box(0,y+9.354,v-sign*2.29,.39,.095,1.14,oyster,3.7)
        })
      }
    })
  })
}

const panels=[
  ['渋谷　 霞が関','Shibuya    Kasumigaseki','3'],
  ['用賀　 東名','Yōga       Tōmei Expwy','E1'],
  ['六本木　 都心環状','Roppongi       Inner Circular','C1'],
  ['渋谷　 三軒茶屋','Shibuya     Sangenjaya','3'],
] as const

/** Original lettering, no downloaded sign photography. Reuse one
 * texture for both directions, including the amber dot-matrix boards. */
export function routeSigns(root:Group){
  const canvas=document.createElement('canvas')
  canvas.width=1024
  canvas.height=592
  const g=canvas.getContext('2d',{alpha:false})!
  const text=(s:string,x:number,y:number,size:number,width:number,tint='#fcfff8')=>{
    g.font=`700 ${size}px "Hiragino Sans","Noto Sans JP",sans-serif`
    g.textAlign='center';g.textBaseline='middle'
    g.fillStyle=tint
    g.fillText(s,x,y,width)
  }
  panels.forEach(([japanese,roman,code],i)=>{
    g.save()
    g.translate((i%2)*512,Math.floor(i/2)*184)
    g.fillStyle='#087055';g.fillRect(0,0,512,184)
    g.strokeStyle='#e5f7e6';g.lineWidth=3
    g.beginPath();g.roundRect(7,7,498,170,7);g.stroke()
    g.lineWidth=6
    g.beginPath();g.arc(66,73,36,0,Math.PI*2);g.stroke()
    text(code,65,75,36,56)
    text(japanese,300,54,48,355)
    text(roman,301,101,23,347)
    for(const x of [117,394]){
      g.fillStyle='#e4f0e8'
      g.fillRect(x-6,134,12,20)
      g.beginPath();g.moveTo(x-17,146);g.lineTo(x,166);g.lineTo(x+17,146);g.fill()
    }
    text('首 都 高',256,148,24,177)
    g.restore()
  })
  for(let k=0;k<2;k++){
    const y=368+k*112
    g.fillStyle='#121d20';g.fillRect(0,y,512,112)
    text(k?'合流注意　車間確保':'安全運転　速度注意',256,y+57,47,470,'#ff9e29')
    g.fillStyle='#151716'
    for(let x=5;x<510;x+=4)g.fillRect(x,y,1,112)
    for(let j=0;j<111;j+=4)g.fillRect(5,y+j,502,1)
  }

  g.fillStyle='#653899';g.fillRect(512,368,512,224)
  g.fillStyle='#723fa9';g.fillRect(512,368,512,104)
  text('ETC 専用',768,434,98,462)
  text('渋谷入口　 Shibuya',768,532,47,458)
  const positions:number[]=[],uv:number[]=[],index=[0,1,2,0,2,3]
  for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
    const u=-7.292,v=(a-.5)*3.176,c=Math.cos(toll.yaw),s=Math.sin(toll.yaw)
    positions.push(toll.x+c*u+s*v,canopy+.925+(b-.5)*1.19,toll.z-s*u+c*v)
    uv.push((515+506*a)/1024,(3+218*b)/592)
  }
  for(const i of [...portals,...equipment]){
    const [x,z,yaw,w]=table.frames[i],electronic=equipment.includes(i)
    const y=level(x,z)+(electronic?6.74:7.31)-.17
    const c=Math.cos(yaw),s=Math.sin(yaw)
    for(const sign of signs){
      const id=(sign>0?1:0)+((sign>0?x> -250:x>30)?2:0)
      const col=electronic?0:(id%2)*512
      const row=electronic?368+(sign>0?112:0):Math.floor(id/2)*184
      const height=electronic?112:184
      const base=positions.length/3
      for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
        const u=sign*.59,v=sign*(w*.5+.05-(a-.5)*(electronic?5.58:6.56))
        positions.push(x+c*u+s*v,y+(b-.5)*(electronic?1.14:2.29),z-s*u+c*v)
        uv.push((col+3+a*506)/1024,1-(row+3+(1-b)*(height-6))/592)
      }
      index.push(base,base+1,base+2,base,base+2,base+3)
    }
  }
  const film=new CanvasTexture(canvas)
  film.colorSpace=SRGBColorSpace
  film.anisotropy=4
  film.name='Route 3 · bilingual gantry lettering'
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3))
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geometry.setIndex(index)
  const material=new MeshBasicMaterial({map:film,color:new Color(1,1,1)})
  const mesh=new Mesh(geometry,material)
  mesh.name='Route 3 · overhead safety boards'
  root.add(mesh)
  return {
    update(night:number){material.color.setScalar(.99+.54*night)},
    dispose(){mesh.removeFromParent();geometry.dispose();material.dispose();film.dispose()},
  }
}
