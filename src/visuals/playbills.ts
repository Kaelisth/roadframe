import { CanvasTexture, SRGBColorSpace } from 'three'

/** Original posters for the Broadway screens. Four tall panels, three 4:3
 * panels, a wide marquee and six ribbons share one atlas. Motion is evaluated on the GPU.
 * All artwork is generated once, never redrawn or uploaded during a drive. */
export function playbills() {
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1536
  const g=canvas.getContext('2d')!
  const cells:number[][]=[]
  const ivory='#ffeed0',gold='#ffd175',mint='#4dfde8'
  function begin(w:number,h:number,x:number,y:number,paper:string,base?:string) {
    g.save()
    g.translate(x,y)
    g.beginPath()
    g.rect(0,0,w,h)
    g.clip()
    cells.push([(x+2)/1536,1-(y+h-2)/1536,(w-4)/1536,(h-4)/1536])
    if(base) {
      const grad=g.createLinearGradient(0,0,w*.4,h)
      grad.addColorStop(0,paper)
      grad.addColorStop(1,base)
      g.fillStyle=grad
    } else g.fillStyle=paper
    g.fillRect(0,0,w,h)
  }
  function text(label:string,x:number,y:number,max:number,size:number,color:string,style='',font='Arial,sans-serif') {
    g.font=style+' '+size+'px '+font
    g.textAlign='center'
    g.textBaseline='middle'
    g.fillStyle=color
    g.fillText(label,x,y,max)
  }
  function dot(x:number,y:number,r:number,color:string) {
    g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fillStyle=color;g.fill()
  }
  function poly(c:string,...p:number[]) {
    g.beginPath()
    for(let i=0;i<p.length;i+=2) g.lineTo(p[i],p[i+1])
    g.closePath();g.fillStyle=c;g.fill()
  }
  function wire(c:string,w:number,...p:number[]) {
    g.strokeStyle=c;g.lineWidth=w
    g.beginPath()
    for(let i=0;i<p.length;i+=2) g.lineTo(p[i],p[i+1])
    g.stroke()
  }
  // Theatre poster: a dancer under an Art Deco arch.
  begin(384,640,0,0,'#101334','#8f0727')
  const rays=45
  for(let i=0;i<rays;i++){
    const a=i/rays*Math.PI*2
    poly(i%3===0?'#841832':'#581335',192,325,192+460*Math.cos(a),325+460*Math.sin(a),192+460*Math.cos(a+.064),325+460*Math.sin(a+.064))
  }
  for(const r of [157,145,135]) {
    g.strokeStyle=gold;g.lineWidth=r===145?5:2
    g.beginPath();g.arc(192,292,r,Math.PI,2*Math.PI);g.stroke()
    for (const s of [-1,1]) wire(gold,2,192+s*r,292,192+s*r,520)
  }
  dot(192,292,123,'#ffad22')
  dot(192,292,108,'#feda8c')
  for(let i=0;i<54;i++)dot(192+150*Math.cos(.0581*i),292-150*Math.sin(.0581*i),2.1,'white')
  poly('#19061b',52,428,155,327,172,282,124,241,63,221,130,231,180,254,212,246,265,199,311,123,315,134,280,207,216,269,210,321,265,387,343,443,298,492,213,481,119,489)
  dot(186,232,23,'#19061b');dot(168,217,15,'#19061b')
  poly('#be1731',20,459,117,387,165,307,220,307,301,400,372,451,283,432,315,467,171,451,133,475,88,451)
  for(let i=0;i<6;i++)wire('#ff7739',3,169+i*9,316,96+34*i,419)
  text('A BROADWAY MUSICAL',192,54,291,25,gold,'bold')
  text('ROUGE',192,509,344,109,ivory,'bold','Georgia,serif')
  text('AT THE STAR THEATRE',192,584,301,24,gold,'bold')
  g.restore()
  // A geometric Manhattan skyline with moon, reflections and a bright spire.
  begin(384,640,384,0,'#200841','#183d88')
  dot(190,261,150,'#ff5488')
  for(let i=0;i<40;i++) {
    const p=(i*137)%383, top=278+(i*43)%107
    g.fillStyle=i%2?'#491f76':'#31276b';g.fillRect(p,top,33,150)
  }
  for(let i=0;i<20;i++){
    const p=i*20,y=298+128*Math.cos(2*Math.PI*i/20)**2+(i*13)%46
    const top=i===10?170:i===12?236:y
    g.fillStyle='#120b31';g.fillRect(p,top,20,500-top)
    wire('#170931',3,p+9,top-28,p+9,top+3)
    if(i===10){wire(ivory,4,p+9,top-88,p+9,top+15);dot(p+9,top-87,5,'white')}
    for(let k=0;k<(468-top)/9;k++)for(let j=0;j<3;j++)if((k+i+j*2)%5)dot(p+j*6+3,top+7+k*9,1.75,i%3===1?gold:'#58cdfc')
  }
  g.fillStyle='#120b31';g.fillRect(0,453,384,188)
  text('MIDNIGHT',192,501,352,74,'#f9dffa','900')
  text('I N   N E W   Y O R K',192,574,312,27,'#ff7fb6','bold')
  text('★   ★   ★   ★   ★',192,41,280,24,'#fff')
  g.restore()
  // A chromed earpiece, specified in profile.
  begin(384,640,768,0,'#1365df','#1b034a')
  for(let i=0;i<25;i++) {
    g.beginPath()
    g.ellipse(189,331,120+i*8,90+i*5,.91+i*.06,0,Math.PI*2)
    g.lineWidth=2.3;g.strokeStyle='#318bca';g.stroke()
  }
  g.save()
  g.translate(192,309);g.rotate(.29)
  for(const [r,c] of [[126,'#051832'],[111,'#6bf1ff'],[106,'#182748']] as const) {
    g.beginPath();g.arc(0,0,r,Math.PI-.16,2*Math.PI+.16);g.lineWidth=19;g.strokeStyle=c;g.stroke()
  }
  for(const s of [-1,1]) {
    g.save();g.translate(114*s,38);g.rotate(-s*.12)
    for(const [x,w,h,r,c] of [[0,76,148,35,'#081022'],[s*17,50,139,20,'#97efff'],[s*22,41,136,20,'#172e4a']] as const) {
      g.beginPath();g.roundRect(x-w/2,-h/2,w,h,r);g.fillStyle=c;g.fill()
    }
    g.restore()
  }
  g.restore()
  text('S O N I C',192,64,337,60,'white','900')
  text('FEEL',192,489,350,106,mint,'italic 900')
  text('MORE',192,570,350,107,'white','italic 900')
  g.restore()
  // Original graphic of a fruit and bubbles on a soft drink can.
  begin(384,640,1152,0,'#ef1745','#fc9a27')
  for(let j=0;j<92;j++)dot((j*97)%384,(j*271)%640,2+(j*5)%16,'#ffffff34')
  for(const [x,y] of [[52,305],[312,398],[279,144]]) {
    for(const [r,c] of [[86,'#ffa624'],[80,ivory],[74,'#ff692b']] as const)dot(x,y,r,c)
    for(let i=0;i<10;i++) wire(ivory,3,x,y,x+74*Math.cos(i*.628),y+74*Math.sin(i*.628))
  }
  g.save();g.translate(183,315);g.rotate(.21)
  const can=g.createLinearGradient(-84,0,84,0)
  for(const [z,c] of [[0,'#7a0b23'],[.16,'#e90033'],[.5,'#fe063b'],[.77,'#ff5855'],[.96,'#af0024']] as const)can.addColorStop(z,c)
  g.fillStyle=can;g.beginPath();g.roundRect(-84,-152,168,303,19);g.fill()
  for(const s of [-1,1]){wire(ivory,9,-71,s*150,71,s*150);wire('#ca7b6b',3,-70,s*145,70,s*145)}
  text('ZEST',0,-15,143,117,'#fff5bc','italic 900')
  text('C I T R U S',0,70,134,20,'#ffe66e','bold')
  g.restore()
  text('POP!',192,560,354,142,'white','italic 900')
  g.restore()

  begin(512,384,0,640,'#042435','#07687e')
  for(let i=0;i<35;i++) {
    const t=i*12
    wire('#08b8ac',3,-12,t,105,t,200,t-116,271,t-117,342,t-36,524,t-120)
  }
  poly('#001e32',0,211,512,118,512,292,0,368)
  text('7TH AVE.',256,238,449,102,mint,'italic 900')
  text('M A N H A T T A N',256,320,388,24,'white','bold')
  g.restore()
  begin(512,384,512,640,'#0d1127','#270a44')
  // Stacked translucent vinyl. Highlights are baked into the record,
  // equaliser and animated edge lighting are added in the LED program.
  for(let j=3;j>=0;j--) {
    const x=148+j*71
    dot(x,161,134,['#c11868','#7d2cd6','#1b68eb','#2fe6ef'][j])
    for(let i=1;i<22;i++) {
      g.beginPath();g.arc(x,161,51+i*3.7,0,Math.PI*2)
      g.strokeStyle='#07062c83';g.lineWidth=2;g.stroke()
    }
    dot(x,161,49,'#18082c');dot(x,161,7,'white')
  }
  text('S T E R E O',256,329,429,68,'white','900')
  g.restore()
  begin(512,384,1024,640,'#340126','#b30d46')
  for(let j=0;j<13;j++) {
    g.fillStyle=j%2?'#fa144b':'#dd0431'
    g.fillRect(0,114+17*j,512,17)
  }
  dot(256,174,143,'#ff8c2a')
  for(let i=0;i<80;i++){
    const x=(i*67)%521,y=263+24*Math.sin(i)
    wire('#ffdd81',3,x,y,x,y+88)
  }
  text('LIVE!',256,182,434,188,'#fff6c7','italic 900')
  text('B R O A D W A Y',256,333,342,34,'#ffe6b3','bold')
  g.restore()
  // Wide face on the theatre block, plus the moving ticker.
  begin(1536,256,0,1024,'#041338','#580e69')
  for(let i=0;i<84;i++) {
    const h=45+73*(1+Math.sin(i*.45))
    const c=i<39?'#466ddd':'#f346a6'
    g.fillStyle=c;g.fillRect(i*19,256-h,15,h)
  }
  poly('#120826',233,54,1291,17,1250,212,207,229)
  text('BROADWAY',768,124,1010,176,'#fff4d9','900')
  g.restore()
  const ribbons=[
    ['TIMES SQUARE   ◆   NEW YORK CITY   ◆   ','#101738','#ffce46'],
    ['MINSKOFF  THEATRE','#451520','#ffe38b'],
    ['FIND YOUR FREQUENCY','#121027','#31faff'],
    ['NO. 1   /   TIMES SQUARE','#0d0b1e','#ffffff'],
    ['TICKETS   ★   TICKETS','#d80d2f','#ffffff'],
    ['B R O A D W A Y','#2b0d27','#ffd4ed'],
  ]
  for(const [i,[label,paper,color]] of ribbons.entries()) {
    begin(512,128,(i%3)*512,1280+Math.floor(i/3)*128,paper)
    text(label,256,68,478,72,color,'900')
    g.restore()
  }
  const texture=new CanvasTexture(canvas)
  texture.name='Midtown theatre programmes and ticker tape'
  texture.anisotropy=8
  texture.colorSpace=SRGBColorSpace
  return {texture,cells}
}
