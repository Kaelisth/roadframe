import type { LightingPreset } from '../visuals/atmosphere'

type Ctx = CanvasRenderingContext2D
const TAU = Math.PI*2

function finish(g: Ctx, top: number, bottom: number, ...colors: string[]) {
  const grad = g.createLinearGradient(0,top,0,bottom)
  colors.forEach((v,i)=>grad.addColorStop(i/(colors.length-1),v))
  return grad
}
function line(g: Ctx, path: Path2D, paint: string | CanvasGradient, width: number) {
  g.strokeStyle = paint
  g.lineWidth = width
  g.stroke(path)
}
function disk(g: Ctx, x: number, y: number, r: number, paint: string | CanvasGradient) {
  g.fillStyle=paint
  g.beginPath()
  g.arc(x,y,r,0,TAU)
  g.fill()
}
function shape(g: Ctx, path: Path2D, paint: string | CanvasGradient) {
  g.fillStyle=paint
  g.fill(path)
}
function round(g: Ctx, x: number, y: number, w: number, h: number, r: number, paint: string | CanvasGradient) {
  g.fillStyle=paint
  g.beginPath()
  g.roundRect(x,y,w,h,r)
  g.fill()
}

function drawVent(g: Ctx, x: number, y: number, night: boolean) {
  g.save()
  g.translate(x,y)
  g.scale(1,.89)
  disk(g,0,0,67,'#070911')
  disk(g,0,0,65,finish(g,-65,65,'#505c69','#141c27','#747d88'))
  disk(g,0,0,62,finish(g,-58,60,'#131820','#070d14','#343b48'))
  disk(g,0,0,55,night ? '#9e4d35' : '#74635a')
  disk(g,0,0,53,'#060a10')
  const blade = new Path2D('M9 -9 L39 -34 L34 -37 L8 -12Z')
  const edge = new Path2D('M8 -11 L36 -36')
  for (let i=0; i<16; i++) {
    g.rotate(TAU/16)
    shape(g,blade,'#242b34')
    line(g,edge,i>8 ? '#606a77' : '#454e59',1.6)
  }
  disk(g,0,0,17,finish(g,-17,17,'#afbac8','#22252a','#9098a2'))
  disk(g,0,0,14.5,finish(g,-16,16,'#444952','#11161e'))
  round(g,-7,-1.5,14,3,1,'#838a93')
  g.restore()
}

/** All static cabin trim is rasterised once per size and lighting change. */
function drawCowl(g: Ctx, side: number, preset: LightingPreset) {
  const night = preset==='night'
  const edge = night ? '#495562' : preset==='dusk' ? '#776263' : '#747d87'
  const dash = new Path2D('M-3300 -12 Q-1500 -136 -730 -139 Q0 -168 730 -139 Q1500 -136 3300 -12 V530 H-3300Z')
  shape(g,dash,finish(g,-155,20,edge,'#2e3440','#171c25','#090d14','#181c22'))
  line(g,dash,night ? '#869aac8c' : '#d6e1e9b3',1.5)
  const lip = new Path2D('M-2350 0 Q-1690 -93 -910 -102 C-460 -101 -333 -71 -230 -73 L230 -73 C333 -71 460 -101 910 -102 Q1690 -93 2350 0')
  line(g,lip,'#090d14',10)
  line(g,lip,finish(g,-103,-72,'#c7d1dc','#49525e','#252931'),5)
  g.save()
  g.translate(0,-14)
  g.setLineDash([5,4])
  line(g,lip,night ? '#bb734b' : '#d28a5c',1.8)
  g.restore()
  g.save()
  g.translate(0,11)
  if (night) {
    g.shadowColor='#fa552e'
    g.shadowBlur=9
  }
  line(g,lip,night ? '#ff884e' : '#c66c47',2.6)
  g.restore()
  // Defroster slots, intake blades, paddle shifters, and contrast stitching.
  for (const dir of [-1,1]) {
    g.save()
    g.scale(dir,1)
    g.rotate(.016)
    round(g,291,-142,368,7,3,'#697784')
    round(g,291,-143,368,6,3,'#0e141d')
    for (let i=0; i<32; i++) round(g,296+i*11.2,-143,1.2,6,.3,'#47505a')
    round(g,503,-56,398,80,13,'#070b12')
    for (let i=0;i<6;i++) {
      round(g,511,-50+11.7*i,382,6,3,finish(g,-50+11.7*i,-44+11.7*i,'#58616b','#151a23'))
    }
    round(g,634,-50,9,72,4,'#343c46')
    drawVent(g,351,7,night)
    g.restore()
  }

  const binnacle = new Path2D('M-345 75 L-298 -39 Q-256 -186 -193 -212 C-144 -237 144 -237 193 -212 Q256 -186 298 -39 L345 75Z')
  shape(g,binnacle,finish(g,-235,32,edge,'#202734','#0d111b','#111722'))
  line(g,binnacle,'#afbbc27a',1.6)
  const brow = new Path2D('M-318 31 L-269 -82 Q-251 -160 -178 -192 C-133 -211 133 -211 178 -192 Q251 -160 269 -82 L318 31')
  line(g,brow,'#0e121a',10)
  line(g,brow,finish(g,-213,-30,'#99a4ae','#3b454e','#1e252f'),4)
  shape(g,brow,finish(g,-202,35,'#03050a','#090e17','#172230','#050710'))
  const screen = new Path2D('M-210 -20 Q-203 -149 -138 -160 Q0 -184 138 -160 Q203 -149 210 -20 L180 19 H-180Z')
  shape(g,screen,finish(g,-177,25,'#111724','#0c141f','#111b29','#060910'))
  line(g,screen,'#262c36',1.4)

  g.save()
  g.translate(-side*543,-16)
  round(g,-78,-22,156,45,8,'#0e141b')
  g.textAlign='center'
  g.font='italic 800 19px Barlow, sans-serif'
  g.fillStyle=night ? '#bdc9d4' : '#f1f3f5'
  g.fillText('ROADFRAME',0,7)
  g.restore()
  for (const dir of [-1,1]) {
    g.save()
    g.scale(dir,1)
    const paddle = new Path2D('M131 56 L124 -68 Q124 -115 158 -115 Q168 -115 164 -86 L169 56Z')
    shape(g,paddle,finish(g,-108,4,'#787f8b','#383e48','#11161c'))
    line(g,paddle,'#0c1017',3)
    round(g,138,-97,15,2.5,.6,'#f2f5f7')
    if (dir===1) round(g,144,-103,2.5,15,.6,'#f2f5f7')
    g.restore()
  }
}

function drawWheel(g: Ctx, preset: LightingPreset) {
  const rim = new Path2D('M-97 160 Q-193 121 -193 0 C-193 -109 -117 -193 0 -193 C117 -193 193 -109 193 0 Q193 121 97 160Z')
  g.lineJoin='round'
  line(g,rim,'#05070b',44)
  line(g,rim,finish(g,-220,150,preset==='day'?'#929395':'#666d77','#222632','#0e1016','#272932'),39)
  line(g,rim,finish(g,-199,124,'#323540','#111621','#07090c','#232831'),29)
  line(g,rim,finish(g,-200,150,'#292d34','#171a23','#191d25','#171a1f'),23)
  // Micro perforations follow the leather grips rather than a flat pattern.
  for (const side of [-1,1]) {
    g.save()
    g.scale(side,1)
    for (let row=-2; row<=2; row++) {
      for (let i=-22; i<=18; i++) {
        const a=(i+(row%2)*.5)*.029
        const r=193+row*5.3
        const x=r*Math.cos(a), y=r*Math.sin(a)
        disk(g,x,y+1,1.46,'#9fa9b024')
        disk(g,x,y,1.4,'#030509')
      }
    }
    g.restore()
  }
  const seam = new Path2D('M-77 145 Q-177 113 -177 0 C-177 -106 -104 -176 0 -176 C104 -176 177 -106 177 0 Q177 113 77 145')
  g.setLineDash([5.5,3.1])
  line(g,seam,'#d07342',2.1)
  g.setLineDash([])
  const center = new Path2D('M-10 -214 L10 -214 L8 -172 L-8 -172Z')
  shape(g,center,finish(g,-214,-172,'#ffb265','#ff6f23','#a63713'))
  line(g,center,'#130b0855',1.2)
  const spoke = new Path2D('M-70 75 L-46 155 H46 L70 75 Z')
  shape(g,spoke,finish(g,80,156,'#0f151e','#626671','#191b24'))
  for (const side of [-1,1]) {
    g.save()
    g.scale(side,1)
    const arm = new Path2D('M45 -27 Q71 -31 151 -57 Q175 -63 183 -48 L183 -10 Q144 15 76 66 L39 33Z')
    shape(g,arm,finish(g,-66,40,'#79838e','#252b34','#090d14','#252a32'))
    line(g,arm,'#07090d',2.8)
    const bezel = new Path2D('M84 -31 L153 -50 L165 -41 L160 -16 L86 23Z')
    shape(g,bezel,'#10151a')
    line(g,bezel,'#464c55',1.5)
    line(g,new Path2D('M85 35 L168 -9'),'#aab0b6',3.5)
    disk(g,105,-13,14.5,'#12181f')
    disk(g,105,-13,13,finish(g,-26,0,'#818791','#20252e'))
    disk(g,105,-13,10,'#11161e')
    round(g,99,-14,12,2,1,'#cbd6db')
    if (side===1) round(g,104,-19,2,12,1,'#cbd6db')
    g.translate(139,-26)
    g.rotate(-.32)
    round(g,-10,-10,20,20,5,'#222a36')
    for(let i=-2;i<3;i++) round(g,i*3,-7,1.4,14,.5,'#9099a4')
    g.restore()
  }
  const hub = new Path2D('M-75 12 Q-84 -52 -40 -57 C-23 -60 23 -60 40 -57 Q84 -52 75 12 Q69 66 0 73 Q-69 66 -75 12Z')
  line(g,hub,'#070b11',7)
  line(g,hub,finish(g,-60,65,'#838a91','#171d25','#383e47'),4)
  shape(g,hub,finish(g,-60,65,'#353945','#171c24','#0f1219'))
  for (let j=-1;j<=1;j++) {
    g.save(); g.translate(j*13,0)
    shape(g,new Path2D('M-13 12 L3 -12 H13 L-3 12Z'),finish(g,-12,12,'#ffad65','#ff641f','#c04b20'))
    g.restore()
  }
}

function drawCluster(g: Ctx, v: number, gear: string, rpm: number) {
  const a = Math.PI*.72
  g.save()
  g.translate(0,1)
  g.lineCap='butt'
  const band = new Path2D()
  const start = (Math.PI+a)*.5
  band.arc(0,0,146,-start,-start+a)
  line(g,band,'#526174',9)
  const fill = new Path2D()
  fill.arc(0,0,146,-start,-start+a*rpm/7000)
  line(g,fill,rpm>5200 ? '#ff4f28' : '#ff873d',9)
  g.textAlign='center'
  for (let j=0; j<=35; j++) {
    g.save()
    g.rotate(-a*.5+a*j/35)
    g.fillStyle=j>=30 ? '#ff5f43' : '#dbeaff'
    g.fillRect(-.85,-154,1.7,j%5===0?12:6)
    g.restore()
  }
  g.font='700 12px Inter, sans-serif'
  for (let i=0;i<8;i++) {
    g.fillStyle=i>=6 ? '#ff5b39' : '#c6d0df'
    const angle=-a*.5+a*i/7
    g.fillText(String(i),129*Math.sin(angle),-129*Math.cos(angle)+4)
  }
  g.fillStyle='#f6f9ff'
  g.font='italic 700 50px "Barlow Condensed", sans-serif'
  g.fillText(String(v),0,-76)
  g.fillStyle='#abbcd1'
  g.font='700 10px Inter, sans-serif'
  g.fillText('KM/H',0,-63)
  round(g,67,-100,29,26,6,'#ff742f')
  g.fillStyle='#fff'
  g.font='italic 800 19px Barlow, sans-serif'
  g.fillText(gear,81,-80)
  g.fillStyle='#98eed4'
  g.font='700 10px Inter, sans-serif'
  g.fillText('AUTO',-80,-78)
  g.restore()
}

export class Cabin {
  private readonly trim = document.createElement('canvas')
  private readonly rim = document.createElement('canvas')
  private layout=''

  draw(g: Ctx, w: number, h: number, side: number, preset: LightingPreset, steering: number, kmh: number, gear: string, rpm: number) {
    const r = Math.min(h*.241,w*.354)
    const x=w*(.5+.047*side), y=h-r*(w<h ? .46 : .28)
    const dpr = g.canvas.width/w
    const layout=`${w}/${h}/${side}/${preset}/${dpr}`
    const scale = r/200
    if (layout!==this.layout) {
      this.layout=layout
      this.trim.width=g.canvas.width
      this.trim.height=Math.ceil(r*1.72*dpr)
      const trim=this.trim.getContext('2d')!
      trim.scale(dpr,dpr)
      trim.translate(x,y-h+this.trim.height/dpr)
      trim.scale(scale,scale)
      drawCowl(trim,side,preset)
      this.rim.width=this.rim.height=Math.max(452,Math.ceil(r*2.26*dpr))
      const rim=this.rim.getContext('2d')!
      rim.scale(this.rim.width/452,this.rim.width/452)
      rim.translate(226,226)
      drawWheel(rim,preset)
    }
    g.drawImage(this.trim,0,h-this.trim.height/dpr,w,this.trim.height/dpr)
    g.save()
    g.translate(x,y)
    g.scale(scale,scale)
    drawCluster(g,kmh,gear,rpm)
    g.rotate(steering*.69)
    g.drawImage(this.rim,-226,-226,452,452)
    g.restore()
  }

  dispose() {
    this.layout=''
    this.trim.width=this.trim.height=this.rim.width=this.rim.height=0
  }
}
