
import {signedArea,type Point} from './clipping'
import type {Section} from './markings'

/** OpenMapTiles centreline widths can exceed the measured carriageway,
 * especially on a Japanese collector. Keep the original planning footprint,
 * but cut its visible plinth and roof to leave a walkable front pavement.
 *
 * Each candidate clips against one supporting plane of its finite capsule.
 * Use the axis requiring the least trim, including the normal from a rounded
 * end cap to the building. Never extend a short street through the block. */
export function reserveFrontage(shell:Point[],nearby:Iterable<Section>,margin?:number) {
  let ring=shell
  for(const s of nearby) {
    if((margin===undefined&&(s.span||s.layer!==0))||s.length<.01)continue
    const reach=s.width*.5+(margin??(s.sidewalk?2.76:.48))
    const x=s.a.x,z=s.a.z,dx=(s.b.x-x)/s.length,dz=(s.b.z-z)/s.length
    let along=Infinity,end=-Infinity,left=Infinity,right=-Infinity
    for(const p of ring) {
      const a=(p.x-x)*dx+(p.z-z)*dz,b=(p.x-x)*dz-(p.z-z)*dx
      if(a<along)along=a
      if(a>end)end=a
      if(b<left)left=b
      if(b>right)right=b
    }
    if(along>=s.length+reach||end<=-reach||left>=reach||right<=-reach)continue
    // Start on the side of the road containing most of this footprint.
    let ax=0,az=left+right>=0?1:-1
    let score=az===1?left:-right
    if(end<-score){ax=-1;az=0;score=-end}
    if(along-s.length>score){ax=1;az=0;score=along-s.length}
    const a=along>s.length?along-s.length:end<0?end:0,b=left>0?left:right<0?right:0
    if(a*b!==0){
      const h=Math.hypot(a,b)
      if(h>=reach)continue
      ax=a/h;az=b/h;score=h
    }
    const nx=dx*ax+dz*az,nz=dz*ax-dx*az
    const offset=x*nx+z*nz+Math.max(ax,0)*s.length+reach
    const signed=(p:Point)=>p.x*nx+p.z*nz-offset
    // Avoid slicing off the wings of a U-shaped inn if the road
    // actually terminates in its open courtyard.
    if(score<0 && ring.length>8 && !ring.some(p=>{
      const q=Math.max(0,Math.min(s.length,(p.x-x)*dx+(p.z-z)*dz))
      return (p.x-x-dx*q)**2+(p.z-z-dz*q)**2<reach**2
    }))continue
    let last=ring[ring.length-1],u=signed(last)
    const kept:Point[]=[]
    for(const p of ring){
      const v=signed(p)
      if((u<0)!==(v<0)){
        const t=u/(u-v)
        kept.push({x:last.x+t*(p.x-last.x),z:last.z+t*(p.z-last.z)})
      }
      if(v>=0)kept.push(p)
      last=p;u=v
    }
    if(kept.length<3||Math.abs(signedArea(kept))<3.8)return []
    ring=kept
  }
  return ring
}
