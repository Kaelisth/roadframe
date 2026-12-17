
import {overlapsTile,type Point} from './clipping'

function bounds(points:Point[]){
  let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity
  for(const p of points) {
    x=Math.min(x,p.x);X=Math.max(X,p.x)
    z=Math.min(z,p.z);Z=Math.max(Z,p.z)
  }
  return {x,z,X,Z}
}
type Box=ReturnType<typeof bounds>
type Site=Box&{rings:Point[][]}
function inside(x:number,z:number,polygon:Point[][]){
  let odd=false
  for(const ring of polygon)for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],b=ring[j]
    if((a.z>z)!==(b.z>z)&&x<(b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x)odd=!odd
  }
  return odd
}

/** Preserve OSM between measured buildings. A sampled area test resists
 * slight differences between the roof survey and the cadastral footprint.
 * Windowing the parcels avoids a quadratic match in dense city blocks. */
export class PlotIndex {
  private bins=new Map<number,Site[]>()
  constructor(private span:number){}

  private each(box:Box,visit:(key:number)=>void) {
    const x=Math.max(-1,Math.floor(box.x/48)),z=Math.max(-1,Math.floor(box.z/48))
    const X=Math.floor(Math.min(this.span+40,box.X)/48),Z=Math.floor(Math.min(this.span+40,box.Z)/48)
    for(let j=z;j<=Z;j++)for(let i=x;i<=X;i++)visit(i+256*j)
  }

  add(rings:Point[][]) {
    const site={...bounds(rings[0]),rings}
    this.each(site,key=>{
      const list=this.bins.get(key)
      if(list)list.push(site)
      else this.bins.set(key,[site])
    })
  }

  replaces(polygon:Point[][]) {
    if(!polygon[0]?.length||!overlapsTile(polygon[0],this.span,4))return false
    const box=bounds(polygon[0])
    const candidates=new Set<Site>()
    this.each(box,key=>{
      const list=this.bins.get(key)
      if(list)for(const s of list){
        if(s.X>box.x&&s.Z>box.z&&s.x<box.X&&s.z<box.Z)candidates.add(s)
      }
    })
    if(!candidates.size)return false
    const w=box.X-box.x,h=box.Z-box.z
    const nx=Math.max(4,Math.min(28,Math.ceil(w/2)))
    const nz=Math.max(4,Math.min(28,Math.ceil(h/2)))
    let total=0,overlap=0
    for(let i=0;i<nx;i++)for(let j=0;j<nz;j++){
      const x=box.x+w*(i+.5)/nx,z=box.z+h*(j+.5)/nz
      if(!inside(x,z,polygon))continue
      total++
      for(const s of candidates){
        if(x>s.x&&x<s.X&&z>s.z&&z<s.Z&&inside(x,z,s.rings)){overlap++;break}
      }
    }
    return overlap>total*.16
  }
}
