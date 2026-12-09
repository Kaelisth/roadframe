import { signedArea, triangulate, type Point } from './clipping'
import { facet, type FacetBatch } from './facets'

function inRing(p: Point, ring: Point[]) {
  let inside = false
  for (let i = 0, j = ring.length-1; i < ring.length; j=i++) {
    const a = ring[i], b = ring[j]
    if ((a.z > p.z) !== (b.z > p.z) && p.x < (b.x-a.x)*(p.z-a.z)/(b.z-a.z)+a.x) inside = !inside
  }
  return inside
}

function clearance(p: Point, rings: Point[][]) {
  if (!inRing(p,rings[0]) || rings.slice(1).some(r => inRing(p,r))) return 0
  let gap = Infinity
  for (const ring of rings) {
    for (let i=0, j=ring.length-1; i<ring.length; j=i++) {
      const a=ring[j], b=ring[i], dx=b.x-a.x, dz=b.z-a.z
      const t=Math.min(1,Math.max(0,((p.x-a.x)*dx+(p.z-a.z)*dz)/(dx*dx+dz*dz)))
      gap = Math.min(gap,(a.x+t*dx-p.x)**2+(a.z+t*dz-p.z)**2)
    }
  }
  return Math.sqrt(gap)
}

const orient = (a:Point,b:Point,c:Point) => (b.x-a.x)*(c.z-a.z) - (b.z-a.z)*(c.x-a.x)
const length = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.z-b.z)
function crosses(a:Point,b:Point,c:Point,d:Point) {
  return orient(a,b,c)*orient(a,b,d)<-1e-9 && orient(c,d,a)*orient(c,d,b)<-1e-9
}

// Shrink the outer wall and expand the courtyard walls along their inward normals.
// Capped miters prevent spikes on acute street corners.
function offsetRing(ring: Point[], distance: number) {
  const normals = ring.map((a,i) => {
    const b = ring[(i+1)%ring.length], len = length(a,b)
    return { x:(a.z-b.z)/len, z:(b.x-a.x)/len }
  })
  const d = distance * Math.sign(signedArea(ring))
  return ring.map((p,i) => {
    const a=normals[(i+ring.length-1)%ring.length], b=normals[i]
    const scale = d/Math.max(.22,1+a.x*b.x+a.z*b.z)
    return { x:p.x+(a.x+b.x)*scale, z:p.z+(a.z+b.z)*scale }
  })
}

function simple(ring:Point[]) {
  for (let i=0; i<ring.length; i++) {
    for (let j=i+2; j<ring.length; j++) {
      if (crosses(ring[i],ring[(i+1)%ring.length],ring[j],ring[(j+1)%ring.length])) return false
    }
  }
  return true
}

function safeInset(rings: Point[][], requested: number) {
  const outer = rings[0]
  const sign = Math.sign(signedArea(outer))
  const convex = rings.length === 1 && outer.every((p,i) =>
    sign * orient(p,outer[(i+1)%outer.length],outer[(i+2)%outer.length]) >= -1e-8)
  // Inset topology checks are quadratic only for an irregular ring. For very
  // large outlines the triangulated strip/pavilion paths below keep work bounded.
  if (!convex && rings.reduce((sum,r)=>sum+r.length,0)>240) return
  for (let d=requested; d>=requested/32; d/=2) {
    const inner = rings.map((r,i) => offsetRing(r, i ? -d : d))
    // Offsetting a convex ring with forward-facing edges preserves containment
    // without testing every pair of edges on the common rectangular roofs.
    if (convex) {
      const roof = inner[0]
      if (roof.every((p,i) => {
        const j=(i+1)%roof.length
        return (roof[j].x-p.x)*(outer[j].x-outer[i].x) + (roof[j].z-p.z)*(outer[j].z-outer[i].z) > 1e-8
      })) return inner
      continue
    }
    if (inner.some((r,i) => Math.sign(signedArea(r)) !== Math.sign(signedArea(rings[i])) || !simple(r))) continue
    if (inner.some(r => r.some(p => !inRing(p,rings[0]) || rings.slice(1).some(hole => inRing(p,hole))))) continue
    if (inner.slice(1).some((r,i) => r.some(p => !inRing(p,inner[0]) || inner.slice(1).some((h,k)=> k!==i && inRing(p,h))))) continue
    // A shifted concave edge can cross a thin notch or a courtyard even
    // when both its endpoints pass the containment test.
    const boundaries = rings.concat(inner)
    if (inner.some(r => r.some((a,i) => boundaries.some(other => other !== r &&
      other.some((c,j)=>crosses(a,r[(i+1)%r.length],c,other[(j+1)%other.length])))))) continue
    return inner
  }
}

function roofSites(rings:Point[][]) {
  const ring=rings[0]
  const centre=ring.reduce((s,p)=>({x:s.x+p.x/ring.length,z:s.z+p.z/ring.length}),{x:0,z:0})
  const samples: {p: Point; radius: number}[]=[]
  // Incentres always lie on solid roof, including L-shaped or perforated plans.
  const {points, indices}=triangulate(rings)
  for (let i=0; i<indices.length; i+=3) {
    const a=points[indices[i]], b=points[indices[i+1]], c=points[indices[i+2]]
    const la=length(b,c),lb=length(c,a),lc=length(a,b),sum=la+lb+lc
    if (sum>0) samples.push({
      p: {x:(a.x*la+b.x*lb+c.x*lc)/sum,z:(a.z*la+b.z*lb+c.z*lc)/sum},
      radius: Math.abs(orient(a,b,c))/sum,
    })
  }
  // A detailed roof can have hundreds of corners. Rank cheaply by triangle
  // inradius and measure the real outline clearance for the twelve best sites.
  if (samples.length > 12) samples.sort((a,b)=>Math.round(100*b.radius)-Math.round(100*a.radius))
  const candidates=[centre,...samples.slice(0,12).map(s=>s.p)]
  return candidates.map(p=>({p,r:clearance(p,rings)})).sort((a,b)=>Math.round(100*b.r)-Math.round(100*a.r))
}

export function setback(rings: Point[][], phase: number) {
  const outer = rings[0]
  let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity
  for (const p of outer) {
    minX=Math.min(minX,p.x); minZ=Math.min(minZ,p.z)
    maxX=Math.max(maxX,p.x); maxZ=Math.max(maxZ,p.z)
  }
  const distance = (.06 + .03 * phase) * Math.min(maxX-minX,maxZ-minZ)
  const inner = distance > .01 ? safeInset(rings,distance) : undefined
  if (inner) return inner
  // Tiny notches can collapse on offset. Give the tower a smaller, solid
  // upper pavilion inscribed in the roof's widest measured pocket.
  const site = roofSites(rings)[0]
  if (site?.r > .05) {
    const d=site.r*.67
    return [[[-d,-d],[d,-d],[d,d],[-d,d]].map(([x,z])=>({x:site.p.x+x,z:site.p.z+z}))]
  }
}

const lifted = (p:Point,y:number) => ({...p,y,u:0,v:-1})
function box(batch:FacetBatch,p:Point,rx:number,rz:number,bottom:number,top:number,tint:number,span:number,tip=0.97) {
  // The rolled/cast top edge leaves a slight draft on each equipment panel.
  const corners = [[-1,-1],[1,-1],[1,1],[-1,1]]
  const band = (scale:number,y:number) => corners.map(([x,z])=>lifted({x:p.x+x*rx*scale,z:p.z+z*rz*scale},y))
  const a=band(1,bottom), b=band(tip,top)
  for (let i=0; i<4; i++) { const j=(i+1)%4; facet(batch,[a[i],b[i],b[j],a[j]],tint,span) }
  facet(batch,[...b].reverse(),tint,span)
}

function parapet(batch:FacetBatch,rings:Point[][],y:number,span:number) {
  // The parapet is an exterior perimeter. Preserve the existing openings
  // around all courtyard rings when computing its inner edge.
  const inside = safeInset(rings,.45)?.[0]
  const ring = rings[0]
  const reverse = signedArea(ring)<0
  const tint = 0x66717b, coping = 0x99a4ab

  // A shared pair for each panel row halves the normal case's vertex count;
  // the clipped path retains per-face interpolation at the display tile seam.
  if (inside && ring.every(p=>p.x>0 && p.z>0 && p.x<span && p.z<span)) {
    const start: number[] = []
    for (let i=0; i<ring.length; i++) {
      const p=ring[i], dx=inside[i].x-p.x, dz=inside[i].z-p.z
      const inv=1/(Math.hypot(dx,dz)||1), nx=-dx*inv, nz=-dz*inv
      const row=(t:number,h:number,color:number,x:number,up:number,z:number)=>
        batch.vertex({x:p.x+dx*t,z:p.z+dz*t},h,color,1,x,up,z,0,-1)
      // Each folded concrete lip has a slight draft; keep top/side normals
      // separate so the thin coping still catches the skyline light.
      start.push(row(0,y,tint,nx,.02,nz))
      row(.035,y+.8,tint,nx,.02,nz)
      row(.035,y+.8,coping,0,1,0)
      row(.965,y+.8,coping,0,1,0)
      row(.965,y+.8,tint,-nx,.02,-nz)
      row(1,y,tint,-nx,.02,-nz)
    }
    for (let i=0; i<ring.length; i++) {
      const a=start[i],b=start[(i+1)%ring.length]
      for (let k=0; k<6; k+=2) {
        if (reverse) batch.indices.push(a+k,b+k+1,a+k+1,a+k,b+k,b+k+1)
        else batch.indices.push(a+k,a+k+1,b+k+1,a+k,b+k+1,b+k)
      }
    }
    return
  }

  // On a very narrow/notched roof a full inset can split. The triangle
  // adjacent to each original edge provides a guaranteed interior strip.
  const neighbours = new Map<number,Point>()
  if (!inside) {
    const {points,indices}=triangulate(rings)
    for (let t=0; t<indices.length; t+=3) {
      for (let k=0; k<3; k++) {
        const a=indices[t+k], b=indices[t+(k+1)%3]
        if (a>=ring.length || b>=ring.length) continue
        const c=points[indices[t+(k+2)%3]]
        if ((a+1)%ring.length===b) neighbours.set(a,c)
        if ((b+1)%ring.length===a) neighbours.set(b,c)
      }
    }
  }
  for (let i=0; i<ring.length; i++) {
    const j=(i+1)%ring.length
    let pi=inside?.[i], pj=inside?.[j]
    if (!pi || !pj) {
      const third = neighbours.get(i)
      if (!third) continue
      const depth = Math.abs(orient(ring[i],ring[j],third))/length(ring[i],ring[j])
      const w=Math.min(.6,.45/depth)
      const into=(p:Point)=>({x:p.x+(third.x-p.x)*w,z:p.z+(third.z-p.z)*w})
      pi=into(ring[i]); pj=into(ring[j])
    }
    const section=(p:Point,q:Point) => [lifted(p,y),
      lifted({x:p.x+(q.x-p.x)*.035,z:p.z+(q.z-p.z)*.035},y+.8),
      lifted({x:q.x+(p.x-q.x)*.035,z:q.z+(p.z-q.z)*.035},y+.8),lifted(q,y)]
    const a=section(ring[i],pi), b=section(ring[j],pj)
    for (let k=0; k<3; k++) {
      const face=[a[k],a[k+1],b[k+1],b[k]]
      if (reverse) face.reverse()
      facet(batch,face,k===1?coping:tint,span)
    }
  }
}

export function roofDetails(batch:FacetBatch,rings:Point[][],y:number,phase:number,span:number) {
  if (y>=10) parapet(batch,rings,y,span)
  let area=Math.abs(signedArea(rings[0]))
  for (const hole of rings.slice(1)) area-=Math.abs(signedArea(hole))
  if (area<66 && y<65) return
  const sites = roofSites(rings)
  let installed: {p:Point;radius:number} | undefined
  let highest=y
  for (const site of sites) {
    if (area<66 || site.r<1.9) break
    const rx=Math.min(3.1,.69*site.r),rz=Math.min(2.05,.39*site.r),radius=Math.hypot(rx,rz)
    if (installed && length(installed.p,site.p) < installed.radius+radius+.8) continue
    const top=y+Math.min(2.8,1.05+rx*.34+phase*.4)
    box(batch,site.p,rx,rz,y,top,0x8e999c,span)
    if (installed) break
    highest=top
    installed={p:site.p,radius}
    if (area<350) break
  }
  if (y>=65 && sites.length && sites[0].r>.15) {
    const p=installed?.p ?? sites[0].p
    if (y>65) {
      const mastHeight=Math.min(18,Math.max(4.5,y*.065))
      box(batch,p,.21,.21,highest,highest+mastHeight,0xb6bbc0,span,.22)
      highest+=mastHeight
    }
    return {p,top:highest}
  }
}
