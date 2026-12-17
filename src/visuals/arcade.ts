import type { Place } from '../map/types'
import { bayWindows } from './bayWindows'
import type { DetailKit } from './detailKit'

export interface FacadeRun {
  x: number; z: number; nx: number; nz: number
  from: number; to: number; length: number
  base: number; top: number; height: number; seed: number
  distance: number; nearest: number; clearance?: number; attic?: boolean; datum?:number; parcel?:number; era?:number
}

const iron = 0x2b3945, bronze = 0x816149, silver = 0x9baeb6
const tints = [0x23565b,0x863b33,0x334365,0x995a34,0x37434c]
const random = (s: number) => ((s*251+83)&1023)/1024
const paint = (s: number) => tints[s%tints.length]

/** Tectonic details match the spacing used in facades.ts. The original
 * unfurled wall survives tile cuts, so no extra bay begins at a tile edge. */
export function arcade(k: DetailKit, w: FacadeRun, region: string, nearby: Place[], used: Set<Place>) {
  const { x,z,nx,nz,base,top,height,length,seed,distance } = w
  const paris = region === 'paris', ny = region === 'new-york'
  const parcel=w.parcel??0,residence=(parcel&128)!==0, floors=parcel&63
  const extra=residence?.11:.74
  const storey = floors>1?(height-extra)/floors:Math.max(3,Math.min(4.25,height/Math.max(1,Math.round(height/3.53))))
  const lobby = Math.min(height,storey+extra)
  const style = random(seed)
  const curtain = parcel?w.era===3:height>26 && ((!paris && style<(ny ? .44 : .56)) || height>85)
  const stone = parcel?w.era===2:paris || style>.69
  const wall = paris ? 0xd0b99a : stone ? 0xb49a83 : curtain ? 0x405668 : 0x84898b
  const trim = paris ? 0xbca587 : seed%4===0 ? bronze : iron
  const near = distance < 38
  const confined = (w.clearance ?? distance) < 1.42
  const from = Math.max(w.from,w.nearest-52), to = Math.min(w.to,w.nearest+52)
  const mid = .5*(from+to), span = to-from
  if (span < .5) return
  k.frame(x,z,nx,nz,w.datum)
  if(residence){
    if(w.era===1)bayWindows(k,w,storey,lobby,from,to)
    return
  }
  if (base < .65 && top > lobby-.4) {
    k.box(mid,.31,.058,span,.59,.16,0x4d4a49,.18)
    k.box(mid,lobby,.15,span,.26,.34,wall,.23)
    k.box(mid,lobby+.16,.24,span,.071,.53,trim,.64)
    if (near) k.box(mid,lobby-.18,.064,span,.122,.161,0x222733)
    const n = Math.max(1,Math.round(length/8.1)), width = length/n
    for (let i=Math.max(0,Math.floor(from/width)); i<Math.min(n,Math.ceil(to/width)); i++) {
      if (k.available < 108) return
      const left = i*width, right = left+width
      if (left < w.from-.06 || right > w.to+.06) continue
      const u = left+width*.5, bay = width*.898
      const salt = seed+i*101
      const lit = salt%4>0
      const bayClose = near && Math.abs(u-w.nearest)<28
      const shelf=k.grade?.elevation(x+nz*u,z-nx*u)??0
      const below=(w.datum??0)-shelf
      if(!parcel && below>2.91 && w.datum!==undefined) {
        const landing=w.datum-Math.max(1,Math.round(below/lobby))*lobby
        k.frame(x,z,nx,nz,landing)
        k.box(u,lobby-.11,.21,bay+.17,.236,.52,trim,.51)
        k.box(u,lobby-.275,.315,bay*.92,.06,.112,0xffe2ae,.13,lit?1.7:.26)
      }else k.frame(x,z,nx,nz,w.datum)
      const paneHeight = lobby*.67
      // Load-bearing piers, projecting slab and steel kickplates.
      for (const s of [-1,1]) {
        const j = u+s*(bay*.5+.019*width)
        k.box(j,lobby*.5,.096,width*.044,lobby,.236,wall,.11)
        if (bayClose) {
          k.box(j,.53,.138,width*.049,.86,.289,trim,.46)
          k.box(j,lobby-.28,.147,width*.056,.34,.299,trim,.43)
        }
      }
      k.box(u,paneHeight+.14,.11,bay,.115,.238,trim,.68)
      if (bayClose) {
        k.box(u,.565,.121,bay,.12,.28,trim,.41)
        for (const s of [-1,1]) {
          // Framed sliding doors, real handles and a recessed threshold.
          k.box(u+s*bay*.107,paneHeight*.5+.25,.076,.074,paneHeight-.23,.127,trim,.74)
          k.box(u+s*.087,1.47,.163,.032,.56,.064,silver,.88)
          for (const t of [.265,.43]) k.box(u+s*bay*t,paneHeight*.5+.25,.065,.047,paneHeight-.23,.095,trim,.68)
        }
        if (!confined) k.box(u,.48,.229,bay*.265,.15,.49,0x9a8c7e,.18)
        k.box(u,paneHeight-.32,.085,bay*.23,.079,.12,trim,.77)
        k.box(u,paneHeight-.06,.14,bay*.91,.028,.128,0xffdeaa,.09,lit?2.6:1)
      }
      const shopX = x+nz*u, shopZ = z-nx*u
      let shop: Place | undefined, best = 12.5
      for (const p of nearby) {
        if (used.has(p) || !p.name || !['shop','food','cafe','stay'].includes(p.kind)) continue
        const dx = p.x-shopX, dz = p.z-shopZ
        const score = Math.hypot(dx,dz)+.66*Math.abs(dx*nz-dz*nx)
        if (score < best && dx*nx+dz*nz < 3.5) { best = score; shop = p }
      }
      const awning = !confined && (paris || salt%6<2) && bay>3.1 && top>4.2
      if (shop && bay>2.65 && distance<71) {
        const slot = k.signs.add(shop,shop.kind==='cafe' || shop.kind==='food' ? 'cafe':'shop',region)
        if (slot >= 0) {
          used.add(shop)
          const h = lobby-paneHeight-.3
          k.box(u,lobby-h*.5-.12,.1,bay,h,.2,trim,.38)
          k.box(u,lobby-h*.5-.12,.212,bay*.99,h*.91,.04,0xffffff,0,1.23,slot)
        }
      }
      if (awning) {
        const fabric = paint(salt)
        k.box(u,paneHeight+.03,.667,bay,.089,1.38,fabric,0,0,-1,.229)
        k.box(u,paneHeight-.207,1.327,bay,.208,.065,fabric)
        k.box(u,paneHeight-.285,1.363,bay,.026,.028,0xf1daa3)
        if (bayClose) {
          for (let j=0;j<8;j++) {
            const strip = u+bay*((j+.5)/8-.5)
            k.box(strip,paneHeight+.078,.673,bay*.033,.018,1.373,0xe0cfac,0,0,-1,.229)
          }
          for (const s of [-1,1]) k.box(u+s*bay*.42,paneHeight-.27,.654,.05,.048,1.24,iron,.35,0,-1,-.228)
        }
      } else if (!confined && (salt%3===1 || curtain)) {
        k.box(u,paneHeight+.12,.536,bay,.101,1.09,trim,.64)
        k.box(u,paneHeight+.145,1.077,bay,.091,.055,silver,.63)
        k.box(u,paneHeight+.049,.9,bay*.92,.037,.08,0xffe5b2,.17,lit ? 1.65 : .5)
        for (const s of [-1,1])
          k.box(u+s*bay*.35,paneHeight+.52,.54,.028,.027,1.26,silver,.74,0,-1,.618)
      }
    }
  }
  k.frame(x,z,nx,nz,w.datum)
  if (height < lobby+1.6 || top < lobby+.45) return
  const first = Math.max(lobby,base), last = Math.min(top,near?31:19)
  const signWide = Math.min(length*.79,10.6,(height-lobby-.6)*.63)
  const signHigh = signWide*1.46, signBase = lobby+.24
  const signStart = (length-signWide)*(.12+.76*random(seed+13))
  const chance = paris?.028:ny?.59:region==='tokyo'?.49:.18
  const ad = length>5 && height>10 && random(seed+Math.floor(length)+37)<chance
  const reachesAd = (u:number,y:number) => ad && y<signBase+signHigh+.15 &&
    y>signBase-.25 && u>signStart-.14 && u<signStart+signWide+.14
  if (ad && signStart>=from && signStart+signWide<=to && base<signBase && top>signBase+signHigh-.18) {
    const x = signStart+signWide/2, y = signBase+signHigh/2
    for (const s of [-1,1]) {
      k.box(x+s*signWide*.493,y,.082,.17,signHigh+.12,.2,iron,.61)
      k.box(x,y+s*signHigh*.494,.10,signWide,.185,.248,iron,.68)
    }
    k.box(x,signBase-.12,.264,signWide+.31,.139,.544,trim,.75)
    if (near) for (let i=-1;i<=1;i++) {
      k.box(x+signWide*.33*i,signBase-.138,.473,.44,.23,.2,iron,.6)
      k.box(x+signWide*.33*i,signBase-.021,.478,.38,.041,.117,0xc0e5ff,.2,2.7)
    }
  }

  const bays = Math.max(1,Math.round(length/(curtain?1.64:stone?2.59:2.06)))
  const cell = length/bays
  if(w.attic && span>3.3 && top>8 && k.available>125) {
    // Standing zinc cheeks and arched caps projected from the pitched
    // volume. The wall frame remains continuous through tile boundaries.
    const zinc=0x5b6976, lead=0x818a8c, reveal=0x293740
    k.box(mid,top-.04,.233,span,.28,.524,wall,.23)
    k.box(mid,top-.255,.16,span,.134,.328,trim,.31)
    k.box(mid,top+.142,.273,span,.105,.43,zinc,.49)
    for(let b=0;b<bays && k.available>116;b++){
      const u=(b+.5)*cell
      if(u<from+.73 ||u>to-.73||u<1||u>length-1)continue
      const glass=(seed+b)%6===1?0xebbc80:0x374758
      k.box(u,top+1.078,-.56,1.31,1.815,1.156,zinc,.4)
      k.box(u,top+1.11,.026,1.105,1.662,.073,reveal)
      k.box(u,top+1.13,.072,.942,1.462,.04,glass,.27,glass===0xebbc80?1.4:0)
      k.box(u,top+.365,.12,1.39,.123,.369,lead,.47)
      for(const s of [-1,1]){
        k.box(u+s*.34,top+2.085,-.51,.802,.151,1.58,lead,.57,0,-1,0,-.406*s)
        if(near)k.box(u+s*.584,top+1.076,.082,.105,1.684,.186,lead,.46)
      }
      if(near){
        k.box(u,top+1.115,.108,.04,1.5,.035,trim,.25)
        k.box(u,top+1.355,.11,1.01,.043,.038,trim,.25)
      }
    }
    if (span>8 && from<1 && k.available>120) {
      k.box(1.956,top+2.84,-1.818,1.327,2.353,.667,0x9e7c63,.1)
      k.box(1.956,top+4.045,-1.818,1.48,.199,.82,0xb59e86,.1)
      for(let j=0;j<4;j++)k.box(1.454+j*.332,top+4.33,-1.818,.236,.423,.225,0xb36244,.01)
    }
  }
  const run = (y:number, v:number, h:number, d:number, color:number, metal:number) => {
    const strip = (l:number,r:number) => { if (r>l) k.box((l+r)/2,y,v,r-l,h,d,color,metal) }
    if (ad && y<signBase+signHigh && y>signBase-.05) {
      strip(from,Math.min(to,signStart))
      strip(Math.max(from,signStart+signWide),to)
    } else strip(from,to)
  }
  for (let i=0;i<9 && k.available>130;i++) {
    const y=lobby+i*storey
    if (y > last) break
    if (y < first-.1) continue
    const sill = y + storey*(paris?.09:curtain?.079:stone?.185:.247)
    if (sill > top-.08) break
    const gallery = paris && (i===1 || i===4)
    const ext = gallery?.83:curtain?.103:.226
    run(sill-.1,ext/2,.19,ext+.02,wall,.25)
    if (near) run(sill-.224,ext*.41,.063,ext*.91,trim,.57)
    if (gallery || (paris && near && i<4)) {
      run(sill+.876,ext-.07,.061,.066,iron,.48)
      run(sill+.117,ext-.07,.042,.052,iron,.4)
      for (let u=Math.ceil(from/.335)*.335;u<to && k.available>100;u+=.335)
        if (!reachesAd(u,sill)) k.box(u,sill+.44,ext-.07,.032,.88,.037,iron,.37)
    }
  }
  const step = curtain || near || paris ? 1 : 2
  for (let i=Math.ceil(from/(cell*step))*step;i<=bays && k.available>76;i+=step) {
    const u=cell*i
    if (u > to) break
    const bottom = reachesAd(u,first+.36) ? signBase+signHigh+.15 : first
    if (bottom>=last) continue
    const pillar = i===0 || i===bays || (ny && i%3===0)
    k.box(u,(last+bottom)/2,pillar?.116:.051,pillar?.29:curtain?.063:.115,last-bottom,
      pillar?.24:.13,curtain ? trim : wall,curtain?.74:.16)
    if (near && pillar && !paris)
      k.box(u,(last+bottom)/2,.251,.054,last-bottom,.044,silver,.65)
  }
}
