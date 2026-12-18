import { CanvasTexture,SRGBColorSpace } from 'three'
import { trails } from '../../map/eldhusoya'
import { fv64 } from '../../map/fv64'
import { signs } from '../../data/norway/fixtures.json'
import type { Point,Sheets } from '../harbour/fabric'
import type { Structure } from '../structure'

type Plate=typeof signs[number]
const templates:Plate[]=[]
const keys=new Map<string,number>()
for(const sign of signs) {
  const k=[sign.code,sign.colour,sign.text,sign.icons].join('|')
  if(!keys.has(k)){keys.set(k,templates.length);templates.push(sign)}
}
function symbol(p:Plate){return keys.get([p.code,p.colour,p.text,p.icons].join('|'))!}
const diameter=.747
function spec(p:Plate){
  const {code:c}=p
  const width=Math.max(1.41,Math.min(3.04,.638+p.text.length*.099+p.icons.length*.201))
  if(['362.60','364.60','522','404.1'].includes(c))return [diameter,diameter,32]
  if(c==='206')return [.899,.899,4]
  if(c==='202')return [.89,.801,3]
  if(c==='806')return [1.13,.393,0]
  if(c==='512'||c==='723.31')return [.719,.767,0]
  if(c==='560')return [.983,1.011,0]
  if(c==='713.H'||c==='713.V')return [width,.477,5]
  return [width,c==='701.1'?.841:c==='600'?.77:.592,0]
}

/** Laminate, aluminium box section, separate posts and edge extrusion.
 * Lettering is shared across duplicate signs, even when they face opposite
 * directions. Silhouettes remain geometric at grazing angles and shadows. */
function one(sheet:Sheets,p:Plate,y:number,x:number,z:number,tx:number,tz:number){
  const [w,h,n]=spec(p),id=symbol(p)
  const normal:Point=[tx,0,tz]
  function pt(u:number,v:number,d:number):Point{
    return [x+tz*w*u+tx*d,y+h*v,z-tx*w*u+tz*d]
  }
  const contour:[number,number][]=[]
  if(n===3)contour.push([-.5,.5],[.5,.5],[0,-.5])
  else if(n===5){
    const sign=p.code.endsWith('H')?1:-1
    contour.push([-.5*sign,.5],[.356*sign,.5],[.5*sign,0],[.356*sign,-.5],[-.5*sign,-.5])
  }else if(n){
    for(let j=0;j<n;j++){
      const v=Math.PI*2*j/n
      contour.push([.5*Math.sin(v),.5*Math.cos(v)])
    }
  }else{
    const edge=.036/w,b=.036/h
    contour.push([-.5+edge,.5],[.5-edge,.5],[.5,.5-b],[.5,-.5+b],
      [.5-edge,-.5],[-.5+edge,-.5],[-.5,-.5+b],[-.5,.5-b])
  }
  const steel=0x87909b
  for(const front of [true,false]){
    const depth=front?.108:.057
    const j=sheet.vertices
    const face:Point=front?normal:[-tx,0,-tz]
    function add(a:number,b:number){
      sheet.point(pt(a,b,depth),face,front?0xffffff:steel,.5+a,.5-b,front?10:4,id)
    }
    add(0,0)
    for(const [u,v] of contour)add(u,v)
    for(let k=1;k<=contour.length;k++){
      const next=k%contour.length+1
      const reverse=front!==(n===5&&p.code.endsWith('V'))
      sheet.index(j);sheet.index(j+(reverse?next:k));sheet.index(j+(reverse?k:next))
    }
  }
  for(let k=0;k<contour.length;k++){
    const a=contour[k],b=contour[(k+1)%contour.length]
    sheet.quad(pt(...a,.057),pt(...a,.108),pt(...b,.108),pt(...b,.057),steel,4)
  }
}

export function roadSigns(sheet:Sheets,fit:Structure){
  const byPost=new Map<string,Plate[]>()
  for(const plate of signs){
    if(plate.code==='U999')continue
    const key=[plate.s,Math.sign(plate.offset),plate.face].join('/')
    const stack=byPost.get(key)??[]
    stack.push(plate)
    byPost.set(key,stack)
  }
  const fixed=new Set<string>()
  for(const plates of byPost.values()){
    const p=plates[0],row=fv64().at(p.s,p.offset)
    const rise=plates.reduce((s,a)=>s+spec(a)[1]+.048,0),height=1.37+rise
    const wide=plates.some(a=>spec(a)[0]>1.94)
    const face=Math.sign(p.face),along=Math.abs(p.face)===1
    const tx=face*(along?-row.tx:row.tz),tz=face*(along?-row.tz:-row.tx)
    const x=row.x,z=row.z
    const key=p.s+' '+p.offset
    if(!fixed.has(key)){
      fixed.add(key)
      for(const shift of (wide?[-.583,.583]:[0])){
        const a=x+tz*shift,b=z-tx*shift
        fit.post(a,row.y+height*.5-1.206,b,.092,height+2.11,0x8d969d)
        fit.post(a,row.y-.157,b,.193,.412,0x999697)
      }
    }
    let y=row.y+height
    for(const item of plates.sort((a,b)=>a.code.localeCompare(b.code))){
      const [w,h]=spec(item)
      y-=h*.5
      one(sheet,item,y,x,z,tx,tz)
      if(!along||wide)fit.box(x,y,z,w*.776,.049,.087,0x828890,0,0,Math.atan2(tx,tz))
      y-=h*.5+.048
    }
  }
}

function printSign(ctx:CanvasRenderingContext2D,item:Plate){
  const {text,code,colour,icons}=item
  const limit=code==='362.60',release=code==='364.60'
  const brown=colour==='Brun'||code==='723.31'
  const inverse=brown||colour==='Blå'||code==='522'||code==='512'||code==='600'
  const ink=inverse?'#fffdf7':'#11161b'
  const background=brown?'#874629':inverse?'#1554a0':colour==='Gul'?'#ffc620':'#f8f6ed'
  const circle=(r:number,paint:string)=>{
    ctx.beginPath();ctx.arc(0,0,r,0,Math.PI*2);ctx.fillStyle=paint;ctx.fill()
  }
  function polygon(p:number[],colour:string){
    ctx.beginPath()
    for(let i=0;i<p.length;i+=2)ctx.lineTo(p[i],p[i+1])
    ctx.closePath()
    ctx.fillStyle=colour;ctx.fill()
  }
  function word(label:string,x:number,y:number,font:number,width:number,tint=ink){
    ctx.fillStyle=tint
    ctx.font='bold '+font+'px Arial, sans-serif'
    ctx.fillText(label,x,y,width)
  }
  ctx.fillStyle=background
  ctx.fillRect(-132,-68,264,136)
  if(limit||release){
    ctx.scale(2,1)
    if(limit){circle(67,'#d21a20');circle(50,'#fcf8eb')}
    word('60',0,4,60,91,release?'#666c70':ink)
    if(release){
      ctx.rotate(.74)
      ctx.fillStyle='#1e2528'
      for(let i=-2;i<=2;i++)ctx.fillRect(i*8-2,-80,4,160)
    }
  }else if(code==='202'){
    ctx.fillStyle='#cc1d21'
    ctx.fillRect(-132,-68,264,136)
    polygon([-81,-45,81,-45,0,34],'#fffff6')
  }else if(code==='206'){
    polygon([0,-62,122,0,0,62,-122,0],ink)
    polygon([0,-59,116,0,0,59,-116,0],'#fff')
    polygon([0,-48,96,0,0,48,-96,0],'#f4b605')
  }else if(code==='723.31'){
    polygon([-97,45,-45,-35,28,6,89,-46,58,51],'#eeeadd')
    word('N',-12,-16,47,80,'#fefbf2')
  }else if(code==='512'){
    ctx.fillStyle='#f4f0e8';ctx.fillRect(-98,-50,196,100)
    ctx.fillStyle='#152326';ctx.fillRect(-85,-24,170,48)
    ctx.fillStyle='#f4f4f0'
    for(let i=-3;i<=3;i++)ctx.fillRect(i*22-8,-19,17,21)
  }else {
    const arrow=code==='713.H'?1:code==='713.V'?-1:0
    const badge=icons.includes('723.31')
    const name=text.replace(/[¤]/g,'').replace(/723\.31/g,'').trim()||
      (badge?'Atlanterhavsvegen':icons.includes('614')?'P   WC':icons.includes('552')?'P':code==='522'?'Sykkel':
        icons.includes('640.10')?'Fiskeplass':code==='560'?'i':'64')
    if(!arrow){
      ctx.strokeStyle=ink
      ctx.lineWidth=3.3
      ctx.strokeRect(-123,-59,246,118)
    }else{
      ctx.save()
      ctx.scale(arrow,1)
      polygon([73,-28,110,0,73,28,79,6,48,6,48,-6,79,-6],ink)
      ctx.restore()
    }
    const [,h]=spec(item)
    const title=(name.length>10?.398:.537)/h
    word(name,-32*arrow,3,Math.min(92,95*title),arrow?161:220)
  }
}

export function plateTexture(){
  const image=document.createElement('canvas')
  image.width=2048;image.height=1280
  const ctx=image.getContext('2d')!
  ctx.textAlign='center'
  ctx.textBaseline='middle'
  for(let i=0;i<templates.length;i++){
    ctx.save()
    ctx.translate((i%8)*256+128,Math.floor(i/8)*128+64)
    ctx.beginPath();ctx.rect(-128,-64,256,128);ctx.clip()
    printSign(ctx,templates[i])
    ctx.restore()
  }
  if(templates.length>72)throw Error('Route atlas overflow')
  for(let i=0;i<3;i++){
    ctx.save()
    ctx.translate(256*i,9*128)
    ctx.fillStyle=i===2?'#352d26':'#152f38'
    ctx.fillRect(0,0,256,128)
    ctx.fillStyle='#e3b581'
    ctx.font='700 12px sans-serif'
    ctx.fillText(i===2?'6 3 °  N   /   0 7 °  E':'FV64     /     ATLANTERHAVSVEGEN',128,16)
    ctx.fillStyle='#f0f2ea'
    if(i===0){
      ctx.save()
      ctx.translate(123,71)
      ctx.scale(.72,.38)
      ctx.beginPath()
      for(const p of trails()[0].nodes)ctx.lineTo(p.x-175,p.z+130)
      ctx.closePath()
      ctx.fillStyle='#44705c'
      ctx.fill()
      ctx.strokeStyle='#efd88a'
      ctx.lineWidth=4.3
      ctx.stroke()
      ctx.restore()
      ctx.fillStyle='#f0f2ea'
      ctx.font='600 12px sans-serif'
      ctx.fillText('SVEVESTIEN   ·   0.7 KM',128,119)
    }else{
      ctx.font=i===2?'700 53px sans-serif':'bold 26px sans-serif'
      ctx.fillText(i===2?'ELDHUSØYA':'HUSTADVIKA',128,61,222)
      ctx.fillStyle='#ebbd84'
      ctx.font='500 14px sans-serif'
      ctx.fillText(i===2?'S E R V I C E':'Norskehavet    ·    63° N',128,98)
    }
    ctx.restore()
  }
  const tex=new CanvasTexture(image)
  tex.flipY=false
  tex.colorSpace=SRGBColorSpace
  tex.anisotropy=4
  tex.name='FV64 · route lettering'
  return tex
}
