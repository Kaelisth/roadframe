import type { LocalFrame } from '../core/geo'
import type { Place } from '../map/types'
import type { RoadIndex } from '../map/roadIndex'
import type { DetailKit } from './detailKit'

type Pose=ReturnType<LocalFrame['tileTransform']>
type Entry={
  x:number;z:number;nx:number;nz:number
  step:number;bays:number;y:number;h:number;n:number;d:number;main:boolean
}

export function collectVerandas(data:Float32Array,pose:Pose,x:number,z:number,out:Entry[]){
  const px=(x-pose.x)/pose.scale,pz=(z-pose.z)/pose.scale
  for(let j=0;j<data.length;j+=9){
    const a=px-data[j],b=pz-data[j+1]
    if(Math.abs(a)>141||Math.abs(b)>141)continue
    const nx=data[j+2],nz=data[j+3],front=a*nx+b*nz
    if(front<.21||front>96)continue
    const step=data[j+4],bays=data[j+5],lift=data[j+8]
    const end=Math.max(0,Math.abs(a*nz-b*nx)-step*bays*.5)
    const d=Math.hypot(front,end)
    if(d<96)out.push({
      x:pose.x+data[j]*pose.scale,z:pose.z+data[j+1]*pose.scale,nx,nz,d,
      step:step*pose.scale,bays,y:data[j+6],h:data[j+7],n:Math.abs(lift),main:lift<0,
    })
  }
}

/** Put woodwork only on a player's side of the street. Even a 60-room
 * inn consumes a bounded prefix of the same 3D kit as the city storefronts. */
export function dressVerandas(k:DetailKit,facades:Entry[],places:Place[],roads:RoadIndex,used:Set<Place>){
  facades.sort((a,b)=>a.d-b.d)
  for(const f of facades){
    if(k.available<114)return
    const {x,z,nx,nz,h,n,bays,step,y,main,d}=f
    if(!(h>1.4) || bays>32)continue
    const length=step*bays
    k.frame(x,z,nx,nz,y)
    const wood=main?0x4a2c22:0x654731,cedar=0x815536,bronze=0x372c28
    const metal=0x636361,blue=0x232d3b
    const near=d<34
    const up=n*h
    const variant=Math.abs(Math.round(length*73+h*29))
    k.box(0,.084,.053,length+.081,.14,.15,wood)
    k.box(0,up-.076,.115,length+.23,.147,.26,wood)
    if(main || d<66){
      k.box(0,up-.048,.344,length+.36,.079,.816,blue,.27,0,-1,.235)
      k.box(0,up-.18,.716,length+.36,.134,.11,metal,.49)
    }
    for(let j=0;j<=bays;j++){
      const at=(j-bays*.5)*step
      if(d>58 && j && j!==bays)continue
      k.box(at,up*.5,.063,.113,up,.16,wood)
      if(near && (j===0||j===bays)){
        k.box(at,up*.501,.191,.067,up,.086,metal,.42)
        for(let level=0;level<n;level++)k.box(at,h*(level+.45),.195,.089,.044,.105,bronze,.51)
      }
      if(k.available<83)return
    }
    if(d>56)continue
    for(let f=0;f<n;f++){
      const s=f*h
      k.box(0,s+h*.849,.083,length,.091,.178,cedar)
      for(let j=0;j<bays;j++){
        if(k.available<57)return
        const pos=(j-(bays-1)*.5)*step
        const width=.757*step
        for(const sign of [-1,1])k.box(pos+sign*width*.5,s+h*.502,.049,.078,h*.638,.143,bronze,.13)
        k.box(pos,s+h*.196,.097,width+.153,.081,.229,wood)
        k.box(pos,s+h*.496,.071,.048,h*.627,.119,bronze,.16)
        if(near){
          for(const sign of [-1,1])k.box(pos+sign*width*.25,s+h*.502,.063,.034,h*.622,.083,cedar)
          k.box(pos,s+h*.663,.065,width,.045,.096,cedar)
          if(f && main) {
            k.box(pos,s+h*.268,.414,width+.22,.05,.052,bronze,.41)
            k.box(pos,s+.071,.25,width+.19,.09,.41,wood)
            for(let a=-4;a<=4;a++)
              k.box(pos+a*(width+.13)/8,s+.135*h,.398,.028,h*.266,.045,bronze,.28)
          }
        }
      }
    }
    if(!main||!near)continue
    const at=(Math.floor(bays*.5)-(bays-1)*.5)*step
    const px=x+at*nz,pz=z-at*nx
    const front=roads.query(px,pz,18)
    if(!front.length)continue
    const gap=Math.min(...front.map(item=>item.distance-item.width*.5))
    if(gap<.866)continue
    k.frame(px,pz,nx,nz,y)
    const peak=Math.min(2.45,.86*h),width=Math.min(2.3,.822*step)
    k.box(0,.031,.329,width+.2,.155,.72,0x989082)
    k.box(0,peak*.5,.121,width-.017,peak,.083,wood)
    for(const side of [-1,1]){
      k.box(side*width*.247,peak*.561,.174,width*.451,peak*.755,.045,0x7a8179,.15,.097)
      k.box(side*width*.476,peak*.52,.196,.095,peak,.139,bronze)
    }
    k.box(0,peak*.489,.221,.06,peak,.075,wood)
    k.box(0,peak+.099,.507,width+.62,.083,.99,blue,.24,0,-1,.215)
    const shop=places.find(p=>(p.kind==='stay'||p.kind==='food'||p.kind==='cafe'||p.kind==='shop')&&
      Math.hypot(p.x-px,p.z-pz)<length*.5+5 && !used.has(p))
    if(shop){
      used.add(shop)
      const slot=k.signs.add(shop,shop.kind==='food'||shop.kind==='cafe'?'cafe':'shop','tokyo')
      if(slot>=0)k.box(0,peak+.08,.932,width+.247,.417,.129,0xfff1d8,.08,1.74,slot)
    }
    if(shop || (variant%3===0&&peak>1.99)){
      const indigo=[0x203246,0x912824,0xd2bc93,0x343529][variant%4]
      k.box(0,peak-.104,.45,width+.33,.034,.034,cedar)
      for(let j=-2;j<=2;j++){
        k.box(j*width*.2,peak-.411,.45,width*.193,.607,.021,indigo,0,0,-1,.007*j)
        k.box(j*width*.2,peak-.201,.457,width*.193,.018,.028,0xebd1a4)
      }
      k.box(-width*.594,peak-.327,.477,.214,.494,.217,0xffaf62,.016,1.75)
      for(const side of [-1,1])k.box(-width*.594,peak-.327+side*.246,.477,.185,.049,.19,bronze)
    }
  }
}
