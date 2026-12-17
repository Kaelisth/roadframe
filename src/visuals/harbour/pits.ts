import { circuit } from '../../map/harbour'
import { Structure } from '../structure'
import type { Sheets,Point } from './fabric'

const concrete=0x8f9291,ecru=0xe1e0d8,white=0xf7f5f2
const seat=0x172331,rim=0x6f838b,tint=0x304757
const liveries=[0xaf1327,0x1b4c56,0xf1a52f,0x31374b,0x4b7d9a,0xb62a31,0x424354,0xc7c9cd,0x286781,0x202f4f]

/** Parallel garages, hospitality floor, timing hut and the short apron
 * behind the pit wall. Stations wrap across the timing stripe. */
export function pitBuilding(b:Sheets,steel:Structure) {
  const lap=circuit()
  function at(s:number,d:number,h:number):Point{
    const p=lap.at(s,d,h)
    return [p.x,p.y,p.z]
  }
  function wall(s:number,t:number,x:number,h:number,y:number,col:number,mode=0,id=0,repeat=1){
    b.quad(at(t,x,h),at(t,x,y),at(s,x,y),at(s,x,h),col,mode,id,repeat)
  }
  function floor(s:number,t:number,x:number,k:number,y:number,col:number,mode=0){
    b.quad(at(s,x,y),at(s,k,y),at(t,k,y),at(t,x,y),col,mode,0,t,k,s,x)
  }
  const first=-103,limit=147
  for(let s=first;s<limit;s+=5){
    const t=s+5,i=(s-first)/5,team=Math.floor(i/5),color=liveries[team]
    floor(s,t,7,32,.161,0x6c6f74,5)
    floor(s,t,9.1,9.22,.183,white)
    floor(s,t,13.58,13.7,.185,0xd0ac41)
    floor(s,t,14.77,18.95,.178,0x828384)
    floor(s,t,15.06,15.26,.202,color)
    floor(s,t,16.17,16.36,.202,ecru)
    wall(s,t,17.07,.037,3.63,tint,6)
    wall(s,t,16.92,3.61,4.76,color)
    wall(s+.09,t-.09,16.837,3.93,4.55,white,3,(team+1)%13)
    wall(s,t,29.21,-4.32,4.39,rim,6)
    floor(s,t,15.21,30.34,4.797,ecru)
    wall(s,t,15.24,4.54,4.823,seat)
    // Dark sill, ribbon glazing, continuous returns and a pale roof.
    wall(s,t,17.58,4.811,7.72,tint,9,0,4.5)
    wall(s,t,29.214,4.81,7.72,tint,9,0,4.5)
    wall(s,t,15.285,4.812,5.983,0x928f88,9,0,6)
    wall(s,t,15.236,5.968,6.05,seat)
    wall(s,t,14.718,7.68,8.41,seat)
    wall(s,t,14.612,8.372,8.573,ecru)
    floor(s,t,14.724,30.52,8.53,white)
    floor(s,t,14.748,30.52,7.66,concrete)
    wall(s,t,30.437,7.61,8.569,seat)
    steel.beam(at(s,16.881,0),at(s,16.881,4.801),.294,.235,ecru)
    steel.beam(at(s,17.407,4.85),at(s,17.407,7.614),.121,.116,seat)
    steel.beam(at(s,29.361,.225),at(s,29.361,7.82),.228,.199,concrete)
    steel.beam(at(s,15.13,4.851),at(s,15.13,7.692),.126,.066,rim)
    steel.beam(at(s+.43,16.571,3.47),at(t-.43,16.571,3.47),.118,.076,0xfff3c7,2.41)
    steel.beam(at(s+.61,17.14,7.593),at(t-.61,17.14,7.593),.08,.081,0xffd8a6,1.91)
    if(i%2===0){
      steel.beam(at(s,15.07,8.512),at(s,15.07,12.646),.071,.069,concrete)
      steel.beam(at(s,16.94,7.52),at(s,14.75,8.42),.192,.215,rim)
      steel.beam(at(s,30.91,7.69),at(s,28.82,8.59),.192,.215,rim)
      for(let j=0;j<4;j++){
        const l=s+j*.55,r=l+.55
        const a=15.07+.216*Math.sin(.114*s+.94*j)
        const k=15.07+.216*Math.sin(.114*s+.94*(j+1))
        const h=12.61-.14*j
        b.quad(at(l,a,h-.647),at(l,a,h),at(r,k,h-.14),at(r,k,h-.787),0xc81126)
        b.quad(at(l,a,h-1.294),at(l,a,h-.647),at(r,k,h-.787),at(r,k,h-1.434),white)
      }
    }
    if(i%5===0){
      wall(s,t+5,14.646,7.515,8.526,white,3,(team+1)%13)
      steel.beam(at(s+1,26.3,8.97),at(t,26.3,8.97),1.02,2.24,0x8d9295)
    }
    if(i>=14&&i<31){
      floor(s,t,16.7,29.31,12.44,ecru)
      floor(s,t,16.7,29.31,11.869,0x89969b)
      wall(s,t,16.724,11.824,12.49,seat)
      wall(s,t,18.72,8.59,11.93,0x253a48,9,0,5)
      wall(s,t,28.18,8.59,11.93,0x344554,9,0,5)
      wall(s,t,16.942,8.57,9.77,0x6c8a94,9,0,5)
      steel.beam(at(s,18.36,8.54),at(s,18.36,11.87),.097,.11,ecru)
    }
  }
  for(const s of [first,limit]){
    const r=s===first?1:-1
    b.quad(at(s,16.93,-.29),at(s,16.93,7.76),at(s,29.29,7.76),at(s,29.29,-.29),concrete,5,0,12,8)
    steel.beam(at(s-r*.15,17.066,3.41),at(s-r*.15,29.14,3.412),.14,.19,0x653242)
    b.quad(at(s-r*.34,17,4.78),at(s-r*.34,17,6.74),at(s-r*.34,29.32,6.74),at(s-r*.34,29.32,4.78),white,3,8)
  }
  for(const s of [-33,52]){
    b.quad(at(s,18.72,8.6),at(s,18.72,11.91),at(s,28.18,11.91),at(s,28.18,8.6),tint,9,0,9.8)
  }
}
