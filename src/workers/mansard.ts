import type { Point } from './clipping'
import { overlapsTile, triangulate } from './clipping'
import { facet, type FacetBatch } from './facets'

function inside(p:Point,loop:Point[]) {
  let odd=false
  for(let i=0,j=loop.length-1;i<loop.length;j=i++) {
    const a=loop[i],b=loop[j]
    if((a.z>p.z)!==(b.z>p.z) && p.x<(b.x-a.x)*(p.z-a.z)/(b.z-a.z)+a.x)odd=!odd
  }
  return odd
}

/** A flat zinc crown with a steep slate pitch. Negative V selects
 * non-glazed building surfaces in the shared city material. The shell and
 * courtyard(s) use exactly the same quantised edges as the façade below. */
export function mansard(batch:FacetBatch,shell:Point[][],inner:Point[][][],h:number,span:number,phase:number) {
  const low=h+.008,high=h+2.97
  const shade=[0x576779,0x616879,0x6c7980,0x7a8184][phase%4]
  function strip(loops:Point[][],mode:'outer'|'flat'|'court') {
    if(!loops.length||!overlapsTile(loops[0],span,0))return
    const {points,indices}=triangulate(loops)
    const vertices=points.map((p,i)=>{
      const inset=mode==='flat'||(mode==='outer'?i>=loops[0].length:i<loops[0].length)
      const y=inset?high:low
      return {...p,y,u:p.x,v:-2-y}
    })
    for(let j=0;j<indices.length;j+=3) {
      const [a,b,c]=[vertices[indices[j]],vertices[indices[j+2]],vertices[indices[j+1]]]
      // In a narrow connection a buffer can split into multiple roof
      // sections. Suppress a spurious horizontal sheet across any courtyard.
      if(a.y===low&&b.y===low&&c.y===low&&shell.length>1)continue
      facet(batch,[a,b,c],mode==='flat'?0x8f9597:shade,span)
    }
  }
  const courts=inner.flatMap(p=>p.slice(1))
  const unmatched=shell.slice(1).filter(c=>!courts.some(loop=>inside(c[0],loop)))
  strip([shell[0],...inner.map(p=>p[0]),...unmatched],'outer')
  for(const roof of inner) {
    strip(roof,'flat')
    for(const ring of roof.slice(1))strip([ring,...shell.slice(1).filter(hole=>inside(hole[0],ring))],'court')
  }
}
