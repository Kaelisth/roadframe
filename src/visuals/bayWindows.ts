import type { DetailKit } from './detailKit'
import type { FacadeRun } from './arcade'

const accent=[0x4b5967,0x315d58,0x965d45,0x526879,0x6e4642,0x655351]
const siding=[0xb7c8c2,0xdfc9b6,0xbbc8d2,0xe3dfc2,0xdcb9aa,0xf3d7a7,0xbed6b7,0xd0bdca]
const ivory=0xf1ead6,steel=0x414d58
const sides=[-1,1]

/** Insert three physical sashes in each bay. Each cheek has its own local
 * frame so it reflects a different part of the sky as the camera passes. */
export function bayWindows(k:DetailKit,w:FacadeRun,storey:number,lobby:number,from:number,to:number){
  const {x,z,nx,nz,datum,length,base,top,seed,distance}=w
  const crowded=(w.clearance??3)<1.22
  const near=distance<31
  const detail=distance<50
  const nominal=(to+from)*.5
  const panel=siding[seed%siding.length],paint=accent[(seed>>3)%accent.length]
  const reset=()=>k.frame(x,z,nx,nz,datum)
  if(base<.7&&top>=lobby-.24){
    k.box(nominal,lobby,.124,to-from,.235,.266,ivory)
    k.box(nominal,lobby-.16,.146,to-from,.085,.347,paint)
    const doors=Math.max(1,Math.round(length/8.1))
    const width=length/doors
    for(let i=0;i<doors&&k.available>86;i++){
      if(i*width<from-.1||(i+1)*width>to+.1)continue
      const u=(i+.846)*width
      for(const t of [.07,.71,.755,.927])k.box((i+t)*width,.384*lobby,.091,.147,.758*lobby,.217,ivory)
      k.box((i+.39)*width,.765*lobby,.128,.69*width,.18,.29,paint)
      k.box(u,.767*lobby,.125,width*.21,.17,.298,paint)
      k.box(u,.821*lobby,.228,.424,.098,.442,steel,.59)
      k.box(u,.807*lobby,.26,.278,.075,.31,0xffce86,.08,1.74)
      if(!crowded&&detail){
        k.box(u,.745*lobby,.4,.247*width,.113,.796,paint,.11,0,-1,.176)
        const floor=k.grade?.elevation(x+nz*u+nx*.72,z-nx*u+nz*.72)??0
        const rise=(datum??0)-floor-.042
        if(rise>.12&&rise<1.21){
          const count=Math.ceil(rise/.195)
          for(let n=0;n<count;n++)k.box(u,-n*rise/count-.11,(n+.5)*.257,width*.193,.22,.262,0xb3ab9b)
        }
      }
    }
  }
  if(crowded||length<3.16||distance>72)return
  const n=Math.max(1,Math.round(length/3.63)),pitch=length/n
  const outer=Math.min(2.92,pitch*.81),front=outer*.558
  const bevel=(outer-front)*.5,depth=Math.min(.691,bevel*1.15)
  const cheek=Math.hypot(depth,bevel),start=Math.max(0,Math.ceil((base-lobby-.2)/storey))
  const end=Math.min(detail?5:3,Math.floor((top-lobby+.2)/storey))
  for(let j=0;j<n&&k.available>120;j++){
    const u=pitch*(j+.5)
    if(u-outer*.5<from-.095||u+outer*.5>to+.095||Math.abs(u-w.nearest)>28)continue
    if(n>2&&j%3===seed%3)continue
    for(let floor=start;floor<end&&k.available>95;floor++){
      const bottom=lobby+floor*storey,y=bottom+storey*.522,h=storey*.632
      const golden=((seed+floor*13+j*7)%11)<3
      const close=near&&Math.abs(u-w.nearest)<13
      const glass=golden?0xc0b198:(floor+j)%3?0x435a68:0x536877
      k.box(u,bottom+.012,depth*.51,outer+.094,.112,depth*1.18,ivory)
      k.box(u,bottom-.068,depth*.345,outer+.048,.106,depth*.89,paint)
      for(const s of [0,-1,1]){
        const width=s?cheek:front
        const v=s?depth*.5:depth,at=u+s*(front+bevel)*.5
        const offset=s?depth*s/cheek:0,normal=s?bevel/cheek:1
        k.frame(x+nz*at+nx*v,z-nx*at+nz*v,nx*normal+nz*offset,nz*normal-nx*offset,datum)
        k.box(0,bottom+storey*.5,-.047,width+.04,storey,.105,panel)
        k.box(0,y,.024,width-.086,h,.059,glass,.76,golden?.95:0)
        if(detail||s===0){
          k.box(0,y-h*.52,.069,width+.071,.102,.158,ivory)
          k.box(0,y+h*.52,.069,width+.071,.095,.163,ivory)
          k.box(0,y+.02,.068,width,.055,.046,ivory)
          k.box(-width*.5,y,.051,.105,h+.34,.135,ivory)
          if(!s||close)k.box(width*.5,y,.062,.102,h+.34,.136,ivory)
          if(s===0)k.box(0,y,.09,.061,h,.054,ivory)
        }
        if(close){
          k.box(0,y+h*.45,.079,width-.1,.084,.061,paint)
          k.box(0,y+h*.314,.081,width,.045,.057,ivory)
          for(const q of sides){
            k.box(q*.31*width,y+h*.414,.065,.049,h*.173,.045,ivory)
            if(!s)k.box(q*.369*width,bottom+.28,.056,.084,.34,.152,paint)
          }
        }
      }
      reset()
      if(floor+1===end){
        k.box(u,bottom+storey-.103,.383,outer+.107,.186,.882,paint,.36)
        k.box(u,bottom+storey+.051,.352,outer+.23,.134,.991,ivory,.23)
      }
    }
  }
  if(end>start&&top<21&&detail){
    k.box(nominal,top-.28,.175,to-from,.27,.452,paint)
    k.box(nominal,top-.073,.218,to-from,.157,.519,ivory)
    for(let u=from+.32;u<to&&k.available>87;u+=.532)
      k.box(u,top-.477,.201,.18,.295,.349,ivory)
  }
}
