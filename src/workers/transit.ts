import type { Place, Portal } from '../map/types'
import { overlapsTile, signedArea, type Point } from './clipping'
import { facet, type FacetBatch } from './facets'

/** A small OSM structure around a subway entrance is often the stair canopy.
 * Fit its long axis to the footprint. The portal faces the actual entrance. */
export function portalFor(ring: Point[], entrances: Place[], span: number): Portal | undefined {
  if (!entrances.length || !overlapsTile(ring,span,0) || Math.abs(signedArea(ring)) > 70) return
  let tx = 0, tz = 0, longest = 0
  for (let i=0; i<ring.length; i++) {
    const a = ring[i], b = ring[(i+1)%ring.length]
    const len = Math.hypot(a.x-b.x,a.z-b.z)
    if (len <= longest) continue
    longest = len
    tx = (b.x-a.x)/len
    tz = (b.z-a.z)/len
  }
  if (longest < 2.5) return
  const u = ring.map(p=>p.x*tz - p.z*tx), v = ring.map(p=>p.x*tx + p.z*tz)
  const l = Math.min(...u), r = Math.max(...u), a = Math.min(...v), b = Math.max(...v)
  const width = r-l, length = b-a
  if (width < 1.9 || width > 5.8 || length > 13 || length < 2.8) return
  const x = ((r+l)*tz+(a+b)*tx)/2, z = ((a+b)*tz-(l+r)*tx)/2
  let best: Place | undefined, gap = 2.2
  for (const place of entrances) {
    const du = (place.x-x)*tz - (place.z-z)*tx
    const dv = (place.x-x)*tx + (place.z-z)*tz
    const cost = Math.hypot(Math.max(0, Math.abs(du)-width/2), Math.max(0, Math.abs(dv)-length/2))
    if (cost < gap) { gap = cost; best = place }
  }
  if (!best) return
  if ((best.x-x)*tx + (best.z-z)*tz < 0) { tx *= -1; tz *= -1 }
  return { x, z, tx, tz, width, length, name:best.name, nameEn:best.nameEn }
}

/** Long-range silhouette. The near-field draw adds beams, rails and signage. */
export function stationShell(batch: FacetBatch, p: Portal, span: number) {
  const w = p.width/2, d = p.length/2
  const point = (u: number, y: number, v: number) => ({
    x:p.x + u*p.tz + v*p.tx, y, z:p.z - u*p.tx + v*p.tz, u:0, v:-1,
  })
  function box(l: number,b: number,n: number,r: number,t: number,f: number,color: number) {
    const a = point(l,b,f), c = point(r,b,f), e = point(r,b,n), g = point(l,b,n)
    const corners = [a,c,e,g]
    const high = corners.map(q=>({...q,y:t}))
    facet(batch,high,color,span)
    facet(batch,[g,e,c,a],color,span)
    for (let i=0;i<4;i++) {
      const j = (i+1)%4
      facet(batch,[corners[i],corners[j],high[j],high[i]],color,span)
    }
  }
  box(-w,.02,-d,w,.54,d,0x3a4352)
  for (const sign of [-1,1]) {
    const x = sign*(w-.11)
    box(x-.11,.4,-d,x+.11,1.33,d,0x9ba9b2)
    for (const z of [d-.22,-d+.22]) box(x-.08,1,z-.09,x+.08,3.54,z+.09,0x4b5b62)
  }
  box(-w,1.33,-d,w,3.54,-d+.12,0x536976)
  box(-w-.1,3.42,-d-.1,w+.1,3.68,d+.1,0x9eacb6)
}
