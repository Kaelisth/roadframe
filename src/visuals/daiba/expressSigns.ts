import { CanvasTexture, SRGBColorSpace } from 'three'
import type { Ribbon,RibbonRow } from '../../map/daiba'
import type { Structure } from '../structure'
import { signs } from '../structure'
import type { Sheets } from '../harbour/fabric'
import { bearing,point,type Clearance } from './piers'

/** Local names, mounted for the closed-course itinerary. No live lane or
 * exit information. A shared sheet provides lettering only, each panel,
 * edge return, catwalk, diagonal, floodlight and support has volume. */
const plates=[
  ['芝 浦','Shibaura','11'],['都心環状','Inner Circular','C1'],['台 場','Daiba','11'],
  ['銀 座','Ginza','C1'],['汐 留','Shiodome','C1'],['芝公園','Shibakoen','C1'],
  ['浜崎橋','Hamasakibashi','C1'],['湾岸線','Bayshore Route','B'],['有 明','Ariake','B'],
  ['豊 洲','Toyosu','10'],['晴 海','Harumi','10'],['東 京 港','Port of Tokyo','B'],
  ['急カーブ注意','Sharp bend','!'],['この先 上り坂','Climb ahead','!'],['この先 下り坂','Descent ahead','!'],
  ['レインボーブリッジ','Rainbow Bridge','11'],['日 の 出','Hinode','港'],['お台場','Odaiba','港'],
  ['芝浦ふ頭','Shibaura-futō','港'],['海浜公園','Seaside Park','港'],['直 進','Keep straight','↑'],
  ['東京タワー','Tokyo Tower','C1'],['速度注意','Mind your speed','!'],['東 京','Tokyo','C1'],
] as const

const upper=[
  [11102,0,1,1],[12090,6,1],[12883,4,3],[13613,4,1],[14246,4,23],
  [14767,12,5],[15314,21,5],[15923,5,6],[16447,6,1],[17305,2,7],
  [492,15,2],[1271,2,7],[2454,2,8],[3124,8,7],[3721,8,10],
  [4522,10,9],[5197,9,10],[6068,12,22],[6927,8,11],[7641,7,8],
  [8237,2,11],[8982,2,0],[9677,0,15],[10475,0,1],
]
const lower=[
  [771,13,17,1],[1310,17,19],[2551,17,19],[3145,17,22],[3580,12,18],
  [4171,18,20],[5015,18,16],[6451,14,18],[7018,18,16],[7469,12,22],[196,13,17],
]
const side=512,high=256,rows=8
export function letterSheet(){
  const canvas=document.createElement('canvas')
  canvas.width=4*side;canvas.height=rows*high
  const g=canvas.getContext('2d')!
  g.textBaseline='middle';g.textAlign='center'
  for(const [i,[label,name,route]] of plates.entries()){
    const warning=route==='!',port=route==='港'
    g.save()
    g.translate(i%4*side,Math.floor(i/4)*high)
    const face=warning?'#ffac19':port?'#184795':'#00714b'
    const ink=warning?'#242532':'#faffef'
    g.fillStyle=face;g.fillRect(0,0,512,256)
    g.strokeStyle=g.fillStyle=ink
    g.lineWidth=7
    g.beginPath();g.roundRect(10,10,492,236,16);g.stroke()
    if(warning){
      g.beginPath();g.moveTo(92,39);g.lineTo(153,153);g.lineTo(31,153);g.closePath();g.stroke()
      g.font='bold 81px Arial';g.fillText('!',92,115)
    }else if(route==='↑'||port){
      g.beginPath();g.moveTo(87,169);g.lineTo(87,57);g.moveTo(39,106);g.lineTo(87,51);g.lineTo(134,106)
      g.lineWidth=15;g.stroke()
    }else{
      g.beginPath();g.arc(93,106,57,0,2*Math.PI);g.stroke()
      g.font='bold 74px Arial';g.fillText(route,93,111,92)
    }
    g.font='bold 81px "Noto Sans CJK JP", "Yu Gothic", sans-serif'
    g.fillText(label,320,102,303)
    g.font='bold 47px Arial,sans-serif'
    g.fillText(name,318,191,323)
    g.font='bold 23px sans-serif'
    g.fillText(warning?'CAUTION':port?'港区':'首都高',93,196,114)
    g.restore()
  }
  const map=new CanvasTexture(canvas)
  map.colorSpace=SRGBColorSpace
  map.anisotropy=4
  map.name='Route shields · Minato, Chūō and Kōtō'
  return map
}

const grey=0x68777d,alum=0xc8d2d1,ink=0x1c303c,lead=0x43515b
export function directionBoards(g:Sheets,m:Structure,line:Ribbon,space:Clearance,top:boolean){
  const list=top?upper:lower
  function canFit(p:RibbonRow,h:number){
    const w=p.width*.5+.128
    for(let x=-w;x<=w+.01;x+=w/7){
      if(!space.open(point(p,x),p.y+h-.214,p.y+h+2.467,.87,p))return false
    }
    return true
  }
  const count={signs:0,start:0}
  for(const [u,left,right,start] of list){
    let row:RibbonRow|undefined,h=0
    for(const n of [0,7,-7,14,-14,21,-21,28,-28]){
      const p=line.at(line.station(u)+n)
      for(const test of [5.568,4.565])if(canFit(p,test)){
        row=p;h=test;break
      }
      if(row)break
    }
    if(!row)continue
    count.signs+=2
    count.start+=Number(!!start)
    const a=row,yaw=bearing(a)
    const side=row.width*.5+.148,r=Math.min(side*.446,1.791)
    const wide=r*2-.168
    const box=(x:number,y:number,z:number,w:number,k:number,d:number,c:number,e=0)=>
      m.box(...point(a,x,y,z),w,k,d,c,e,0,yaw)
    for(const i of signs){
      const x=side*i
      m.rod(point(a,x,.71),point(a,x,h+1.649),.264,grey)
      m.rod(point(a,x,.71),point(a,x,1.79),.32,lead)
      m.rod(point(a,x,1.125),point(a,x,1.432),.327,0xd7b055)
      m.rod(point(a,x,h-.142),point(a,x*.715,h+.971),.145,grey)
      box(x,h+1.608,.026,.317,.371,.72,grey)
      box(0,h+1.29+.421*i,.234,2*side,.161,.386,alum)
      for(let k=0;k<9;k++){
        const v=k/9,t=(k+1)/9
        const j=(v*2-1)*side,q=(t*2-1)*side
        m.beam(point(a,j,h+1.29+.421*i,.225),point(a,q,h+1.29-.421*i,.225),.063,.063,grey)
      }
      box(i*r,h+.829,0,wide+.121,1.791,.117,lead)
      box(i*r,h+1.745,-.092,wide+.125,.086,.196,alum)
      box(i*r,h-.067,-.092,wide+.125,.092,.191,alum)
      box(i*r,h+1.805,-.312,.114,.085,.663,grey)
      box(i*r,h+1.761,-.653,1.301,.14,.248,lead)
      box(i*r,h+1.677,-.639,1.159,.046,.175,0xfff6dc,2.276)
      const l=i*r-wide*.5,w=i*r+wide*.5,y=h+1.693
      const v=(x:number,y:number)=>point(a,x,y,-.076)
      g.quad(v(l,h),v(l,y),v(w,y),v(w,h),0xffffff,11,i<0?left:right,1,1)
    }
    if(start){
      box(0,h-.341,.03,3.716,.498,.296,ink)
      for(let i=-2;i<=2;i++){
        const x=i*.731,d=.155
        box(x,h-.338,-.138,.397,.403,.289,lead)
        const y=h-.339,v=(u:number,v:number)=>point(a,x+u*d,y+v*d,-.291)
        g.quad(v(-1,-1),v(-1,1),v(1,1),v(1,-1),ink,12,i+2)
      }
    }
  }
  return count
}
