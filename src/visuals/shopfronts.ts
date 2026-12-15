import { CanvasTexture, SRGBColorSpace } from 'three'

type Painter = CanvasRenderingContext2D

export type Streetscape = 'jp' | 'fr' | 'us' | 'world'

// The glass, mullions, sunshades and parallax live in the material. This small
// atlas supplies only what is behind the storefronts and the display artwork.
const names = {
  jp: ['喫茶 夜行','STEREO','ラーメン 銀河','AO STUDIO','山田書店','MARKET 24','音楽堂','東京カメラ','HACHI','森の花','炭火焼 鳥','WEST HOTEL'],
  fr: ['CAFÉ LUMIÈRE','DISQUES','BISTROT ROUGE','ATELIER N°5','LIBRAIRIE','MARCHÉ','LE JAZZ','PHOTO PARIS','MAISON','FLEURISTE','BOULANGERIE','HÔTEL ODÉON'],
  us: ['NORTH COFFEE','STEREO','CANTEEN','GALLERY','CITY BOOKS','MARKET 24','NIGHT CLUB','CAMERA LAB','OUTPOST','FLORIST','PIZZA','WEST HOTEL'],
  world: ['ROAST','STEREO','BISTRO','STUDIO','BOOKS','MARKET 24','JAZZ','CAMERA','MERIDIAN','FLORA','KITCHEN','WEST HOTEL'],
}
const accents = ['#ff9663','#69e6f3','#ff4132','#e2e8f6','#f2ac53','#29ccb4','#fc557e','#6aa5ff','#d6e0cd','#96d787','#ff5c2f','#c798ff']

function shop(g: Painter, index: number, region: Streetscape) {
  let seed = (index+11)*615013
  const random = () => {
    seed = (Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  }
  const accent = accents[index]
  const cool = [1,3,5,7,11].includes(index)
  const base = cool ? '#132336' : '#311e1f'
  const lamp = cool ? '#ddf7ff' : '#fff2ce'
  const glow = cool ? '#719db3' : '#ffad66'
  const shelves = [1,4,5,7,9].includes(index)
  const rect = (x:number,y:number,w:number,h:number,fill:string) => {
    g.fillStyle=fill
    g.fillRect(x,y,w,h)
  }
  rect(0,0,512,256,base)
  const room = g.createLinearGradient(0,62,0,256)
  room.addColorStop(0,base)
  room.addColorStop(.30,glow)
  room.addColorStop(.73,base)
  room.addColorStop(1,'#111519')
  g.fillStyle=room
  g.fillRect(0,64,512,192)
  for (let i=0;i<4;i++) {
    const x = 23+121*i
    rect(x,103,106,101,base)
    if (shelves) {
      for (let row=0;row<4;row++) {
        const y = 124+row*21
        for (let j=0;j<15;j++) {
          const h = 8+random()*10
          const paint = ['#474e53',lamp,accent,glow,'#e5dac1','#77553b'][Math.floor(random()*6)]
          rect(x+3+j*6.45,y-h,2+random()*4,h,paint)
        }
        rect(x,y,105,3,'#a7987b')
        rect(x,y+3,105,2,lamp)
      }
    } else {
      rect(x+6,110,95,75,glow)
      rect(x+8,112,91,71,base)
      rect(x+18,120,31,55,accent)
      rect(x+24,123,24,48,lamp)
      for (let j=0;j<10;j++) rect(x+54,124+j*4.6,20+random()*23,1.5,glow)
    }
    rect(x+48,65,2,30+index%5*4,base)
    const bulb = g.createRadialGradient(x+50,96,0,x+50,96,40)
    bulb.addColorStop(0,lamp)
    bulb.addColorStop(1,'transparent')
    g.fillStyle=bulb
    g.fillRect(x+10,66,80,64)
    rect(x+34,93,32,7,lamp)
    if (!shelves) {
      rect(x,202,104,33,base)
      rect(x-3,198,110,6,glow)
      rect(x+4,201,98,3,lamp)
      for (let k=0;k<3;k++) {
        const stool=x+13+31*k
        rect(stool,210,20,7,'#140f12')
        rect(stool+8,215,4,18,'#140f12')
        rect(stool+2,232,16,2,'#140f12')
      }
    }
  }
  // Near posts and the door are independent of the shelving behind the glass.
  rect(0,64,512,10,base)
  rect(0,76,512,2,lamp)
  for (let j=0;j<=7;j++) {
    const x=7+71*j
    rect(x-2,72,6,184,'#182125')
    rect(x-2,72,1,184,'#aea798')
  }
  rect(225,112,62,125,'#221f23')
  rect(230,118,52,115, '#365060')
  rect(235,123,42,65,'#24303b')
  rect(239,135,34,16,accent)
  rect(270,178,3,25,lamp)
  rect(0,239,512,17,'#15191d')
  rect(0,239,512,2,'#a29279')
  const luminous = [2,5,7,10].includes(index)
  rect(0,0,512,63, luminous ? accent : base)
  rect(0,3,512,3,luminous ? lamp : accent)
  rect(0,56,512,3,accent)
  const label = names[region][index]
  g.textBaseline='middle'
  g.textAlign='center'
  g.fillStyle= luminous ? '#fffdf4' : accent
  g.font = (index%3===0 ? 'bold 37px Georgia, "Noto Serif CJK JP", serif' : '900 39px Arial, "Noto Sans CJK JP", sans-serif')
  g.fillText(label,256,32,371)
  for (const x of [28,484]) {
    rect(x-4,24,8,15,lamp)
    rect(x-8,27,16,9,lamp)
  }
}

/** Original prints in a 256×512 upright poster space. Two high-resolution
 * anchors and eight smaller prints occupy the same last row of the atlas. */
function poster(g: Painter, i: number, region: Streetscape) {
  g.translate(0,256)
  g.rotate(-Math.PI/2)
  const bg = ['#242668','#bc2820','#006378','#211453','#7f1f2b','#131b2b','#3c183b','#173754','#194443','#911623'][i]
  const ink = ['#ff9274','#ffcc7e','#0bced2','#9e74ff','#ff674b','#a79078','#ed5e91','#6285ef','#3ac69a','#edc046'][i]
  const gradient = g.createLinearGradient(0,0,256,512)
  gradient.addColorStop(0,bg)
  gradient.addColorStop(.7,ink)
  gradient.addColorStop(1,bg)
  g.fillStyle=gradient
  g.fillRect(0,0,256,512)
  const white='#fff4dd'
  function circle(x:number,y:number,r:number,tint:string) {
    g.fillStyle=tint
    g.beginPath()
    g.arc(x,y,r,0,Math.PI*2)
    g.fill()
  }
  if (i===0) {
    circle(128,202,91,white)
    for (let layer=0;layer<7;layer++) {
      g.fillStyle=layer%2 ? ink : bg
      g.beginPath()
      g.moveTo(0,449)
      for (let x=0;x<=256;x+=4) {
        const y=183+layer*36+.63*Math.abs(x-136)+Math.sin(x*.074+layer)*9+Math.sin(x*.25+layer)*3
        g.lineTo(x,y)
      }
      g.lineTo(256,480)
      g.fill()
    }
  } else if (i===1) {
    circle(128,206,90,white)
    for (let j=0;j<14;j++) {
      g.strokeStyle=j%2 ? ink : bg
      g.lineWidth=10
      g.beginPath()
      g.ellipse(128,246,98,39+j*4,.13*j+.21,0,Math.PI*2)
      g.stroke()
    }
  } else if (i===2) {
    circle(155,197,61,white)
    for (let row=0;row<5;row++) {
      g.lineWidth=7
      g.strokeStyle=row%2 ? white : bg
      g.beginPath()
      for(let x=0;x<=256;x++) g.lineTo(x,264+row*29+Math.sin(x*.031+row*.4)*22)
      g.stroke()
    }
    g.fillStyle=bg
    g.fill(new Path2D('M54 250 L113 134 L113 250Z M120 163 L174 237 L120 237Z'))
  } else if (i===3) {
    // Vinyl, with a raking specular strip and a contrasting label.
    circle(111,255,132,bg)
    for(let r=55;r<130;r+=9) {
      g.strokeStyle=ink; g.lineWidth=3
      for(const a of [.61,3.58]) {
        g.beginPath();g.arc(111,255,r,a,a+.58);g.stroke()
      }
    }
    circle(111,255,42,white)
    circle(111,255,9,ink)
    g.strokeStyle=white;g.lineWidth=8
    g.stroke(new Path2D('M240 129 L206 301 L171 343'))
  } else if (i===4) {
    for(let n=0;n<4;n++) {
      g.save()
      g.translate(128,178+n*58)
      g.fillStyle=n<3?white:ink
      g.fill(new Path2D('M-98 23 L-9 -39 H9 L98 23 H53 L0 -8 L-53 23Z'))
      g.restore()
    }
  } else if (i===5) {
    // A watch face with radial index marks.
    g.fillStyle=bg
    g.fillRect(70,105,116,311)
    circle(128,260,112,white)
    circle(128,260,105,bg)
    g.save()
    g.translate(128,260)
    g.fillStyle=ink
    for (let mark=0;mark<12;mark++) {g.fillRect(-4,-96,8,21);g.rotate(Math.PI/6)}
    g.strokeStyle=white;g.lineWidth=8;g.stroke(new Path2D('M-52 -26 L0 0 L66 -50'))
    g.restore()
  } else if (i===6) {
    for(let n=0;n<17;n++){
      const a=n*Math.PI/8.5
      g.fillStyle=n%3===0?white:ink
      g.beginPath()
      g.ellipse(128+Math.cos(a)*69,250+Math.sin(a)*69,74,17,a+.32,0,Math.PI*2)
      g.fill()
    }
    circle(128,250,36,bg)
  } else if (i===7) {
    g.fillStyle=white
    g.fill(new Path2D('M12 304 L135 124 L206 124 L138 229 L242 229 L85 401 L115 304Z'))
  } else if (i===8) {
    circle(128,258,102,bg)
    for(let n=0;n<5;n++) {
      g.strokeStyle=n%2 ? ink : white
      g.lineWidth=9
      g.beginPath(); g.arc(128,258,32+20*n,.28*n,3.91+.28*n);g.stroke()
    }
  } else {
    g.fillStyle=white
    g.font='italic bold 170px Georgia,serif'
    g.textAlign='center'
    g.fillText('24',128,310,245)
  }
  g.fillStyle=white
  g.textAlign='center'
  g.textBaseline='middle'
  g.font=i===5 || i===6 ? 'italic bold 51px Georgia, serif':'900 49px Arial, sans-serif'
  g.fillText(['FUJI','PULSE','SURF','ECHO','RISE','Tempo','Iris','BOLT','NOVA','DAILY'][i],128,63,229)
  g.font='bold 24px Arial, "Noto Sans CJK JP", sans-serif'
  const text = region==='jp'
    ? ['富士の旅','音楽祭','青い海','都市の波','未来へ','刻む時間','桜の季節','電気都市','新世界','営業中']
    : ['SUMMIT','LIVE TOUR','AIR & SEA','MIDNIGHT','SKY RUN','AUTOMATIC','IN BLOOM','ELECTRIC','THE SHOW','OPEN LATE']
  g.fillText(text[i],128,459,229)
  g.fillRect(20,102,216,3)
  g.fillRect(20,421,216,3)
}

export function makeShopfronts(region: Streetscape) {
  if (typeof window === 'undefined') return null
  const sheet = document.createElement('canvas')
  sheet.width=2048
  sheet.height=1024
  const g = sheet.getContext('2d')!
  // On a device without Japanese glyphs the international lettering is still legible.
  g.font = 'bold 36px "Noto Sans CJK JP",sans-serif'
  const hasJapanese = g.measureText('渋').width !== g.measureText('\u{10ffff}').width
  if (region==='jp' && !hasJapanese) {
    // A full ideographic advance can equal .notdef. Compare the outlines too.
    const glyph = (letter: string) => {
      g.clearRect(0,0,50,50)
      g.fillText(letter,0,40)
      return g.getImageData(0,0,50,50).data
    }
    const first=glyph('渋'), second=glyph('谷')
    if (first.every((value,i)=>second[i]===value)) region='world'
  }
  for (let i=0;i<16;i++) {
    g.save()
    g.translate((i%4)*512,Math.floor(i/4)*256)
    g.beginPath()
    g.rect(0,0,512,256)
    g.clip()
    if (i<12) shop(g,i,region)
    else if (i<14) poster(g,i-12,region)
    else for (let j=0;j<4;j++) {
      g.save()
      g.translate((j%2)*256,(1-Math.floor(j/2))*128)
      g.scale(.5,.5)
      g.beginPath()
      g.rect(0,0,512,256)
      g.clip()
      poster(g,2+(i-14)*4+j,region)
      g.restore()
    }
    g.restore()
  }
  const atlas = new CanvasTexture(sheet)
  atlas.name='Storefronts and illuminated screens'
  atlas.colorSpace=SRGBColorSpace
  // Atlas UVs clamp to a strip along each jamb. A zero derivative on one
  // axis can produce non-finite anisotropic taps on WebKit. Keep trilinear
  // mip filtering for prints and reserve anisotropy for road surfaces.
  return atlas
}
