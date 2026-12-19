import { throat } from '../map/streetJoint'
import type { Point } from './clipping'
import { facet } from './facets'
import { clearRuns, type Interval, type RoadBatch, type Section } from './markings'

export interface StreetBatch extends RoadBatch {
  roadTriangle(a:Point,b:Point,c:Point,uA:number,uB:number,vA:number,vC:number,
    y:number,tint:number,span:number):void
}

const asphalt=0x626d74

/** Complete the same skew entries as the contact solver. Store the
 * extension on the section, leaving the original centreline untouched.
 * Subsequent pavement, kerb, paint and frontage cuts see the longer edge. */
export function joinStreets(streets:Section[],nearby:(p:Point)=>Iterable<Section>) {
  const changes:{s:Section;start:boolean;x:number;z:number;d:number}[]=[]
  const corners:{p:Point;angle:number;sweep:number;y:number;radius:number}[]=[]
  for(const s of streets){
    if(s.urban===undefined)continue
    for(const start of [true,false]){
      if(!(start?s.head:s.tail))continue
      const p=start?s.a:s.b,q=start?s.b:s.a
      const x=(p.x-q.x)/s.length,z=(p.z-q.z)/s.length
      let d=0
      for(const other of nearby(p)){
        if(other.owner===s.owner||other.layer!==s.layer||other.urban===undefined)continue
        const tx=(other.b.x-other.a.x)/other.length,tz=(other.b.z-other.a.z)/other.length
        const depth=throat(p.x,p.z,x,z,s.width,other.a.x,other.a.z,tx,tz,other.length,other.width)
        if(depth>d)d=depth
        if(other.owner<s.owner)continue
        // Two ways split on a bend have independent flat caps. Fill
        // only the open sector on the outside of that node, never a
        // semicircle beyond a genuine cul-de-sac.
        for(const first of [true,false]){
          if(!(first?other.head:other.tail))continue
          const r=first?other.a:other.b
          if((p.x-r.x)**2+(p.z-r.z)**2>.6**2)continue
          const sign=first?1:-1,cos=(x*tx+z*tz)*sign,sin=(z*tx-x*tz)*sign
          if(cos>.99999||cos<-.45)continue
          const a=Math.sign(sin)
          corners.push({p,angle:Math.atan2(x*a,-z*a),sweep:-a*Math.acos(cos),
            y:Math.max(s.deck,other.deck),radius:Math.min(s.width,other.width)*.5})
        }
      }
      if(d>.001)changes.push({s,start,x,z,d})
    }
  }
  for(const {s,start,x,z,d} of changes){
    const p=start?s.a:s.b,q={x:p.x+x*d,z:p.z+z*d}
    if(start){s.a=q;s.distance-=d}
    else s.b=q
    s.length+=d
  }
  return corners
}

export function fillCorners(batch:RoadBatch,corners:ReturnType<typeof joinStreets>,span:number){
  for(const {p,angle,sweep,y,radius} of corners){
    const n=Math.ceil(Math.abs(sweep)/.27)
    batch.setFinish(radius*2,1,-1)
    const point=(x:number,z:number)=>({x,z,y,u:x,v:z})
    const centre=point(p.x,p.z)
    const at=(a:number)=>point(p.x+radius*Math.cos(a),p.z+radius*Math.sin(a))
    let prior=at(angle)
    for(let i=1;i<=n;i++){
      const next=at(angle+sweep*i/n)
      facet(batch,sweep<0?[centre,prior,next]:[centre,next,prior],asphalt,span)
      prior=next
    }
  }
}

/** A single material and a continuous metre chart. Use the plaza finish
 * in the open mouth only: it suppresses tyre grooves, gutters, drains
 * and edge occlusion that would otherwise run across another lane. */
export function streetDeck(batch:StreetBatch,s:Section,left:Interval[],right:Interval[],span:number){
  const point=(t:number,side:number)=>{
    const k=side*s.width*.5,u=1-t
    return {x:(s.a.x+s.miterA.x*k)*u+(s.b.x+s.miterB.x*k)*t,
      z:(s.a.z+s.miterA.z*k)*u+(s.b.z+s.miterB.z*k)*t}
  }
  const emit=(lo:number,hi:number,open:boolean)=>{
    if(hi-lo<=1e-8)return
    const v=s.distance+lo*s.length,end=s.distance+hi*s.length
    const a=point(lo,1),b=point(lo,-1),c=point(hi,1),d=point(hi,-1)
    const tint=open?asphalt:s.urban??asphalt
    batch.setFinish(s.width,s.lanes,open?-1:0)
    batch.roadTriangle(a,b,c,s.width,0,v,end,s.deck,tint,span)
    batch.roadTriangle(d,c,b,0,s.width,end,v,s.deck,tint,span)
  }
  let cursor=0
  for(const [lo,hi] of clearRuns(left,right)){
    emit(cursor,lo,true)
    emit(lo,hi,false)
    cursor=hi
  }
  emit(cursor,1,true)
}
