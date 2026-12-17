import { CanvasTexture,SRGBColorSpace } from 'three'

/** A fictional sponsor paddock. Neutral, red and dark panels are grouped
 * per corner rather than shuffled along every piece of barrier. */
export const panels=[
  ['#b61928','#fffaf0','MONTE-CARLO'],
  ['#121923','#eaf0ed','ROADFRAME'],
  ['#f6edda','#a00e21','MONACO'],
  ['#155469','#eff3e7','RIVIERA'],
  ['#183d37','#f4d99b','REGATTA'],
  ['#ffd647','#202430','R A P I D E'],
  ['#f4eee6','#284455','MÉTROPOLE'],
  ['#22458c','#ffffff','AZUR'],
  ['#a7182a','#fffaf0','CIRCUIT DE MONACO'],
  ['#ece1c5','#17313c','PORT HERCULE'],
  ['#da2921','#fffaed','R / 19'],
  ['#171e24','#edeee9','C H R O N O'],
  ['#ececea','#15273f','NACRE'],
  ['#194341','#fee9a9','MONTE CARLO'],
  ['#172838','#fff4d9','CASINO DE MONTE-CARLO'],
  ['#232932','#fef0c3',''], // eight independent braking / hazard boards
] as const
export function sponsors(){
  const canvas=document.createElement('canvas')
  canvas.width=2048
  canvas.height=1024
  const c=canvas.getContext('2d')!
  function stroke(x0:number,y:number,x1:number,height:number){
    c.fillRect(x0,y,x1-x0,height)
  }
  for(let id=0;id<panels.length;id++){
    const [paper,ink,word]=panels[id]
    c.save()
    c.translate(id%2*1024,Math.floor(id/2)*128)
    c.fillStyle=paper
    c.fillRect(0,0,1024,128)
    c.fillStyle=ink
    if(id===15){
      c.textAlign='center'
      for(let i=0;i<8;i++){
        c.save()
        c.translate(i*128,0)
        const chevron=i>=4
        c.fillStyle=chevron?'#ffc922':'#fffef4'
        c.fillRect(2,2,124,124)
        c.fillStyle='#171923'
        if(chevron){
          if(i%2)c.transform(-1,0,0,1,128,0)
          c.beginPath()
          c.moveTo(13,8);c.lineTo(69,8);c.lineTo(118,64);c.lineTo(69,120)
          c.lineTo(13,120);c.lineTo(61,64);c.closePath();c.fill()
        }else{
          c.font='900 88px Arial,sans-serif'
          c.fillText(String([50,100,150,200][i]),64,94,113)
        }
        c.restore()
      }
      c.restore()
      continue
    }
    const racing=[1,5,7,10].includes(id)
    const classic=[2,3,4,6,9,12,13,14,15].includes(id)
    if(id===1||id===10||id===7||id===5){
      for(let k=0;k<3;k++){
        const nx=48+k*28
        c.beginPath()
        c.moveTo(nx,102);c.lineTo(nx+42,26);c.lineTo(nx+62,26);c.lineTo(nx+20,102)
        c.closePath()
        if(id===1)c.fillStyle=['#7fe8d2','#ffe5c1','#ff8a49'][k]
        c.fill()
      }
    }else if(id===0||id===8){
      for(const corner of [36,891]){
        for(let j=0;j<4;j++)for(let k=0;k<4;k++)if((j+k)%2===0)c.fillRect(corner+24*j,16+24*k,24,24)
      }
    }else if(id===4||id===13||id===3){
      for(const x of [115,909]){
        c.beginPath()
        c.moveTo(x,84);c.lineTo(x-43,84);c.lineTo(x,19);c.lineTo(x,84)
        c.moveTo(x+9,84);c.lineTo(x+26,84);c.lineTo(x+9,46)
        c.moveTo(x-54,91);c.lineTo(x+34,91);c.lineTo(x+19,102);c.lineTo(x-39,102)
        c.closePath()
        c.fill()
      }
    }else{
      for(const y of [12,113])stroke(34,y,990,2)
      for(const x of [74,950]){
        c.save()
        c.translate(x,64)
        c.rotate(Math.PI*.25)
        c.fillRect(-14,-14,28,28)
        c.fillStyle=paper;c.fillRect(-9,-9,18,18)
        c.restore()
      }
    }
    c.fillStyle=ink
    c.textAlign='center'
    c.textBaseline='alphabetic'
    c.font=`${racing?'italic 900':classic?'bold':'800'} ${classic?74:86}px ${classic?'Georgia,serif':'Arial,sans-serif'}`
    c.fillText(word,racing?563:512,classic?90:96,racing?780:724)
    c.restore()
  }
  const atlas=new CanvasTexture(canvas)
  atlas.name='Event signage · 16 screen prints'
  atlas.colorSpace=SRGBColorSpace
  atlas.anisotropy=4
  return atlas
}
