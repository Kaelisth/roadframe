import { CanvasTexture,SRGBColorSpace } from 'three'

/** Original type and illustrations for the measured board faces. The
 * timetable is decorative. Stops and directions are not a live service. */
export function stationBoards(){
  const c=document.createElement('canvas')
  c.width=1024
  c.height=1152
  const g=c.getContext('2d')!
  const film=new CanvasTexture(c)
  film.colorSpace=SRGBColorSpace
  film.name='Meiji · direction plates, stops and lobby posters'
  film.anisotropy=4
  const warm='#fff8e6'
  const text=(value:string,x:number,y:number,size:number,width:number,color=warm,weight=700)=>{
    g.font=`${weight} ${size}px "Noto Sans JP","Hiragino Kaku Gothic ProN","Yu Gothic","Arial",sans-serif`
    g.fillStyle=color
    g.textAlign='center'
    g.textBaseline='middle'
    g.fillText(value,x,y,width)
  }
  const rect=(x:number,y:number,w:number,h:number,fill:string)=>{
    g.fillStyle=fill
    g.fillRect(x,y,w,h)
  }
  const dot=(x:number,y:number,r:number,col:string)=>{
    g.fillStyle=col
    g.beginPath()
    g.arc(x,y,r,0,2*Math.PI)
    g.fill()
  }
  const board=(top:number,caption:string,roman:string,ward:string,code:string)=>{
    const blue='#104387'
    rect(0,top,768,256,blue)
    g.strokeStyle='#eaf2fc'
    g.lineWidth=4
    g.beginPath()
    g.roundRect(9,top+9,750,238,16)
    g.stroke()
    rect(378,top+52,13,168,warm)
    rect(246,top+125,263,11,warm)
    text('↑',384,top+63,80,75)
    text('←',229,top+123,65,66)
    text('→',538,top+123,65,66)
    text(caption,173,top+60,50,247)
    text(roman,173,top+99,22,238)
    text(ward,600,top+66,47,230)
    rect(579,top+122,151,85,'#0b7068')
    text('首都高',654,top+149,32,124)
    text('EXPWY',654,top+185,23,126)
    text('明治通り',164,top+189,34,247)
    dot(451,top+187,33,warm)
    dot(451,top+187,29,blue)
    text(code,451,top+187,23,50)
  }
  board(0,'新 宿','Shinjuku','原 宿','305')
  board(256,'渋谷駅','Shibuya Station','恵比寿','305')
  rect(768,0,256,512,warm)
  for(let i=0;i<2;i++){
    const y=128+i*256
    dot(896,y,122,'#c22b31')
    if(!i){
      dot(896,y,96,'#fff8ed')
      text('40',896,y+5,119,162,'#203761',800)
    }else{
      dot(896,y,101,'#10376f')
      g.strokeStyle='#c22b31'
      g.lineWidth=24
      g.beginPath()
      g.moveTo(819,y-77)
      g.lineTo(973,y+77)
      g.stroke()
    }
  }

  rect(0,512,256,512,'#dde2d9')
  rect(0,512,256,78,'#086c67')
  text('都 営 バ ス',128,551,31,215)
  text('渋谷駅東口',128,637,31,217,'#10363c')
  text('SHIBUYA STATION',128,672,16,216,'#133e41')
  rect(18,700,220,57,'#345059')
  text('渋 ８８   行 先',128,727,24,199)
  for(let i=0;i<9;i++){
    rect(18,770+i*23,220,20,i%2?'#c6d4ca':'#fdf9f1')
    for(let j=0;j<7;j++)text(String((i*17+j*7)%60).padStart(2,'0'),40+j*29,782+i*23,12,24,'#254045')
  }
  rect(18,991,220,17,'#0c6a5d')
  // Two vertical exhibition posters.
  for(const i of [0,1]){
    const x=256+i*256
    const grad=g.createLinearGradient(x,512,x+234,1024)
    grad.addColorStop(0,i?'#ef5e42':'#112f4d')
    grad.addColorStop(1,i?'#763242':'#488991')
    g.fillStyle=grad
    g.fillRect(x,512,256,512)
    text(i?'G A L L E R Y':'T O K Y O',x+128,558,21,209)
    g.save()
    g.translate(x+128,755)
    for(let j=0;j<24;j++){
      g.rotate(Math.PI/12)
      g.strokeStyle=i?'#ffdca3':'#fff2d0'
      g.lineWidth=1.8
      g.beginPath()
      g.ellipse(17,0,83,47,.34,0,2*Math.PI)
      g.stroke()
    }
    g.restore()
    text(i?'色 の 音':'夜 の 海',x+128,919,42,221)
    text(i?'FORM / 07':'OCEAN / 12',x+128,973,19,185)
  }
  // Powder-coated double door. Both sides of the surveyed switch boxes
  // receive the same recessed frame with an independently lit top edge.
  rect(768,512,256,512,'#626e75')
  for(let i=0;i<2;i++){
    const x=772+i*124
    rect(x,529,122,447,'#1c2b32')
    rect(x+2,531,118,442,'#bac4c6')
    const coat=g.createLinearGradient(x,536,x+114,969)
    coat.addColorStop(0,'#a1adb0')
    coat.addColorStop(.78,'#959c96')
    coat.addColorStop(1,'#697279')
    g.fillStyle=coat
    g.fillRect(x+3,534,116,438)
    for(const y of [558,871]){
      for(let j=0;j<8;j++){
        rect(x+17,y+9*j,89,6,'#384348')
        rect(x+15,y+9*j-2,92,3,'#bdc6c4')
        rect(x+15,y+9*j+1,92,2,'#899497')
      }
      rect(x+(i?115:-3),y+8,9,40,'#828a8a')
      rect(x+(i?115:-3),y+8,3,40,'#a2a7a3')
    }
    rect(x+(i?7:95),717,19,55,'#4d5c61')
    rect(x+(i?9:97),721,14,46,'#bbc0b9')
    dot(x+(i?16:104),754,4,'#26333a')
    text('⚡',x+60,685,28,35,'#344448')
  }
  rect(768,517,256,6,'#d0d7d0')
  rect(768,522,256,6,'#354352')
  rect(768,989,256,35,'#384448')
  rect(792,719,49,21,'#f0c65a')
  text('高電圧',817,730,12,45,'#312f28')

  // Street side of the metro stair canopy. The group of line colours
  // is repeated at either end, readable from across the carriageway.
  rect(0,1024,1024,128,'#17262e')
  rect(0,1030,1024,8,'#4cbed5')
  rect(0,1143,1024,4,'#73858a')
  for(const x of [8,520]){
    rect(x+13,1051,89,75,'#0d93b4')
    text('地下鉄',x+57,1074,21,73)
    text('Metro',x+57,1105,23,76)
    text('渋谷駅',x+202,1070,40,162)
    text('Shibuya Sta.',x+202,1109,22,162)
    for(let i=0;i<3;i++){
      dot(x+316+i*57,1088,27,['#eca138','#9174d6','#b2754f'][i])
      dot(x+316+i*57,1088,20,'#fff8e5')
      text(['G','Z','F'][i],x+316+i*57,1089,24,34,'#11262c')
    }
    text('↘',x+484,1089,41,40)
  }
  return film
}
