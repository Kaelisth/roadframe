import {
  BufferGeometry, CanvasTexture, Float32BufferAttribute, Mesh, MeshLambertMaterial,
  SRGBColorSpace,type Group,
} from 'three'
import { bends } from '../game/roadTrips'
import type { Grade } from '../map/grade'
import { atMile, type Habitat, type Route, type VergePoint } from '../map/habitat'
import { bendMirrors } from './bendMirrors'
import { Structure } from './structure'
import { mountainHaze } from './aerial'

export function alignment(sheet:Habitat,point:{x:number;z:number}) {
  let best=64**2,match:{line:Route;d:number;side:number}|undefined
  for(const line of sheet.roads) {
    if(!line.main || (sheet.id==='iroha' && line.oneWay!==1))continue
    for(const s of line.spans) {
      const x=point.x-s.x,z=point.z-s.z
      const t=Math.max(0,Math.min(s.length,x*s.dx+z*s.dz))
      const gap=(x-t*s.dx)**2+(z-t*s.dz)**2
      if(gap<best) {
        best=gap
        match={line,d:s.start+t,side:z*s.dx-x*s.dz}
      }
    }
  }
  return match
}

/** The extracted signs are only references. Reproject each support onto a
 * buildable shoulder (including the clearance to any neighbouring arm). */
export function bendSigns(sheet:Habitat) {
  return bends.map(b=>{
    const {line,d,side}=alignment(sheet,b)!
    const a=atMile(line,d-16),c=atMile(line,d+14)
    const right=a.dx*c.dz-a.dz*c.dx>0
    let best=-Infinity,mile=d,outward=0
    for(const offset of [0,-3,3,-6,6,-9])for(const sign of [1,-1]){
      const pin=atMile(line,d+offset,sign*(line.half+1.06))
      const room=sheet.margin(pin.x,pin.z)
      const cost=Math.min(.92,room)*12-Math.abs(offset)*.42+(sign*side>0?2:0)
      if(cost>best){
        best=cost;mile=d+offset;outward=sign
      }
    }
    const pin=atMile(line,mile,outward*(line.half+1.06))
    return {b,line,mile,outward,right,pin:{...pin,dx:a.dx,dz:a.dz}}
  })
}

const col=6,w=320,h=180
function signAtlas(desert=false,alpine=false){
  const rows=alpine?2:desert?1:6
  const canvas=document.createElement('canvas')
  canvas.width=w*col
  canvas.height=h*rows
  const g=canvas.getContext('2d',{alpha:false})!
  const letters=(text:string,x:number,y:number,size:number,color='#fff',limit=306)=>{
    g.fillStyle=color;g.textAlign='center';g.textBaseline='middle'
    g.font='bold '+size+'px "Inter Variable","Noto Sans CJK JP","Yu Gothic",sans-serif'
    g.fillText(text,x,y,limit)
  }
  for(let i=0;i<col*rows;i++){
    g.save()
    g.translate(i%col*w,Math.floor(i/col)*h)
    g.fillStyle='#edf0de'
    g.fillRect(0,0,w,h)
    if(alpine){
      const blue='#13428b',paper='#fffae9',ink='#12161c'
      g.fillStyle=paper;g.fillRect(0,0,w,h)
      if(i<4){
        g.fillStyle=blue;g.fillRect(4,5,w-8,h-10)
        letters(['Gletsch','Furkapass','Belvédère','Tiefenbach'][i],160,64,72,paper,275)
        letters(['1757 m','2436 m','Rhonegletscher','2106 m'][i],160,131,44,paper,258)
      }else if(i===4){
        g.fillStyle=blue;g.fillRect(8,8,304,164)
        letters('19',160,94,145,paper)
      }else if(i===5||i===6){
        g.fillStyle=ink
        for(let n=0;n<2;n++){
          g.save()
          if(i===6){g.translate(w,0);g.scale(-1,1)}
          g.translate(154*n+9,0)
          g.beginPath()
          for(const [x,y] of [[0,0],[68,0],[142,90],[68,180],[0,180],[75,90]])g.lineTo(x,y)
          g.fill();g.restore()
        }
      }else if(i===7){
        g.fillStyle='#d73923';g.fillRect(0,0,w,h)
        g.fillStyle=paper;g.fillRect(150,18,20,145);g.fillRect(96,78,128,23)
      }else if(i===8){
        g.fillStyle=blue;g.fillRect(4,5,w-8,h-10)
        letters('P',160,101,152,paper)
      }else if(i===9){
        g.fillStyle=blue;g.fillRect(4,5,w-8,h-10)
        letters('Furka     ↑',160,50,63,paper,273)
        letters('Andermatt',160,129,56,paper,279)
      }else {
        g.fillStyle=ink;g.fillRect(4,4,w-8,h-8)
        g.fillStyle=paper;g.fillRect(11,11,w-22,h-22)
        letters(i===10?'VALAIS':'URI',160,95,92,ink,264)
      }
    }else if(desert){
      // Reserve just one row in the atlas for the desert route.
      const ink='#141614',white='#f9f6ee'
      if(i===0){
        g.fillStyle=ink;g.fillRect(0,0,w,h)
        g.save();g.scale(1.76,1)
        g.beginPath();g.moveTo(90,5)
        g.quadraticCurveTo(118,23,151,7);g.lineTo(175,38)
        g.bezierCurveTo(151,67,196,137,130,150);g.quadraticCurveTo(96,156,90,172)
        g.quadraticCurveTo(84,156,50,150);g.bezierCurveTo(-16,137,29,67,5,38)
        g.lineTo(29,7);g.quadraticCurveTo(62,23,90,5);g.fillStyle=white;g.fill()
        letters('163',90,90,82,ink,146);g.restore()
      }else if(i===1){
        g.strokeStyle=ink;g.lineWidth=5;g.strokeRect(8,6,304,168)
        letters('SPEED',160,31,36,ink,274)
        letters('LIMIT',160,66,37,ink,270)
        letters('65',160,123,93,ink,278)
      }else if(i===2){
        g.fillStyle='#65351c';g.fillRect(6,5,w-12,h-10)
        letters('MONUMENT',160,46,55,white,282)
        letters('VALLEY',160,103,54,white)
        letters('SCENIC BYWAY',160,151,25,white)
      }else if(i===3){
        g.fillStyle='#156650';g.fillRect(5,4,w-10,h-8)
        letters('NORTH',160,90,119,white,269)
      }else if(i===4){
        g.fillStyle='#156650';g.fillRect(5,4,w-10,h-8)
        letters('SOUTH',160,90,119,white,269)
      }else if(i===5){
        g.fillStyle='#156650';g.fillRect(6,6,w-12,h-12)
        letters('MILE',160,48,53,white,267)
        letters('13',160,116,88,white,250)
      }
    }else if(i<bends.length){
      const b=bends[i]
      g.fillStyle='#184c79'
      g.fillRect(5,5,310,170)
      g.fillStyle='#337f60';g.fillRect(5,5,310,46)
      letters('第一いろは坂',160,28,31)
      g.fillStyle='#fff'
      g.beginPath();g.arc(74,113,54,0,Math.PI*2);g.fill()
      letters(b.label,74,107,82,'#16436f')
      letters(String(b.number),215,103,93,'#fffac7')
      letters('I R O H A Z A K A',218,154,19)
    }else if(i===28||i===29){
      g.fillStyle='#ffbf26';g.fillRect(0,0,w,h)
      g.fillStyle='#191819'
      if(i===29){g.translate(w,0);g.scale(-1,1)}
      g.beginPath();g.moveTo(257,-20);g.lineTo(92,90);g.lineTo(257,200)
      g.lineTo(135,200);g.lineTo(-32,90);g.lineTo(135,-20);g.closePath();g.fill()
    }else if(i===30){
      g.fillStyle='#233731'
      g.fillRect(0,0,w,h)
      g.strokeStyle='#fff';g.lineWidth=9;g.fillStyle='#146d51'
      g.beginPath();g.moveTo(26,13);g.lineTo(w-26,13);g.quadraticCurveTo(w,153,160,169)
      g.quadraticCurveTo(0,153,26,13);g.fill();g.stroke()
      letters('CALIFORNIA',160,39,36)
      letters('1',160,109,103)
    }else if(i===31||i===32){
      g.fillStyle='#145f51';g.fillRect(4,5,312,170)
      letters(i===31?'BIXBY CREEK':'ROCKY CREEK',160,62,58,'#fff',277)
      letters('BRIDGE',160,129,56,'#fff',267)
    }else if(i===33){
      g.fillStyle='#ffbe25';g.fillRect(0,0,w,h)
      g.strokeStyle='#27231a';g.lineWidth=10;g.strokeRect(10,9,w-20,h-18)
      g.lineWidth=24;g.beginPath();g.moveTo(160,154);g.lineTo(160,121)
      g.bezierCurveTo(160,91,50,115,50,83)
      g.bezierCurveTo(50,54,160,81,160,51)
      g.lineTo(160,43);g.stroke()
      g.fillStyle='#27231a'
      g.beginPath();g.moveTo(115,52);g.lineTo(160,18);g.lineTo(205,52);g.fill()
    }else if(i===34){
      g.fillStyle='#244c8c';g.fillRect(6,5,w-12,h-10)
      letters('国 道',160,32,31)
      letters('120',160,93,101)
      letters('ROUTE',160,150,25)
    }else {
      g.fillStyle='#f7f1d1';g.fillRect(0,0,w,h)
      letters('MON',160,35,44,'#262b2b')
      letters('59.0',160,108,103,'#262b2b')
    }
    g.restore()
  }
  const texture=new CanvasTexture(canvas)
  texture.colorSpace=SRGBColorSpace
  texture.anisotropy=4
  return texture
}

export function scenicSigns(root:Group,habitat:Habitat,grade:Grade) {
  const mirrors:Parameters<typeof bendMirrors>[1]=[]
  const c=new Structure(),coast=habitat.id==='bixby',desert=habitat.id==='monument',alpine=habitat.id==='furka'
  const rows=alpine?2:desert?1:6
  const xyz:number[]=[],uv:number[]=[],index:number[]=[]
  function board(p:VergePoint,y:number,width:number,height:number,id:number,pole=0x9c9c93,diameter=.087) {
    const {x,z,dx,dz}=p
    const base=grade.ground(x,z),yaw=Math.atan2(dx,dz)
    const at=base+y
    const k=xyz.length/3
    for(let j=0;j<2;j++)for(let i=0;i<2;i++) {
      const d=(i-.5)*width
      xyz.push(x-d*dz,at+(j-.5)*height,z+d*dx)
      uv.push((id%col+.014+.972*i)/col,1-(Math.floor(id/col)+.021+.958*(1-j))/rows)
    }
    index.push(k,k+1,k+2,k+1,k+3,k+2)
    if(!desert||(id!==3&&id!==4))for(const q of width>2?[-.32,.32]:[0]){
      const top=desert&&id===0?2.731:y
      c.box(x-q*width*dz+dx*.107,base+top*.5-.176,z+q*width*dx+dz*.107,diameter,top+.48,diameter,pole,0,0,yaw)
    }
    c.box(x+dx*.046,at,z+dz*.046,width+.047,height+.036,.078,0x747e7d,0,0,yaw)
    for(const f of [-1,1])c.box(x+dx*.115,at+f*.33*height,z+dz*.115,width*.89,.048,.09,0xa3a7a2,0,0,yaw)
  }
  function plate(x:number,z:number,direction:number,side:number,id:number,w:number,h:number,y:number) {
    const a=alignment(habitat,{x,z})
    if(!a)return
    const pin=atMile(a.line,a.d,side*direction*(a.line.half+w*.5+.58))
    if(habitat.margin(pin.x,pin.z)<w*.5)return
    board({...pin,dx:pin.dx*direction,dz:pin.dz*direction},y,w,h,id)
  }
  if(alpine){
    // Direction vectors point up the pass; the source features are not
    // ordered by direction. Match the surveyed side at each post.
    const alpinePlate=(x:number,z:number,dx:number,dz:number,side:number,id:number,width:number,height:number,y:number)=>{
      const a=alignment(habitat,{x,z})
      if(!a)return
      const v=atMile(a.line,a.d)
      const direction=dx*v.dx+dz*v.dz>0?1:-1
      plate(x,z,direction,side,id,width,height,y)
    }
    alpinePlate(-2041,1552,1,.45,1,9,2.19,1.35,2.2)
    alpinePlate(-2159,1646,1,-1,1,0,2.53,1.21,2.4)
    alpinePlate(-1883,1659,1,-1,1,4,.96,.58,1.79)
    alpinePlate(37,31,-1,-1,1,2,2.488,1.413,2.487)
    alpinePlate(1942,472,1,0,1,1,2.63,1.294,2.516)
    alpinePlate(1992,452,1,-.5,-1,10,1.7,.747,1.77)
    alpinePlate(2154,275,1,-1,1,11,1.72,.72,1.82)
    for(const [x,z] of [[-1515,1633],[-443,1061],[23,693],[384,398],[137,320],
      [-119,28],[124,203],[281,149],[578,112],[1320,315],[1844,498]]){
      const a=alignment(habitat,{x,z})
      if(!a)continue
      const p=atMile(a.line,a.d)
      for(const d of [-1,1])alpinePlate(x,z,d*p.dx,d*p.dz,1,4,.671,.465,1.654)
    }
    for(const line of habitat.roads)if(line.main){
      for(let m=5;m<=line.length-4;m+=4.42){
        const a=atMile(line,m-4),b=atMile(line,m+4)
        if(a.dx*b.dx+a.dz*b.dz>.824)continue
        const side=a.dx*b.dz-a.dz*b.dx>0?-1:1
        const e=atMile(line,m,side*(line.half+1.27))
        if(Math.hypot(e.x,e.z)<110||habitat.margin(e.x,e.z)<.82)continue
        // Face the approach, on the outside of the turn.
        board({...e,dx:a.dx,dz:a.dz},1.809,1.362,.743,side<0?5:6,0x777970)
        m+=5
      }
    }
    board({x:-42.55,z:-59.66,dx:.584,dz:.812},1.917,.798,.77,8)
  }else if(desert){
    for(const [x,z] of [[-42,35],[-1219,1023],[-2923,2407],[1663,-975],[2560,-1445]]) {
      const a=alignment(habitat,{x,z})
      if(!a)continue
      for(const side of [1,-1]){
        // The source way may have either orientation.
        const v=atMile(a.line,a.d)
        const dir=side*Math.sign(-v.dx+.82*v.dz)
        const q=atMile(a.line,a.d,(a.line.half+2.26)*dir)
        if(habitat.margin(q.x,q.z)<1.42)continue
        const p={...q,dx:q.dx*dir,dz:q.dz*dir}
        if(side===-1&&x===-42)continue
        board(p,1.92,1.08,1.11,0)
        board(p,2.731,1.083,.432,side===1?4:3)
      }
    }
    plate(-349,293,-1,1,2,3.35,1.71,2.14)
    plate(-650,545,-1,1,1,1.16,1.47,2.04)
    plate(-127,107,1,1,1,1.16,1.47,2.04)
    plate(-2379,1992,1,1,2,3.35,1.71,2.14)
    plate(-3400,2980,-1,1,1,1.16,1.47,2.04)
    plate(830,-534,-1,1,1,1.16,1.47,2.04)
  }else if(coast) {
    plate(21,8,-1,1,30,.93,1.14,1.99)
    plate(88,39,-1,1,31,2.93,1.11,2.26)
    plate(188,-791,-1,1,32,3.19,1.16,2.26)
    plate(238,-850,-1,1,30,.96,1.15,2.24)
    plate(216,338,1,1,31,2.9,1.1,2.2)
    plate(389,805,1,1,35,.32,.49,1.07)
    plate(-33,-89,-1,1,33,.84,.87,1.95)
    plate(258,442,-1,1,33,.89,.92,2.13)
  }else{
    plate(19,-19,1,-1,34,1.29,.949,2.37)
    plate(492,-188,1,-1,34,1.29,.949,2.37)
    for(const {b,line,mile,outward,pin,right} of bendSigns(habitat)){
      board(pin,2.18,1.54,1.016,b.number-21,0x848984,.119)
      for(const shift of [-12,-6,5,11]){
        const site=atMile(line,mile+shift,outward*(line.half+.51))
        if(habitat.margin(site.x,site.z)<.32)continue
        const t=atMile(line,mile+shift-6)
        board({...site,dx:t.dx,dz:t.dz},1.154,.617,.693,right?29:28,0x803b1b,.075)
      }
      // Round convex safety mirror on an orange outrigger.
      if(b.number%2===0)continue
      const pole=atMile(line,mile-15,-outward*(line.half+.91))
      if(habitat.margin(pole.x,pole.z)<.788)continue
      const {x,z,dx,dz}=pole,base=grade.ground(x,z),y=base+2.68
      c.post(x,base+1.36,z,.118,3.22,0xdb541b)
      const d=outward*.389
      const u=x-dz*d,v=z+dx*d
      c.rod([x,y,z],[u,y,v],.082,0xf4601e)
      c.rod([u,y,v],[u+dx*.18,y,v+dz*.18],.092,0x584b42)
      for(const h of [1.26,1.5])c.post(x,base+h,z,.126,.142,0xf1e9d9)
      mirrors.push({x:u,y,z:v,yaw:Math.atan2(-dx,-dz)+outward*.23,tilt:.095})
    }
  }
  const release=bendMirrors(root,mirrors)
  const fittings=c.join(root,true)
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(xyz,3))
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geometry.setIndex(index)
  geometry.computeVertexNormals()
  const map=signAtlas(desert,alpine)
  const material=new MeshLambertMaterial({map})
  material.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',mountainHaze)
      .replace('#include <opaque_fragment>',`
        outgoingLight+=diffuseColor.rgb*.35;
        #include <opaque_fragment>`)
  }
  const faces=new Mesh(geometry,material)
  faces.name=alpine?'Furkastrasse · Route 19':desert?'US 163 · route markers':coast?'Cabrillo · bridge signs':'Iroha · bends 21–48'
  faces.layers.enable(1)
  root.add(faces)
  return {
    render:release?.render,
    dispose(){
      faces.removeFromParent()
      release?.dispose()
      fittings.dispose()
      map.dispose()
      geometry.dispose()
      material.dispose()
    },
  }
}
