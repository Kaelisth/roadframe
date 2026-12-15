import { signedArea, triangulate, type Point } from './clipping'
import { facet, type FacetBatch, type FacetVertex } from './facets'

type Bounds = { minX:number; minZ:number; maxX:number; maxZ:number }
export interface PavingMask extends Bounds { polygon: Point[] }
const cellSize = 32
const epsilon = 1e-7

function bounds(points: Point[]): Bounds {
  let minX=Infinity,minZ=Infinity,maxX=-Infinity,maxZ=-Infinity
  for (const p of points) {
    minX=Math.min(minX,p.x); minZ=Math.min(minZ,p.z)
    maxX=Math.max(maxX,p.x); maxZ=Math.max(maxZ,p.z)
  }
  return {minX,minZ,maxX,maxZ}
}

export function mask(points: Point[]): PavingMask {
  return { ...bounds(points), polygon: signedArea(points)>0 ? points : [...points].reverse() }
}

function intersects(a:Bounds,b:Bounds) {
  return a.minX < b.maxX-epsilon && b.minX < a.maxX-epsilon &&
    a.minZ < b.maxZ-epsilon && b.minZ < a.maxZ-epsilon
}

const cross = (a:Point,b:Point,p:Point) => (b.x-a.x)*(p.z-a.z)-(b.z-a.z)*(p.x-a.x)

function interpolate(a:FacetVertex,b:FacetVertex,t:number): FacetVertex {
  return {x:a.x+(b.x-a.x)*t, z:a.z+(b.z-a.z)*t, y:a.y+(b.y-a.y)*t,
    u:a.u+(b.u-a.u)*t, v:a.v+(b.v-a.v)*t}
}

// A convex subject minus a convex obstruction. Emitting the outside of each
// half-plane partitions the remainder into disjoint convex patches. A building
// with a courtyard is submitted as earcut triangles, keeping its opening clear.
function subtract(poly:FacetVertex[], cut:PavingMask): FacetVertex[][] {
  if (!intersects(bounds(poly),cut)) return [poly]
  const edges = cut.polygon
  for (let i=0,j=edges.length-1; i<edges.length; j=i++) {
    if (poly.every(p=>cross(edges[j],edges[i],p)<=epsilon)) return [poly]
  }
  const outside:FacetVertex[][]=[]
  let rest=poly
  for (let i=0,j=edges.length-1; i<edges.length && rest.length>=3; j=i++) {
    const kept:FacetVertex[]=[], clipped:FacetVertex[]=[]
    let prev=rest[rest.length-1], d0=cross(edges[j],edges[i],prev)
    for (const next of rest) {
      const d1=cross(edges[j],edges[i],next)
      if ((d0 > epsilon && d1 < -epsilon) || (d0 < -epsilon && d1 > epsilon)) {
        const intersection=interpolate(prev,next,d0/(d0-d1))
        kept.push(intersection); clipped.push(intersection)
      }
      if (d1>=-epsilon) kept.push(next)
      if (d1<=epsilon) clipped.push(next)
      prev=next; d0=d1
    }
    if (clipped.length>=3 && Math.abs(signedArea(clipped))>epsilon) outside.push(clipped)
    rest=kept
  }
  return outside
}

export class PavingClearance {
  private readonly columns: number
  private readonly buildings = new Map<number,PavingMask[]>()
  constructor(private readonly span:number) { this.columns=Math.ceil(span/cellSize) }

  private cells(b:Bounds,visit:(key:number)=>void) {
    const x0=Math.max(0,Math.floor(b.minX/cellSize)), x1=Math.min(this.columns-1,Math.floor(b.maxX/cellSize))
    const z0=Math.max(0,Math.floor(b.minZ/cellSize)), z1=Math.min(this.columns-1,Math.floor(b.maxZ/cellSize))
    for (let z=z0; z<=z1; z++) for (let x=x0; x<=x1; x++) visit(z*this.columns+x)
  }

  footprint(rings:Point[][]) {
    const {points,indices}=triangulate(rings)
    for(let i=0; i<indices.length; i+=3) {
      const triangle=mask([points[indices[i]],points[indices[i+1]],points[indices[i+2]]])
      this.cells(triangle,key=>{
        const bucket=this.buildings.get(key)
        if (bucket) bucket.push(triangle)
        else this.buildings.set(key,[triangle])
      })
    }
  }

  emit(batch:FacetBatch, quad:FacetVertex[], roads:PavingMask[], inner:number, joinA:number, joinB:number) {
    const obstructions=new Set(roads)
    const box=bounds(quad)
    this.cells(box,key=>{
      for (const triangle of this.buildings.get(key) ?? []) {
        if (intersects(box,triangle)) obstructions.add(triangle)
      }
    })
    // Guard a hairpin whose capped miters can fold the outer walk back on itself.
    const convex=quad.every((p,i)=>cross(p,quad[(i+1)%4],quad[(i+2)%4]) < epsilon)
    let patches=convex ? [quad] : [quad.slice(0,3),[quad[0],quad[2],quad[3]]]
    for (const cut of obstructions) {
      patches=patches.flatMap(p=>subtract(p,cut))
      if (!patches.length) break
    }
    for (const p of patches) {
      // Boolean cuts can place an extra vertex on a straight side. A facet
      // needs three distinct, non-collinear leading vertices for its normal.
      const clean=p.filter((v,i)=>Math.abs(cross(p[(i+p.length-1)%p.length],v,p[(i+1)%p.length]))>epsilon)
      if (clean.length < 3) continue
      if (signedArea(clean)>0) clean.reverse()
      facet(batch,clean,0xbec1ba,this.span)
      // Close the outside and the cut ends down to the plaza. Do not cap
      // miters between consecutive sections or the side backed by the kerb.
      for (let i=0; i<clean.length; i++) {
        const a = clean[i], b = clean[(i+1)%clean.length]
        if (Math.abs(a.u-inner)<epsilon && Math.abs(b.u-inner)<epsilon) continue
        if (Math.abs(a.v-b.v)<epsilon && (Math.abs(a.v-joinA)<epsilon || Math.abs(a.v-joinB)<epsilon)) continue
        // A partition can share an edge with a neighbouring patch. Both sides
        // are already filled there, even after clipping a concave obstruction.
        if (patches.length>1 && patches.some(other=>other!==p && other.includes(a) && other.includes(b))) continue
        facet(batch,[a,{...a,y:-.08},{...b,y:-.08},b],0x898b89,this.span)
      }
    }
  }

  clear() { this.buildings.clear() }
}
