import earcut from 'earcut'

/** Tile-local metres, with east along X and south along Z. */
export interface Point {
  x: number
  z: number
}

export function samePoint(a: Point, b: Point): boolean {
  return Math.abs(a.x - b.x) < 1e-7 && Math.abs(a.z - b.z) < 1e-7
}

export function signedArea(points: readonly Point[]): number {
  let twiceArea = 0
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    twiceArea += points[j].x * points[i].z - points[i].x * points[j].z
  }
  return twiceArea * 0.5
}

function inside(p: Point, span: number): boolean {
  return p.x >= 0 && p.z >= 0 && p.x <= span && p.z <= span
}

/** Liang–Barsky line clipping retains intersections on the exact tile boundary. */
export function clipLine(a: Point, b: Point, span: number): [Point, Point] | undefined {
  if (samePoint(a, b)) return
  if (inside(a, span) && inside(b, span)) return [a, b]
  let start = 0
  let end = 1
  for (const axis of ['x', 'z'] as const) {
    const delta = b[axis] - a[axis]
    if (delta === 0) {
      if (a[axis] < 0 || a[axis] > span) return
      continue
    }
    const lo = -a[axis] / delta
    const hi = (span - a[axis]) / delta
    start = Math.max(start, Math.min(lo, hi))
    end = Math.min(end, Math.max(lo, hi))
    if (end - start <= 1e-10) return
  }
  const at = (t: number): Point => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })
  return [start === 0 ? a : at(start), end === 1 ? b : at(end)]
}

/** Only convex primitives enter this clipper. Concave roofs and holes are triangulated first. */
export function clipFace(points: Point[], span: number): Point[] {
  if (points.every(p => inside(p, span))) return points
  let result = points
  for (const axis of ['x', 'z'] as const) {
    for (const edge of [0, span]) {
      const input = result
      result = []
      if (!input.length) return result
      let previous = input[input.length - 1]
      for (const current of input) {
        const wasInside = edge === 0 ? previous[axis] >= edge : previous[axis] <= edge
        const isInside = edge === 0 ? current[axis] >= edge : current[axis] <= edge
        if (wasInside !== isInside) {
          const t = (edge - previous[axis]) / (current[axis] - previous[axis])
          const point = { x: previous.x + (current.x - previous.x) * t, z: previous.z + (current.z - previous.z) * t }
          point[axis] = edge
          result.push(point)
        }
        if (isInside) result.push(current)
        previous = current
      }
    }
  }
  return result
}

export function overlapsTile(ring: readonly Point[], span: number, pad = 0): boolean {
  return ring.length >= 2 && !(['x', 'z'] as const).some(axis =>
    ring.every(p => p[axis] < -pad) || ring.every(p => p[axis] > span + pad))
}

export function triangulate(rings: Point[][]) {
  const points = rings.flat()
  let first = rings[0].length
  const holes = rings.slice(1).map(r => { const start = first; first += r.length; return start })
  const indices = earcut(points.flatMap(p => [p.x,p.z]), holes, 2)
  return { points, indices }
}
