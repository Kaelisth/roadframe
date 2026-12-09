import type { Point } from './clipping'

export interface FacetVertex extends Point { y: number; u: number; v: number }
export interface FacetBatch {
  indices: number[]
  vertex(p: Point, y: number, tint: number, ao: number, nx: number, ny: number, nz: number, u: number, v: number): number
}

function mix(a: number, b: number, t: number) { return a + (b - a) * t }
function interp(a: FacetVertex, b: FacetVertex, t: number): FacetVertex {
  return { x: mix(a.x,b.x,t), z: mix(a.z,b.z,t), y: mix(a.y,b.y,t), u: mix(a.u,b.u,t), v: mix(a.v,b.v,t) }
}

/** Unlike clipping a road-top polygon in XZ, vertical kerb faces have zero
 * projected area. Keep height and both metric UVs when a tile boundary cuts them. */
function clipProfile(vertices: FacetVertex[], span: number) {
  if (vertices.every(v => v.x >= 0 && v.x <= span && v.z >= 0 && v.z <= span)) return vertices
  for (const axis of ['x', 'z'] as const) {
    for (const limit of [0, span]) {
      const input = vertices
      if (!input.length) return input
      vertices = []
      let prev = input[input.length-1]
      for (const next of input) {
        const wasInside = limit === 0 ? prev[axis] >= limit : prev[axis] <= limit
        const inside = limit === 0 ? next[axis] >= limit : next[axis] <= limit
        if (wasInside !== inside) {
          const cut = interp(prev, next, (limit - prev[axis]) / (next[axis] - prev[axis]))
          cut[axis] = limit
          vertices.push(cut)
        }
        if (inside) vertices.push(next)
        prev = next
      }
    }
  }
  return vertices
}

export function facet(batch: FacetBatch, vertices: FacetVertex[], tint: number, span: number) {
  const [a,b,c] = vertices
  const ux = b.x-a.x, uy = b.y-a.y, uz = b.z-a.z
  const vx = c.x-a.x, vy = c.y-a.y, vz = c.z-a.z
  const nx = uy*vz-uz*vy, ny = uz*vx-ux*vz, nz = ux*vy-uy*vx
  const n = Math.hypot(nx,ny,nz)
  if (n < 1e-9) return
  vertices = clipProfile(vertices, span)
  if (vertices.length < 3) return
  // Give vertical faces coincident with a seam a single owner. Other faces
  // clip to the exact seam and share only an edge with their neighbour.
  if (vertices.every(v => v.x === span) || vertices.every(v => v.z === span)) return
  const start = batch.vertex(vertices[0], vertices[0].y, tint, 1, nx/n, ny/n, nz/n, vertices[0].u, vertices[0].v)
  for (let i = 1; i < vertices.length; i++) {
    const p = vertices[i]
    batch.vertex(p, p.y, tint, 1, nx/n, ny/n, nz/n, p.u, p.v)
    if (i >= 2) batch.indices.push(start, start+i-1, start+i)
  }
}
