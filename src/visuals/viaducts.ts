import type { Group } from 'three'
import { atMile,type Route } from '../map/habitat'
import type { Grade } from '../map/grade'
import { signs, Structure,type Point3 } from './structure'

const limestone=0xb9aa96, ash=0x9a8e7c, pale=0xd6cab4, shade=0x776f64
/** Interpret the two open-spandrel concrete arches south of Carmel from
 * the OSM deck, the exposed valley and approximate historic proportions.
 * Distances are chainages, measured from the southern end on Bixby. */
export function viaduct(parent:Group,line:Route,grade:Grade){
  const c=new Structure(), big=line.length>200
  const {length,half}=line
  const start=big?37:23, end=big?181:100
  const rise=big?48:27
  const rib=(d:number)=>-2.24-rise*((2*(d-start)/(end-start)-1)**2)
  const point=(d:number,offset=0,h=0):Point3=>{
    const {x,z}=atMile(line,d,offset)
    return [x,grade.elevation(x,z)+.414+h,z]
  }
  function post(d:number,a:number,lo:number,hi:number,w:number,through:number,tint:number) {
    const [x,y,z]=point(d,a)
    const {dx,dz}=atMile(line,d)
    c.box(x,y+(hi+lo)*.5,z,w,hi-lo,through,tint,0,0,Math.atan2(dx,dz))
  }
  function beam(a:number,b:number,offset:number,h:number,w:number,t:number,color:number) {
    c.beam(point(a,offset,h),point(b,offset,h),w,t,color)
  }
  // Relative to the actual asphalt, including the painted lane crown.
  for(const span of line.spans) {
    const count=Math.max(1,Math.ceil(span.length/7))
    for(let j=0;j<count;j++){
      const a=span.start+j*span.length/count,b=span.start+(j+1)*span.length/count
      beam(a,b,0,-.68,2*half+.69,.81,ash)
      beam(a,b,0,-1.35,7.85,.56,shade)
      for(const sign of signs) {
        const side=sign*(half+.132)
        beam(a,b,side,-.062,.508,.38,limestone)
        beam(a,b,side,.83,.398,.209,pale)
        beam(a,b,side,.699,.311,.106,ash)
        beam(a,b,side,-.355,.496,.09,shade)
        beam(a,b,side,-1.024,.513,.145,pale)
        beam(a,b,sign*3.76,-1.54,.54,.47,limestone)
      }
    }
  }
  // Slotted railing and inset panels along both sides of the curved deck.
  for(const sign of signs){
    const side=sign*(half+.132)
    const count=Math.ceil(length/.876)
    for(let j=0;j<=count;j++){
      const d=length*j/count,heavy=j%9===0 || j===count
      post(d,side,.08,heavy?.923:.778,heavy?.486:.275,heavy?.57:.207,heavy?pale:limestone)
      if(heavy){
        post(d,side,.903,1.014,.51,.66,pale)
        post(d,side-sign*.25,.617,.786,.036,.18,sign>0?0xffbc45:0xfff3cd)
      }
    }
  }
  for(const sign of signs){
    const side=3.39*sign
    // Tapered arch rings, thickness increases towards each skewback.
    for(let j=0;j<52;j++){
      const a=start+j*(end-start)/52,b=start+(j+1)*(end-start)/52
      const u=((j+.5)/26-1)**2,w=1.64+u*1.05,t=2.37+2.51*u
      c.beam(point(a-.096,side,rib(a)),point(b+.096,side,rib(b)),w,t,limestone)
      c.beam(point(a-.059,side+sign*w*.495,rib(a)+.27*t),point(b+.059,side+sign*w*.495,rib(b)+.27*t),.17,.356,pale)
    }
    // Recessed spandrels, tied across the valley at each support.
    const n=big?14:10
    for(let j=1;j<n;j++){
      const d=start+(end-start)*j/n,y=rib(d)
      post(d,side,y,-1.38,1.015,1.18,limestone)
      if(Math.abs(2*j/n-1)<.32) continue
      post(d,side,-2.35,-1.37,1.46,1.88,ash)
      if(sign>0) {
        c.beam(point(d,-3.88,-2.04),point(d,3.88,-2.04),1.4,1.12,ash)
        c.beam(point(d,-3.46,y),point(d,3.46,y),1.3,1.69,ash)
      }
    }
    for (const d of [start,end]){
      const base=point(d,side)
      const lo=Math.min(-rise-5.6,grade.ground(base[0],base[2])-base[1]-3)
      post(d,side,lo,-1.06,2.31,3.32,limestone)
      post(d,side,lo,-rise+3.6,3.18,4.37,ash)
      post(d,side,-7.61,-1.09,3.1,4,limestone)
      post(d,side,-7.16,-6.55,3.23,4.48,pale)
      post(d,side,-3.24,-1.51,3.47,4.81,ash)
      post(d,sign*4.965,-7.13,big?2.85:1.81,.812,2.202,limestone)
      post(d,sign*5.407,-6.39,big?2.13:1.12,.149,1.421,ash)
      for(const k of signs)post(d+.82*k,sign*5.39,-6.73,big?2.41:1.32,.175,.2,pale)
      const cap=big?2.84:1.825
      post(d,sign*4.965,cap-.305,cap,1.07,2.52,pale)
      post(d,sign*4.965,cap,cap+.215,.845,2.23,limestone)
      post(d,sign*4.965,cap+.215,cap+.311,.765,1.96,pale)
      for(let h=-10;h>lo;h-=12)if(sign>0)c.beam(point(d,side,h),point(d,-side,h),2.55,1.51,ash)
    }
    // Side spans step down the abutment rather than stopping in mid-air.
    for (const dir of signs) {
      const d=dir<0?start:end
      for(let x=d+dir*12;x>1&&x<length-1;x+=12*dir) {
        const [px,y,pz]=point(x,side)
        const base=grade.ground(px,pz)-y
        if(base> -1.8)continue
        post(x,side,base-4,-1.12,1.35,1.64,limestone)
        post(x,side,-2.77,-1.12,1.66,2.39,pale)
        if(sign>0)c.beam(point(x,-3.4,-2.51),point(x,3.4,-2.51),1.16,1.43,ash)
      }
    }
  }
  return c.join(parent,true)
}
