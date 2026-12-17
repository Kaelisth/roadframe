import { circuit } from '../../map/harbour'
import type { Structure } from '../structure'
import { random,type Point,type Sheets } from './fabric'
import type { Crowd } from './spectators'

const graphite=0x303a42,steel=0xa3aeb8,linen=0xe6e4da,crimson=0xb9132e
const panels=[0x343947,0x364665,0x584347,0x384556]
const banks=[
  // station range, side, rows, front deck, height of first row,
  // primary advertisement, roofed
  [149,176,1,10,9.6,2.28,0,1],
  [190,207,-1,9,10.7,1.18,1,0],
  [2317,2346,1,8,8.68,2.53,5,0],
  [2393,2421,1,16,8.863,2.631,1,0],
  [2423,2457,1,15,8.32,5.08,1,0],
  [2459,2486,1,15,8.34,5.07,0,0],
  [2488,2513,1,12,8.23,4.97,0,0],
  [2554,2571,1,6,8.41,1.38,11,0],
  [2744,2779,-1,10,9.76,3.91,10,1],
  [2782,2816,-1,12,8.99,3.93,13,1],
  [2819,2857,-1,9,9.24,3.52,13,1],
  [2798,2843,1,9,9.79,3.341,10,0],
  [3075,3112,1,7,9.58,2.28,2,0],
  [3160,3195,1,9,10.75,2.03,1,1],
] as const

export function stands(b:Sheets,truss:Structure,crowd:Crowd) {
  const lap=circuit()
  const cross=(s:number,d:number,y:number):Point=>{
    const t=lap.at(s,d,y)
    return [t.x,t.y,t.z]
  }
  let epoch=8703
  for(const [start,end,sign,rows,setback,base,style,canopy] of banks){
    const steps=Math.round((end-start)/5.8)
    const rise=.548,depth=.716
    const at=(s:number,d:number,y:number)=>cross(s,sign*(setback+d),base+y)
    const top=rise*rows,back=depth*rows
    for(let section=0;section<steps;section++){
      const s=start+(end-start)*section/steps,t=start+(end-start)*(section+1)/steps
      const seat=panels[section%4]
      function fascia(d:number,h:number,width:number,col:number,mode=0,id=0){
        const [u,v]=sign>0?[t,s]:[s,t]
        b.quad(at(u,d,h),at(u,d,h+width),at(v,d,h+width),at(v,d,h),col,mode,id)
      }
      fascia(0,-base-.91,base+1.02,graphite)
      fascia(-.037,-1.86,1.06,linen,3,style)
      fascia(-.08,-.798,.68,0x495560)
      fascia(-.129,-.145,.226,crimson)
      fascia(back,-base-1,top+base+2.71,graphite)
      fascia(back+.063,top-.38,1.71,linen)
      for(let i=0;i<rows;i++){
        const h=rise*i,k=depth*i
        fascia(k,h,rise+.016,seat)
        b.quad(at(s,k,h+rise),at(s,k+depth,h+rise),at(t,k+depth,h+rise),at(t,k,h+rise),steel)
        for(let j=0;j<8;j++){
          const key=epoch++,seed=random(key)
          if(!j||!i&&seed<.39||seed<.084)continue
          const station=s+(.31+j+.108*seed)*(t-s)/8
          const eye=lap.at(station,sign*(setback+k+depth*.586),base+h+rise)
          crowd.person(eye.x,eye.y,eye.z,Math.atan2(eye.tz*sign,-eye.tx*sign),key,i===rows-1&&seed>.61,seed>.772)
        }
      }
      truss.beam(at(s,0,-.174),at(s,back,top-.047),.142,.14,graphite)
      truss.beam(at(s,back,-base-.591),at(s,back,top+.73),.128,.193,graphite)
      truss.beam(at(s,0,-base-.804),at(s,back,top-.19),.108,.083,steel)
      if(section===0||section===steps-1){
        const u=section===0?s:t
        b.quad(at(u,0,-1),at(u,0,.48),at(u,back,top+.6),at(u,back,-1.),steel)
      }
      for(const fy of [.368,1.034])truss.beam(at(s,-.006,fy),at(t,-.006,fy),.042,.05,steel)
      truss.beam(at(s,0,0),at(s,0,1.09),.047,.047,steel)
      if(canopy){
        const k=top+2.41
        truss.beam(at(s,back,top+.43),at(s,back,k+.096),.165,.18,graphite)
        truss.beam(at(s,back,k-.021),at(s,-.34,k+1.26),.184,.36,steel)
        truss.beam(at(s,back,k-1.17),at(s,1.32,k+1.02),.11,.08,graphite)
        b.quad(at(s,back+.731,k),at(s,-.46,k+1.35),at(t,-.46,k+1.35),at(t,back+.731,k),linen)
        fascia(-.46,k+.337,1.013,linen,3,style)
        truss.beam(at(s,-.45,k+.31),at(t,-.45,k+.31),.105,.093,0xffe3b8,1.32)
      }
      if(section%2===0){
        const post=top+(canopy?3.34:1.62)
        truss.beam(at(s,back,top+.73),at(s,back,post+2.895),.07,.067,steel)
        const k=(section%3===0?0xe82431:section%3===1?0x376fc8:0xcd322c)
        for(let j=0;j<6;j++){
          const u=s+j*.514,v=u+.514
          const f=back+.261*Math.sin(u*2.61),g=back+.261*Math.sin(v*2.61)
          const a=post+2.77-j*.07
          b.quad(at(u,f,a-.833),at(u,f,a),at(v,g,a-.07),at(v,g,a-.903),k,12,section)
          b.quad(at(u,f,a-1.66),at(u,f,a-.833),at(v,g,a-.903),at(v,g,a-1.73),linen,12,section)
        }
      }
    }
  }
  // Pit crew behind the wall and spectators on the two gallery levels.
  for(let i=0;i<225;i++){
    const key=53701+i
    const station=-97+1.05*i,angle=lap.at(station)
    if(random(i*211)>.23){
      crowd.person(...cross(station,15.827,4.821),Math.atan2(angle.tz,-angle.tx),key,true,random(i*41)>.81)
    }
    if(i%5<3&&random(i*17)>.53){
      crowd.person(...cross(station,9.87+random(24*i)*4.9,.206),Math.atan2(angle.tz,-angle.tx)+random(71*i)-.5,key+869,true,false,true)
    }
    if(station> -31&&station<50&&random(i*131)>.35)
      crowd.person(...cross(station,17.48,8.653),Math.atan2(angle.tz,-angle.tx),key+472,true,false)
  }
  pool(b,truss)
}

/** OSM corners of the 50 m salt-water pool, including its diving end,
 * eight lane floats, control pavilion and raised sun deck. */
function pool(b:Sheets,steel:Structure){
  const pt=(x:number,z:number,h:number):Point=>[47.281+x*.9844+z*.1768,h,25.714-x*.1768+z*.9844]
  function top(l:number,u:number,r:number,v:number,y:number,k:number,mode=0){
    b.quad(pt(l,u,y),pt(l,v,y),pt(r,v,y),pt(r,u,y),k,mode,0,r,v,l,u)
  }
  top(-4.91,-8.27,22.93,57.51,2.394,0xd9cec1,5)
  top(-.29,-.29,19.59,50.29,2.431,0xe8e3d7)
  top(0,0,19.32,50,2.453,0x41c3c3,13)
  for(let i=0;i<9;i++){
    const x=.28+2.34*i
    steel.beam(pt(x,.12,2.479),pt(x,49.87,2.479),.092,.071,i%2?0xf3bf34:0x296493)
    for(const s of [.29,45.5])steel.beam(pt(x,s,2.493),pt(x,s+4.21,2.493),.106,.118,0xc5232b)
    if(i<8)steel.box(...pt(x+1.17,50.53,2.82),.628,.683,.832,linen,0,0,.178)
  }
  for(const z of [-7.96,56.95])steel.beam(pt(-4.83,z,1.71),pt(22.55,z,1.71),.46,1.37,steelGrey)
  for(const x of [-4.71,22.61])steel.beam(pt(x,-8.25,1.68),pt(x,57.34,1.68),.346,1.398,steelGrey)
  for(let i=0;i<15;i++){
    const s=i*3.31+.78
    steel.box(...pt(-2.38,s,2.79),2.411,.316,1.06,i%2?0x1c5a93:linen,0,0,.178)
  }
  steel.box(...pt(6.,-5.75,4.11),14.082,3.48,3.428,0x285466,0,0,.178)
  steel.box(...pt(6.,-5.75,6.01),14.881,.264,4.497,linen,0,0,.178)
}
const steelGrey=0x758491
