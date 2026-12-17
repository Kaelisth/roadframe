import {
  BufferGeometry,CanvasTexture,Float32BufferAttribute,Mesh,MeshBasicMaterial,SRGBColorSpace,type Group,
} from 'three'
import { member } from './baySteel'
import { signs, type Structure } from './structure'
import { hazeOnPass } from './aerial'
import type { BayWay } from '../map/bayBridge'

// The wording describes real movements. The supports are composed along
// surveyed lanes, not a live source of closures or traffic regulations.
type Gantry=[number,BayWay,string,string,string?,string?]
const boards:Gantry[]=[
  [-88,'east','Oakland','EAST'],
  [360,'west','San Jose','SOUTH · US 101','Downtown','Fremont St'],
  [1068,'west','San Francisco','WEST'],
  [1577,'east','Oakland','EAST','Yerba Buena Is','Treasure Island'],
  [2396,'east','Berkeley','EAST','Treasure Is','Yerba Buena Is'],
  [2286,'west','San Francisco','WEST'],
  [3345,'west','San Francisco','WEST'],
  [3593,'east','Oakland','EAST'],
  [4420,'west','San Francisco','WEST','Treasure Is','Yerba Buena Is'],
  [4870,'east','Berkeley','EAST','Oakland','SOUTH · I-880'],
  [5480,'west','San Francisco','WEST'],
  [5925,'east','Sacramento','EAST','Oakland','SOUTH · I-880'],
]
function overhead(u:number,way:BayWay){
  const low=way==='east'&&u<2900
  return {width:low?7.87:8.77,height:low?1.49:2.96,middle:low?4.82:7.52,
    direction:way==='east'?1:-1,post:low?9.82:u>3650?11.68:9.16,low}
}

export function gantries(b:Structure,from:number,end:number) {
  for(const [u,way,,,second] of boards){
    if(u<from||u>=end)continue
    const {width,height,middle,direction,post,low}=overhead(u,way)
    const layout=second?[-1,1]:[0]
    const p=(x:number,h:number,d=0)=>member(u+d*direction,x*direction,h,way)
    b.fixture(()=>{
      for(const side of signs){
        if(!low){
          b.beam(p(side*post,.61),p(side*post,middle+.41),.39,.37,0x707b82,.2)
          b.beam(p(side*post,middle-2.61),p(side*(post-2.28),middle-.19),.23,.29,0x85999f,.19)
        }
        b.beam(p(-post,middle+side*.32),p(post,middle+side*.32),.3,.25,0x828f91,.18)
      }
    })
    for(let x=-post;x<post-1;x+=.88)b.beam(p(x,middle-.32),p(x+.72,middle+.32),.107,.128,0x485868,.17)
    for(const side of layout){
      const centre=(width*.5+.36)*side
      b.fixture(()=>b.beam(p(centre-width*.507,middle,-.37),p(centre+width*.507,middle,-.37),
        .22,height+.12,0x3b5050,.17))
      for(const x of [-.39,-.15,.15,.39]){
        const z=centre+x*width
        b.beam(p(z,middle-height*.5-.04,-.19),p(z,middle+height*.5+.04,-.19),.143,.123,0x819095,.19)
        b.beam(p(z,middle-height*.5,-.18),p(z,middle-height*.5,-1.05),.09,.095,0x586679,.13)
        b.beam(p(z-.31,middle-height*.5,-1.),p(z+.31,middle-height*.5,-1.),.27,.138,0x495055,.13)
        b.beam(p(z-.28,middle-height*.5+.056,-1.),p(z+.28,middle-height*.5+.056,-1.),.19,.067,0xe7f7ff,1.43)
      }
    }
  }
}

function plate(g:CanvasRenderingContext2D,name:string,qualifier:string,lower:boolean){
  const ink='#f7f5e2'
  const fade=g.createLinearGradient(0,0,0,160)
  fade.addColorStop(0,'#075046')
  fade.addColorStop(1,'#137457')
  g.fillStyle=fade;g.fillRect(0,0,512,160)
  g.lineWidth=4;g.strokeStyle=ink
  g.beginPath();g.roundRect(6,6,500,148,12);g.stroke()
  g.textAlign='center';g.textBaseline='middle'
  if(!qualifier.includes('US 101')&&!lower){
    g.save()
    g.translate(74,80)
    g.beginPath()
    g.moveTo(-40,-42)
    g.quadraticCurveTo(-14,-34,0,-46)
    g.quadraticCurveTo(14,-34,40,-42)
    g.bezierCurveTo(53,24,22,40,0,48)
    g.bezierCurveTo(-22,40,-53,24,-40,-42)
    g.fillStyle='#184d94';g.fill()
    g.strokeStyle='#f9f7eb';g.lineWidth=3;g.stroke()
    g.clip()
    g.fillStyle='#ae3940';g.fillRect(-50,-50,100,35)
    g.fillStyle=ink
    g.font='bold 10px Arial';g.fillText('INTERSTATE',0,-26)
    g.font='bold 41px Arial';g.fillText('80',0,9)
    g.restore()
  }
  const centre=lower?253:qualifier.includes('US 101')?244:303
  const width=lower?415:qualifier.includes('US 101')?422:341
  g.fillStyle=ink
  g.font='bold 29px Arial';g.fillText(qualifier,centre,36,width)
  g.font=lower?'bold 48px Arial':'600 45px Arial'
  g.fillText(name,centre,87,width)
  for(const x of [centre-86,centre+86]){
    g.fillRect(x-4,116,8,17)
    g.beginPath();g.moveTo(x-14,127);g.lineTo(x,143);g.lineTo(x+14,127);g.closePath();g.fill()
  }
}

export function signFaces(root:Group) {
  const canvas=document.createElement('canvas')
  canvas.width=2048;canvas.height=960
  const g=canvas.getContext('2d',{alpha:false})!
  const p:number[]=[],uv:number[]=[],ix:number[]=[]
  let panel=0
  for(const [u,way,name,info,second,detail] of boards){
    const {width,height,middle,direction}=overhead(u,way)
    const add=(side:number,title:string,sub:string)=>{
      const row=panel>>2,col=panel%4,x=width*.5
      g.save();g.translate(col*512,row*160)
      plate(g,title,sub,side>0)
      g.restore()
      const anchor=p.length/3
      const vertex=(j:number,k:number)=>{
        p.push(...member(u-direction*(way==='east'&&u<2900?.54:.58),
          direction*((x+.36)*side+(2*j-1)*x),middle+height*(k-.5),way))
        uv.push((col+.002+.996*j)/4,1-(row+.004+.992*(1-k))/6)
      }
      vertex(0,0);vertex(1,0);vertex(1,1);vertex(0,1)
      ix.push(anchor,anchor+1,anchor+2,anchor,anchor+2,anchor+3)
      panel++
    }
    add(second?-1:0,name,info)
    if(second)add(1,second,detail!)
  }
  const map=new CanvasTexture(canvas)
  map.name='I-80 · overhead lettering'
  map.colorSpace=SRGBColorSpace
  map.anisotropy=4
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(p,3))
  geo.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geo.setIndex(ix)
  const mat=new MeshBasicMaterial({map})
  mat.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',hazeOnPass('.38'))
  }
  const mesh=new Mesh(geo,mat)
  mesh.name='Bay Bridge · directions'
  root.add(mesh)
  return {
    light(night:number){mat.color.setScalar(1.03-.29*night)},
    dispose(){mesh.removeFromParent();map.dispose();geo.dispose();mat.dispose()},
  }
}
