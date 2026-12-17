import type { Place, Portal } from '../map/types'
import type { Label } from '../workers/locality'
import type { DetailKit } from './detailKit'

const shadow = 0x202731, slate = 0x374650, aluminum = 0xa9bbc5, ivory = 0xefdfc7
const flowers = [0xdd876b,0xf8d288,0xd28d98,0xb4d76c]
const plant = [0x497936,0x326549,0x639145,0x236452]

export function subway(k: DetailKit, p: Portal, region: string) {
  const w = p.width*.5, d = p.length*.5
  k.frame(p.x,p.z,p.tx,p.tz)
  const slot = k.signs.add(p.name ? p : {name:'Metro'}, 'metro', region)
  const color = region==='paris' ? 0x305c4c : 0x23568c
  k.box(0,3.23,d+.036,p.width+.1,.696,.174,slate,.48)
  if (slot>=0) k.box(0,3.24,d+.13,p.width-.062,.61,.041,0xffffff,0,1.35,slot)
  k.box(0,2.88,d-.52,p.width-.37,.048,.12,0xd4fcf6,.17,2.8)
  k.box(0,3.35,0,p.width-.39,.06,.24,0xe4fbff,0,1.86)
  k.box(0,1.97,-d+.173,p.width-.47,1.29,.12,0x142638,.45)
  k.box(0,2.3,-d+.26,p.width-.62,.039,.068,0xfaf7f1,0,1.18)
  for (let i=0;i<10;i++) {
    const t = (i+.5)*.1, y = .55+.24*t
    k.box(0,y,(1-2*t)*(d-.28),p.width-.46,.063,(p.length-.56)*.097,0x282f34,.37)
    k.box(0,y+.021,(1-2*t)*(d-.28)+.048*p.length,p.width-.46,.021,.048,0x94a29d,.7)
  }
  for (const s of [-1,1]) {
    k.box(s*(w-.16),1.42,0,.069,.079,p.length-.1,aluminum,.88)
    k.box(s*w,3.46,0,.22,.27,p.length+.18,color,.37)
    k.box(s*w,1.02,0,.144,.12,p.length,aluminum,.61)
    for (let i=0;i<6;i++) {
      k.box(s*(w-.088),2.029,(i/5-.5)*(p.length-.48),.063,2.63,.068,aluminum,.72)
    }
    k.box(s*(w-.35),1.165,0,.05,.067,p.length,aluminum,.95,0,-1,.043)
  }
  for (let i=0; i<=4; i++) k.box(0,3.694,(i/4-.5)*p.length,p.width+.13,.069,.083,slate,.38)
  k.frame(p.x,p.z,-p.tx,-p.tz)
  k.box(0,.981,d,p.width,.83,.184,slate,.45)
  k.box(0,3.33,d,p.width+.165,.464,.17,color,.69)
  if (slot>=0) k.box(0,2.91,d+.056,p.width-.17,.598,.092,0xffffff,0,1.36,slot)
  for (const s of [-1,1]) k.box(s*(w-.11),2.05,d+.078,.11,2.47,.077,aluminum,.82)
  k.box(0,2.01,d+.044,p.width-.42,1.1,.102,0x204365,.69)
  for (let i=0;i<8;i++) k.box(0,1.543+i*.14,d+.11,p.width-.48,.044,.056,slate,.51)
  for (const s of [-1,1]) {
    k.frame(p.x,p.z,s*p.tz,-s*p.tx)
    k.box(0,3.218,w+.027,p.length,.315,.13,slate,.63)
    k.box(0,3.108,w+.11,p.length-.12,.036,.045,0xe7faff,.04,2.17)
    if (slot>=0) k.box(0,3.347,w+.103,Math.min(2.7,p.length-.2),.542,.038,0xffffff,0,1.185,slot)
  }
}

/** A cantilevered street blade and its mast. Japanese plates face traffic,
 * Parisian and North American plates are parallel to the named street. */
export function blade(k: DetailKit, label: Label, region: string, y: number, side: number) {
  const slot = k.signs.add(label,'street',region)
  if (slot < 0) return
  const width = region==='tokyo' ? 2.74:2.14
  const h = width*.24
  const x = (width/2+.086)*side
  k.box(0,y+1.82,0,.097,4.1,.097,slate,.71)
  k.box(0,y+.25,0,.17,.68,.17,shadow,.43)
  for (const t of [.48,.559]) k.box(0,y+t,0,.176,.049,.176,0xf3af43,.1,.2)
  k.box(x,y+3.57,0,width+.064,h+.05,.105,aluminum,.7)
  k.box(x,y+3.57,.061,width,h,.042,0xffffff,.02,.6,slot)
  k.box(side*.38,y+3.04,0,.85,.059,.06,slate,.77,0,-1,0,.59*side)
}

export function busStop(k: DetailKit, p: Place, region: string, y: number) {
  const metro=p.kind==='metro'
  const slot=k.signs.add(p.name?p:{name:metro?'Metro':'Bus'},metro?'metro':'bus',region)
  k.box(0,y+1.35,0,.078,2.91,.091,slate,.78)
  k.box(0,y+.18,0,.195,.44,.19,slate,.49)
  k.box(0,y+2.6,0,1.57,.485,.117,shadow,.66)
  if (slot>=0) k.box(0,y+2.6,.071,1.51,.417,.027,0xffffff,0,.69,slot)
  k.box(.176,y+1.59,0,.499,.814,.134,shadow,.56)
  k.box(.176,y+1.59,.069,.434,.743,.021,0xf3e8cb,.06,.43)
  for (let i=0;i<8;i++) k.box(.176,y+1.89-i*.086,.085,.386,.023,.016,i===0 ? 0xcb5339 : 0x648092)
}

export function planter(k: DetailKit, x: number, y: number, z: number, salt: number) {
  k.box(x,y+.21,z,1.52,.47,.58,0x62544a,.16)
  k.box(x,y+.089,z,1.58,.137,.63,slate,.47)
  k.box(x,y+.44,z,1.6,.091,.647,0xb4aea0,.26)
  k.box(x,y+.49,z,1.46,.053,.527,0x443229)
  for (let i=0; i<7; i++) {
    const t = Math.sin((i+salt)*71)
    k.box(x+(i-3)*.204,y+.57+t*.075,z+.056*t,.3,.25,.476,plant[(i+salt)%4],0,0,-1,t*.27,t*.41)
    if (i%2) k.box(x+(i-3)*.204,y+.72+t*.082,z+.07,.125,.09,.117,flowers[(i+salt)%4],0,0,-1,0,t*.69)
  }
}

export function bench(k: DetailKit, x: number, y: number, z: number) {
  for (const sign of [-1,1]) {
    k.box(x+sign*.76,y+.208,z,.067,.428,.432,slate,.655)
    k.box(x+sign*.76,y+.638,z-.236,.059,.523,.067,slate,.72,0,-1,-.14)
    k.box(x+sign*.76,y+.078,z,.12,.115,.517,shadow,.63)
  }
  for (let i=0;i<5;i++) k.box(x,y+.432,z+(i-2)*.091,2,.052,.081,i%2?0x986743:0xb87d55,.1)
  for (let i=0;i<3;i++) k.box(x,y+.672+i*.109,z-.238-i*.017,2,.086,.054,0xb87d55,.07,0,-1,-.14)
}

export function rail(k: DetailKit, y: number, length: number, postColor: number) {
  const n = Math.max(2,Math.round(length/2))
  for (let i=0;i<=n;i++) {
    const u=(i/n-.5)*length
    k.box(u,y+.424,0,.073,.886,.073,postColor,.69)
    k.box(u,y+.059,0,.154,.156,.15,slate,.4)
    k.box(u,y+.804,0,.084,.048,.084,ivory,.16,.36)
  }
  for (const h of [.39,.721]) k.box(0,y+h,0,length,.047,.046,postColor,.72)
}

export function dispenser(k: DetailKit, x: number, y: number, z: number, red: boolean) {
  const body = red ? 0xaf211d : 0xccccbc
  k.box(x,y+.969,z,1.04,1.907,.644,body,.4)
  k.box(x,y+.091,z,.945,.18,.67,shadow,.23)
  k.box(x,y+.29,z+.33,.805,.173,.036,shadow,.64)
  k.box(x,y+1.49,z+.338,.94,.792,.029,0xdbeefa,.09,1.78)
  for (let r=0;r<3;r++) {
    for (let i=0;i<8;i++)
      k.box(x+(i-3.5)*.113,y+1.754-r*.248,z+.369,.074,.159,.053,
        [0xc52616,0x2785c4,0x5b954d,0xc89023,0x293544][(i+r*3)%5],.39,.65)
    k.box(x,y+1.64-r*.248,z+.381,.937,.042,.06,shadow,.61)
  }
  k.box(x+.28,y+.891,z+.343,.216,.26,.068,slate,.69)
  k.box(x+.28,y+.922,z+.38,.152,.051,.024,0x9cdceb,.39,1)
  k.box(x-.16,y+.72,z+.333,.57,.084,.025,ivory,.09,.54, -1,0,.15)
}
