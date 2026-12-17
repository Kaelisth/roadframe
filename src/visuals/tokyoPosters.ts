import { CanvasTexture,SRGBColorSpace } from 'three'

/** Typeset these pieces at the proportions of the surveyed cabinets.
 * They are original programmes, not the ads captured on the survey date.
 * Place names on directory strips are from the open street data. */
export function tokyoPosters() {
  const canvas=document.createElement('canvas')
  const W=1792,H=1536
  canvas.width=W
  canvas.height=H
  const g=canvas.getContext('2d')!
  const cells:number[][]=[]
  const sans='Inter,Arial,sans-serif',serif='Georgia,serif'
  const cream='#fff2d1',saffron='#ffcd74'
  let random=473
  function rand(){random=(Math.imul(random,1664525)+1013904223)>>>0;return random/4294967296}
  function area(x:number,y:number,w:number,h:number,start:string,end=start) {
    g.save()
    g.translate(x,y)
    g.beginPath()
    g.rect(0,0,w,h)
    g.clip()
    cells.push([(x+2)/W,1-(y+h-2)/H,(w-4)/W,(h-4)/H])
    const grad=g.createLinearGradient(0,0,0,h)
    grad.addColorStop(0,start)
    grad.addColorStop(1,end)
    g.fillStyle=grad
    g.fillRect(0,0,w,h)
    g.textBaseline='middle'
    g.textAlign='center'
  }
  function type(line:string,x:number,y:number,size:number,w:number,col:string,font=sans,weight=700) {
    g.fillStyle=col
    g.font=`${weight} ${size}px ${font}`
    g.fillText(line,x,y,w)
  }
  function disc(x:number,y:number,r:number,col:string) {
    g.beginPath()
    g.arc(x,y,r,0,Math.PI*2)
    g.fillStyle=col
    g.fill()
  }
  function petal(x:number,y:number,r:number,a:number,col:string) {
    g.beginPath()
    g.ellipse(x,y,r*.31,r,a,0,Math.PI*2)
    g.fillStyle=col
    g.fill()
  }

  // 0. A gilded moon rises over woodblock mountains. The paper crane
  // moves independently, in real 3D just in front of this field.
  area(0,0,512,704,'#092349','#078fb2')
  for(let i=0;i<380;i++)disc(rand()*512,rand()*412,.3+rand()**8*2.1,'#ffe8cba0')
  disc(259,292,188,'#061f3930')
  disc(259,292,169,'#ffb363')
  disc(259,292,164,'#ffce84')
  for(let i=0;i<112;i++) {
    const theta=rand()*Math.PI,r=Math.sin(theta)*162
    g.fillStyle='#d1613326'
    g.fillRect(259-r,292+Math.cos(theta)*162,r*2,rand()*2)
  }
  for(let layer=0;layer<4;layer++) {
    g.fillStyle=['#63c8cd','#2996b4','#0a537e','#0d2a4b'][layer]
    g.beginPath()
    g.moveTo(0,704)
    for(let x=0;x<520;x+=3){
      const y=431+layer*47+43*Math.sin(x*.014+layer*7)+34*Math.cos(x*.024+layer*1.4)+rand()*3
      g.lineTo(x,y)
    }
    g.lineTo(530,704)
    g.fill()
    g.strokeStyle='#ffe7abcc'
    g.lineWidth=2
    g.stroke()
  }
  for(let i=0;i<47;i++){
    g.fillStyle='#ffdd9c85'
    g.fillRect(rand()*530-20,398+rand()*193,13+rand()**2*168,.72+rand()**3*5)
  }
  type('S H I B U Y A    2 1  :  0 0',256,58,27,374,cream)
  type('S O R A',256,612,88,468,cream,serif,500)
  type('空   の   旅      /      T O K Y O',256,676,22,430,cream)
  g.restore()

  // 1. Chrysanthemum festival.
  area(512,0,512,704,'#5a143e','#e53245')
  for(const [x,y,s] of [[357,242,226],[77,414,108],[33,60,108]]) {
    for(let j=11;j>=1;j--) {
      const r=j*s*.09,n=Math.floor(6+j*3.1)
      const tone=['#f59a5d','#f57c50','#ffffcd','#ffa963','#f7c381'][j%5]
      for(let i=0;i<n;i++) {
        const theta=i*Math.PI*2/n+j*.353
        petal(x+r*.68*Math.sin(theta),y-r*.68*Math.cos(theta),r*.371,theta+.24,tone)
      }
      disc(x,y,r*.721,'#86153455')
    }
  }
  type('花    祭',251,564,100,402,'#fffafa',serif)
  type('K I K U    /    F E S T I V A L',256,660,24,443,cream)
  g.restore()
  // 2. Large scale chronograph for the chamfer on Jingu-dori.
  area(1024,0,416,704,'#12141c','#374c77')
  type('J I K A N',208,79,61,343,'#fff8ef',serif,500)
  type('T O K Y O   ·   1 9 6 3',208,132,17,296,cream)
  g.save()
  g.translate(224,393)
  for(const [r,tint] of [[211,'#e0b278'],[200,'#6d4325'],[194,'#fadc99'],[183,'#243047'],[111,'#1a2131']] as const)
    disc(0,0,r,tint)
  for(let i=0;i<60;i++){
    g.fillStyle=i%5?'#e7c59ca0':'#fcf4d3'
    g.fillRect(i%5?-1.5:-4,-176,i%5?3:8,i%5?9:36)
    g.rotate(Math.PI/30)
  }
  for(const [a,l,w] of [[-1.015,116,12],[2.1,155,8],[1.56,173,3]]) {
    g.rotate(a)
    g.fillStyle=w===3?'#ff603b':'#efdeab'
    g.fillRect(-w/2,-l,w,l+23)
  }
  disc(0,0,13,saffron)
  g.restore()
  type('機  械  式',206,650,26,225,cream)
  g.restore()
  // 3. Large vertical department store directory.
  area(1440,0,352,704,'#b41526','#e14430')
  for(const [i,letter] of Array.from('MAGNET').entries())
    type(letter,177,65+i*102,108,311,'white',sans,900)
  type('SHIBUYA',176,656,49,274,'#fff3c3')
  g.restore()
  // 4. Citrus still life.
  area(0,704,512,400,'#006754','#17381a')
  for(const [i,[x,y,r]] of [[56,83,91],[215,33,99],[169,203,114],[432,165,152]].entries()) {
    disc(x,y,r,'#f36a23')
    disc(x,y,r*.936,cream)
    disc(x,y,r*.88,i%2?'#fc9851':'#ffcb40')
    g.save()
    g.translate(x,y)
    for(let j=0;j<12;j++){
      g.fillStyle=cream
      g.fillRect(-2,0,4,r*.9)
      for(let h=0;h<9;h++)petal(rand()*.2*r,rand()*.8*r,r*.093,rand()-.5,'#ffffff33')
      g.rotate(Math.PI/6)
    }
    g.restore()
    petal(x+r*.68,y-r*.71,r*.62,.76,'#809b39')
  }
  type('F R U I T   P A R L O U R',256,356,38,453,cream)
  g.restore()
  // 5. Audio wall, animated by Marquee.
  area(512,704,512,400,'#17244d','#792484')
  for(let i=0;i<13;i++)disc(257,155,165-i*13,i%2?'#fc6c62':'#5821a1')
  type('BEAT',256,193,173,429,'white',sans,900)
  type('S O U N D     M U S E U M',256,354,28,475,cream)
  g.restore()
  // 6, 7. Cultural programme and news.
  area(1024,704,384,400,'#f8e6c4','#efc68e')
  disc(116,261,165,'#bb2531')
  for(let j=0;j<3;j++) {
    g.strokeStyle='#17263d'
    g.lineWidth=15
    g.beginPath()
    g.moveTo(4,153+j*19)
    g.bezierCurveTo(86,52+j*21,182,409+j*17,390,158+j*21)
    g.stroke()
  }
  type('T O K Y O',194,57,47,345,'#101e34')
  type('近 代  美 術',187,351,33,314,'#0b1831')
  g.restore()
  area(1408,704,384,400,'#1f45bb','#56c8ea')
  for(let j=0;j<8;j++) {
    g.fillStyle='#79f8fa'
    g.fillRect(51+j*34,170-j*16,28,208)
  }
  type('NEWS',192,61,79,343,'white',sans,900)
  type('渋谷通信',192,353,40,345,'#141331')
  g.restore()

  const captions=[
    ['SHIBUYA     /     TONIGHT    21 : 00     ·     SORA     /     TOKYO','white','#112a50'],
    ['SHIBUYA   TSUTAYA','#f9fafb','#14161b'],
    ['QFRONT','white','#163a4d'],
    ['C A F É   ·   P R O V E N C E','#ffdf8b','#5f3125'],
    ['NISHIMURA    FRUITS','#eee9c7','#125d42'],
    ['大 盛 堂    B O O K S','#ffffff','#c02b27'],
    ['三千里薬局     +    DRUG STORE','#fff6de','#1256a3'],
    ['MAGNET    by    109','#ffffff','#17181c'],
    ['M I Z U H O   ·   B A N K','white','#142a74'],
    ['COFFEE    /    2F','#f8f2da','#14372b'],
    ['V I E W   ·   R O O F T O P','#f5ddc9','#1d2133'],
    ['SHIBUYA    CROSSING','white','#164184'],
  ]
  for(const [i,[s,ink,paper]] of captions.entries()) {
    area(i%2*896,1104+72*Math.floor(i/2),896,72,paper)
    type(s,448,38,i===0?39:58,824,ink,sans,i===2?900:700)
    g.restore()
  }
  const texture=new CanvasTexture(canvas)
  texture.name='Shibuya · exhibition programmes'
  texture.colorSpace=SRGBColorSpace
  texture.anisotropy=4
  return {texture,cells}
}
