import { AvenueTrees } from './avenueTrees'
import { eastStreet,stationSites } from './meiji'
import { routeSigns } from './shutoWorks'
import { skywalk } from './skywalk'
import { ironwork } from './ironwork'
import { crossingWear } from './crossingWear'
import type { LampField } from './groundLight'
import { Group } from 'three'
import fronts from '../data/shibuya-fronts.json'
import { frontage, Marquee } from './marquee'
import { Structure } from './structure'
import { tokyoPosters } from './tokyoPosters'
import { Cafe,bindingDetails } from './shopFittings'
import { Showroom } from './showroom'
import { crane } from './origami'

type Key=keyof typeof fronts
type Edge=readonly [number,number,number,number]
type Wall=ReturnType<typeof frontage>
type Shop={x:number;z:number;r:number;warm:boolean;power:number}
const charcoal=0x1e272e,silver=0xa3aeb1,ivory=0xe3e6e4,steel=0x465360,bronze=0xb68849
const gold=0xffcc71,cream=0xffedce,cyan=0x72c9ff,ice=0xd1efff,scarlet=0xda292e
const covers=[0xd53437,0x3d6e93,0x225c4c,0xe1a84d,0xfeebc4,0xc0563c,0xe5dfd3,0x598c97,0x384454,0xae9154]
const edges=(k:Key)=>fronts[k].edge as unknown as Edge
const keys=Object.keys(fronts) as Key[]

/** At ground level the plane in the wall acts as the back of a display
 * case. All foreground shelves, jackets, doors and pendants have depth.
 * Only the finer pieces are withdrawn on Fast and at street-block LOD. */
function bookshop(f:Wall,at:number,w:number,floor:number,seed:number) {
  f.bar(at,floor+1.04,.34,w,1.8,.16,0x704629)
  for(const end of [-1,1])f.bar(at+end*(w*.5-.056),floor+1.13,.49,.13,1.97,.42,0x975e37)
  for(let j=0;j<4;j++){
    const v=floor+.24+j*.48
    f.bar(at,v,.5,w,.063,.46,0x523325)
    f.bar(at,v+.028,.72,w,.036,.046,bronze)
    const n=Math.max(3,Math.floor((w-.2)/.129))
    for(let i=0;i<n;i++){
      const key=i*31+seed*16+j*43
      const h=.249+.105*Math.sin(key)**2,d=(w-.23)/n
      f.bar(at+(i-(n-1)/2)*d,v+.038+h*.5,.564,d*.941,h,.274+.022*Math.cos(key),covers[key%covers.length],.32,-1-key%19)
    }
  }
  f.bar(at,floor+2.056,.506,w,.081,.4,bronze)
  f.bar(at,floor+2.006,.66,w-.069,.05,.068,cream,1.54)
}

function pendants(f:Wall,u:number,base:number,w:number,china:Cafe) {
  f.bar(u,base+1.12,.605,w-.2,.112,.58,0x995a36)
  for(let i=-1;i<=1;i++) {
    const x=u+i*w*.264
    const [sx,sz]=f.at(x,.638)
    china.add(sx,sz,base+1.176,f.yaw-.44+i*.24)
    f.bar(x,base+.769,.327,.424,.082,.295,0x603629)
    f.bar(x,base+.918,.211,.403,.295,.068,0x91572f)
    f.bar(x,base+.425,.32,.061,.692,.076,bronze)
    for(const sign of [-1,1])
      f.bar(x+sign*.157,base+.586,.758,.051,1.08,.056,charcoal)
  }
}
function door(f:Wall,u:number,w:number,h:number) {
  const width=Math.min(2.91,w-.19)
  for(const sign of [-1,1]) {
    f.bar(u+sign*.5*width,1.65,.66,.117,2.71,.243,silver)
    f.bar(u+sign*.026,1.65,.649,.045,2.66,.127,silver)
    f.bar(u+sign*width*.25,.53,.643,width*.47,.16,.156,steel)
    for(const y of [1.19,1.66])f.bar(u+sign*.176,y,.78,.046,.058,.198,charcoal)
    f.bar(u+sign*.176,1.42,.864,.049,.62,.048,bronze)
    f.bar(u+sign*width*.236,1.37,.68,width*.384,.065,.04,cream,.18)
  }
  f.bar(u,3.03,.688,width+.08,.17,.42,steel)
  f.bar(u,2.924,.885,width-.038,.047,.082,cream,1.71)
  f.bar(u,.393,.664,width+.12,.095,.9,steel)
  f.bar(u,h-.078,.646,w-.08,.086,.51,charcoal)
}
function cases(m:Structure,detail:Structure,glass:Showroom,shops:Shop[],key:Key,china:Cafe) {
  const {height,tones}=fronts[key]
  const f=frontage(edges(key),m),fine=frontage(edges(key),detail)
  const {len,at,bar}=f
  const east=key.startsWith('books')
  const magnet=key.startsWith('magnet')
  const cafe=key.startsWith('corner')
  const bank=key.startsWith('bank')
  const brass=cafe||key==='booksSide'
  const metal=brass?bronze:magnet?charcoal:silver
  const n=Math.max(2,Math.round(len/(brass?3.14:3.71)))
  const bay=len/n
  const wall=cafe?0xd6cbba:magnet?0x4d5054:bank?0x425c70:0x6c818d
  const tall=east?5.85:magnet?4.86:4.03
  const count=tones.length,step=(height-tall)/(count-1)
  // The survey colours already contain shadows. Blend them towards a
  // neutral finish rather than applying their baked contrast twice.
  bar(len*.5,height*.5,.058,len+.14,height,.218,wall)
  bar(len*.5,.221,.413,len+.29,.52,.922,steel)
  for(let j=0;j<count;j++){
    const lower=j?tall+(j-1)*step:.405
    const h=j?step:tall-.405
    const tint=tones[j]?Number.parseInt(tones[j],16):wall
    const band=j?Math.min(cafe?.96:1.39,h*.318):.77
    const outer=j?(east?.49:cafe?.557:.43):.947
    bar(len*.5,lower+h-band*.5,.26,len+.08,band,.501,tint)
    bar(len*.5,lower+h-.114,.413,len+.195,.175,.342,metal)
    bar(len*.5,lower+.065,.36,len+.14,.123,.28,metal)
    if(j===0 || j===1 && east) {
      bar(len*.5,lower+h-band-.07,.698,len+.113,.145,1.289,charcoal)
      bar(len*.5,lower+h-band-.129,1.304,len+.046,.058,.04,brass?gold:cream,1.25)
    }
    if(j && (key==='books'||key==='booksSide') && lower>=10.75 && lower+h<=40.023)continue
    if(j && key==='magnet' && lower>5 && lower+h<=31)continue
    if(j && key==='bank' && lower>9 && lower+h<29)continue
    if(j && key==='magnetWest' && j>1) {
      bar(len*.5,lower+(h-band)*.5,.28,len,h-band,.24,tint)
      for(let i=0;i<6;i++)bar(len*.5,lower+i*(h-band)/6,.473,len+.041,.106,.205,0x737f82)
      continue
    }
    const roomHeight=h-band-.07
    const [x,z]=at(len*.5,.196)
    const light=j===0?.934:cafe&&j<3?.847:east&&j===1?.89:.14+.43*Math.cos(len*4+j)**6
    glass.pane(x,lower+roomHeight*.5,z,f.yaw,len,roomHeight,tint,east?12:8.24,light,j===0||j===1&&(east||cafe))
    for(let i=0;i<=n;i++) {
      const u=i*bay
      bar(u,lower+.5*(h-band),outer*.64,i===0||i===n?.264:.143,h-band+.08,outer*.85,metal)
      if(i===n)continue
      const a=u+.5*bay
      const lit=brass||key==='parlour'
      if(!j){
        const [sx,sz]=at(a,1.5)
        shops.push({x:sx,z:sz,r:5.56,warm:lit||east,power:100})
        if(i===Math.floor(n*.5))door(fine,a,bay,h)
        else if((east||key==='parlour') && i%2===0)bookshop(fine,a,bay*.8,lower,i+1)
        else if(cafe||key==='booksSide')pendants(fine,a,lower,bay,china)
        else {
          fine.bar(a,lower+.4,.44,bay*.8,.73,.474,wall)
          for(let k=-1;k<=1;k++){
            const b=a+k*.24*bay
            fine.bar(b,lower+.82,.49,.51,.076,.311,silver)
            fine.bar(b,lower+1.17,.49,.426,.678,.249,covers[(k+i*3+4)%covers.length],.62)
          }
        }
        bar(a,lower+roomHeight*.84,.53,bay,.076,.139,silver)
      }else{
        fine.bar(a,lower+.48*roomHeight,.256,.06,roomHeight,.13,metal)
        fine.bar(a,lower+.726*roomHeight,.316,bay,.074,.237,metal)
        if(j===1 && (cafe||east)) {
          pendants(fine,a,lower,bay,china)
          fine.bar(a,lower+.254,.682,bay,.367,.306,wall)
        }
      }
    }
    if(cafe && j>1){
      bar(len*.5,lower+h-band+.226,.514,len,.12,.339,0xc8c2b0)
      for(let i=0;i<n;i++)fine.bar((i+.5)*bay,lower+h-band+.6,.545,bay*.704,.043,.092,brass?gold:cream,.562)
    }
  }
  if(key==='magnetWest'||key==='booksEast'||bank){
    const ticks=Math.floor(len/1.52)
    for(let i=0;i<=ticks;i++)bar(i*len/ticks,tall+(height-tall)*.5,.617,.115,height-tall,.334,silver)
  }
  for(const i of [0,len]){
    bar(i,height*.5,.203,.324,height,.531,metal)
    bar(i,height*.5,.6,.107,height,.075,brass?gold:ice,.67)
  }
  bar(len*.5,height-.141,.224,len+.21,.26,.89,metal)
  return f
}

/** The monitor frames, light strips, catwalks and ladders are structural
 * meshes. Only printed lettering and the active LED surface use the atlas. */
function exhibits(m:Structure,fine:Structure,sign:Marquee,wall:Record<Key,Wall>) {
  function print(key:Key,id:number,base:number,h:number,start=.24,end=wall[key].len-.24,depth=1.462) {
    const f=wall[key],w=end-start
    f.bar(start+w*.5,base+h*.5,depth-.12,w+.113,h+.127,.193,charcoal)
    for(const y of [base-.05,base+h+.05])f.bar(start+w*.5,y,depth,w+.175,.08,.125,silver)
    sign.panel(edges(key),base,h,id,{from:start,to:end,out:depth,flush:true,brightness:.92})
  }
  function deck(key:Key,y:number) {
    const {bar,len}=wall[key]
    bar(len*.5,y,.814,len+.28,.109,1.5,steel)
    for(const v of [.28,.61,1.02])bar(len*.5,y+v,1.49,len,.042,.065,charcoal)
    for(let i=.168;i<len;i+=1.57) {
      bar(i,y+.46,1.49,.091,1.15,.078,silver)
      bar(i,y-.16,.774,.178,.278,1.34,charcoal)
    }
  }
  function ribs(key:Key,top:number,bottom:number) {
    const f=frontage(edges(key),fine)
    for(let u=.18;u<=f.len;u+=.46) f.bar(u,(top+bottom)/2,.677,.114,top-bottom,.235,silver)
  }
  sign.panel(edges('books'),12.6,23.11,0,{lights:ice,out:1.19,from:.34,to:wall.books.len-.34,sag:.366})
  sign.panel(edges('booksSide'),13.8,22.11,1,{lights:gold,out:1.048,from:.48,to:wall.booksSide.len-.25})
  print('books',10,42.3,1.999)
  print('booksSide',10,42.3,1.999)
  for(const key of ['books','booksSide','booksEast'] as const){
    print(key,9,4.18,1.45)
    print(key,8,10,1.47)
    deck(key,36.6)
    ribs(key,48.24,45.15)
    const f=wall[key]
    f.bar(f.len*.5,3.732,1.165,f.len,.231,1.36,charcoal)
    f.bar(f.len*.5,3.585,1.774,f.len,.077,.092,ice,1.52)
    for(let k=.34;k<f.len;k+=2.04) {
      f.bar(k,44.97,.557,.338,.24,1.01,steel)
      f.bar(k,44.795,.957,.308,.115,.193,cream,1.64)
    }
  }
  print('books',17,8.54,1.12,.27,wall.books.len-.27,.92)
  print('booksEast',17,8.54,1.12)
  sign.panel(edges('booksEast'),14.39,17.77,5,{lights:cyan,out:1.19,from:1.25,to:wall.booksEast.len-1.3})
  sign.panel(edges('magnet'),6.02,19.72,2,{lights:gold,out:1.261,sag:.99,from:.293,to:wall.magnet.len-.3})
  for(const key of ['magnetSouth','magnetWest','magnet'] as const) {
    const f=wall[key]
    const w=key==='magnetWest'?18.9:f.len
    print(key,15,3.486,1.32,.192,w-.2)
    deck(key,33.5)
    for(const y of [30.1,30.6,31.1,31.6,32.1,32.6])f.bar(f.len*.5,y,.7,f.len,.19,.27,silver)
    f.bar(f.len*.5,33.13,.821,f.len,.174,.137,scarlet,1.85)
  }
  print('magnet',18,27.68,1.264)
  sign.panel(edges('magnetSouth'),7.13,15.41,5,{out:1.104,from:1.18,to:14.68})
  sign.panel(edges('magnetWest'),7.49,19.93,3,{out:1.26,lights:scarlet,from:.36,to:9.18})
  sign.panel(edges('magnetWest'),12.26,12.8,6,{out:1.177,from:14.37,to:28.31})
  print('magnetWest',19,3.336,1.385,21.5,41.7)
  // Roof cages and lattice supporting the screens.
  for(const key of ['bank','parlour','cornerNorth'] as const) {
    const f=wall[key],top=fronts[key].height,span=f.len-.61
    for(let i=.31;i<f.len;i+=2.65) {
      const a=f.at(i,-.798),b=f.at(i,-3.89)
      m.beam([a[0],top+5.15,a[1]],[b[0],top-.17,b[1]],.195,.198,silver)
      f.bar(i,top+2.6,-.8,.21,5.3,.18,silver)
    }
    for(let u=0;u<4;u++)f.bar(f.len*.5,top+u*1.55,-.644,span,.216,.235,steel)
  }
  sign.panel(edges('bank'),8.55,17.43,7,{out:1.01,from:1,to:wall.bank.len-1.08,lights:ice})
  print('bank',16,4.37,1.91)
  print('bank',16,31.37,4.39,.17,wall.bank.len-.17,.201)
  print('bankEast',16,4.22,1.5,.48,18.91)
  deck('bank',26.71)
  ribs('bankEast',29.87,14.74)
  // Three separate shops on the short northwestern block share one base.
  const p=wall.parlour
  print('parlour',13,3.414,1.25,.22,8.55)
  print('parlour',14,3.414,1.25,8.799,18.11)
  print('parlour',12,3.414,1.25,18.31,p.len-.194)
  print('parlourEast',13,3.49,1.25)
  print('parlour',12,16,3.78,13.07,p.len-.33,.205)
  print('parlour',8,15.59,2.11,.29,12.74,.25)
  sign.panel(edges('parlour'),6.34,7.79,4,{lights:gold,out:1.15,from:19.11,to:p.len-.76})
  sign.panel(edges('parlour'),5.698,8.15,6,{out:1.141,from:.219,to:8.5})
  sign.panel(edges('parlour'),6.39,6.83,7,{out:1.02,from:9.3,to:17.81})
  for(const u of [.041,8.634,18.25,p.len-.044]){
    p.bar(u,8.04,.765,.315,15.995,.623,ivory)
    p.bar(u,8.94,1.12,.081,14.03,.065,cream,2.43)
  }
  // The café turns through three distinct bearings at the scramble.
  for(const key of ['corner','cornerNorth','cornerEast'] as const){
    const f=wall[key]
    print(key,11,3.375,1.134,.31,f.len-.31)
    f.bar(f.len*.5,3.021,1.218,f.len,.281,1.63,bronze)
    f.bar(f.len*.5,2.875,1.98,f.len,.052,.09,gold,1.45)
    for(const y of [7.356,10.616]){
      f.bar(f.len*.5,y,.725,f.len,.289,.514,0xd6ae5c)
      f.bar(f.len*.5,y-.19,.929,f.len,.088,.084,gold,1.33)
    }
    for(let i=.2;i<f.len;i+=1.03) {
      f.bar(i,5.354,.848,.078,10.022,.137,bronze)
      if(i%2<=1)f.bar(i,9.034,.941,.11,.848,.147,cream,1.25)
    }
  }
  sign.panel(edges('corner'),11.69,15.45,1,{out:1.024,lights:gold,from:.481,to:wall.corner.len-.48})
  sign.panel(edges('cornerNorth'),13.68,12.68,6,{out:1.107,from:1.5,to:wall.cornerNorth.len-1.41})
  print('cornerNorth',11,30.59,3.62,.74,wall.cornerNorth.len-.8,.218)
  print('cornerEast',17,11.04,1.45,1.24,19.86)
  deck('corner',28)
}

export function hachikoShops() {
  const root=new Group(),interior=new Group()
  root.name='Shibuya · scramble shopping streets'
  interior.name='Behind the arcade windows'
  root.add(interior)
  const shops:Shop[]=[]
  const frame=new Structure(),detail=new Structure()
  const glass=new Showroom(),china=new Cafe()
  const led=new Marquee(frame,tokyoPosters(),'Hachikō · cinema and shop signs')
  const walls={} as Record<Key,Wall>
  for(const key of keys)walls[key]=cases(frame,detail,glass,shops,key,china)
  exhibits(frame,detail,led,walls)
  const cafe=china.join(interior)
  const casting=ironwork(interior,detail)
  const {lamps,trees}=stationSites(),boulevard=new AvenueTrees(root,trees)
  const east=eastStreet(root),station=skywalk(root),gantries=routeSigns(root)
  const field:LampField={root,trees,shops,lamps:lamps.concat(station.lamps),shade:station.shade}
  const facade=frame.join(root),window=glass.join(root,interior),fine=detail.join(interior,false,bindingDetails),art=led.build(root)
  const f=walls.books,[x,z]=f.at(f.len*.5,3.89)
  const bird=crane(root,x,26,z,f.yaw)
  return {
    root,field,shopfronts:true,
    prepareView(camera:import('three').Camera){
      boulevard.prepareView(camera)
      station.prepareView(camera)
    },
    update(dt:number,night:number,rain:boolean,high:boolean,x:number,z:number) {
      const distance=x*x+z*z
      interior.visible=high && distance<162**2
      if(high && !field.patina && distance<202**2)field.patina=crossingWear()
      if(field.patina && (!high || distance>264**2)){
        field.patina.dispose()
        field.patina=undefined
      }
      boulevard.update(dt,high)
      east.update(dt,night,high)
      station.update(night,high)
      gantries.update(night)
      casting.update(rain)
      facade.light(.214+.786*night)
      fine.light(.285+.715*night)
      cafe.set(x,z,night)
      window.light(night)
      art.update(dt,night)
      bird.update(dt,night,high)
    },
    dispose(){
      field.patina?.dispose()
      field.patina=undefined
      boulevard.dispose()
      east.dispose()
      station.dispose()
      gantries.dispose()
      casting.dispose()
      bird.dispose()
      art.dispose()
      window.dispose()
      cafe.dispose()
      fine.dispose()
      facade.dispose()
      root.removeFromParent()
    },
  }
}
