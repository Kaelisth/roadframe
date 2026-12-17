import { mercatorOf, tileCorner, WORLD_SIZE } from '../core/geo'
import { structureMasks } from './sights'
import type { TileId } from './types'
import { signedArea, type Point } from '../workers/clipping'

/** Axes and dimensions in real metres, shared by the replacement model and
 * its footprint in the vector-tile worker. Yaw rotates local +X toward north. */
export const landmarkSites = [
  { id: 'tokyo', name: 'Shibuya 109', lat: 35.6595, lon: 139.6987, yaw: .30, width: 41, depth: 28, east: -1, south: -9 },
  { id: 'san-francisco', name: 'Transamerica Pyramid', lat: 37.7952, lon: -122.4028, yaw: .16, width: 50, depth: 50, east: 1, south: 3 },
  { id: 'new-york', name: 'Empire State Building', lat: 40.7484, lon: -73.9857, yaw: -.51, width: 124, depth: 52, east: 3, south: -3 },
  { id: 'paris', name: 'Arc de Triomphe', lat: 48.8738, lon: 2.2950, yaw: 1.13, width: 48, depth: 25, east: 3, south: 2 },
] as const

export type LandmarkSite = (typeof landmarkSites)[number]

interface Footprint {
  x: number; z: number
  cos: number; sin: number
  halfX: number; halfZ: number
  extentX: number; extentZ: number
  ring: Point[]
}

const protectedSites=[...landmarkSites,...structureMasks]

export function landmarkFootprints(tile: TileId, span: number, margin = 0): Footprint[] {
  const corner = tileCorner(tile)
  const scale = span / (WORLD_SIZE / 2 ** tile.z)
  const footprints: Footprint[] = []
  for (const site of protectedSites) {
    const m = mercatorOf(site.lon, site.lat)
    // The worker uses tile-centre latitude. The model uses the survey latitude.
    const size = scale / Math.cos(site.lat * Math.PI / 180)
    const x = (m.x - corner.x) * scale + site.east * size
    const z = (m.z - corner.z) * scale + site.south * size
    const cos = Math.cos(site.yaw), sin = Math.sin(site.yaw)
    const halfX = site.width / 2 * size, halfZ = site.depth / 2 * size
    const extentX = Math.abs(cos) * halfX + Math.abs(sin) * halfZ
    const extentZ = Math.abs(sin) * halfX + Math.abs(cos) * halfZ
    if (x + extentX < -margin || x - extentX > span + margin || z + extentZ < -margin || z - extentZ > span + margin) continue
    const ring = [[-halfX,-halfZ], [halfX,-halfZ], [halfX,halfZ], [-halfX,halfZ]].map(([u,v]) =>
      ({ x: x + cos * u + sin * v, z: z - sin * u + cos * v }))
    footprints.push({ x, z, cos, sin, halfX, halfZ, extentX, extentZ, ring })
  }
  return footprints
}

/** Polygon/rotated-rectangle intersection area, subtracting inner rings.
 * Mere contact with a corner or a road-facing wall keeps the neighbour intact. */
export function overlapsLandmark(site: Footprint, rings: Point[][]): boolean {
  const outer = rings[0]
  if (!outer?.length || outer.every(p => p.x < site.x - site.extentX) || outer.every(p => p.x > site.x + site.extentX)
    || outer.every(p => p.z < site.z - site.extentZ) || outer.every(p => p.z > site.z + site.extentZ)) return false
  let area = 0
  for (const [index, ring] of rings.entries()) {
    let inside = ring.map(p => {
      const dx = p.x - site.x, dz = p.z - site.z
      return { x: dx * site.cos - dz * site.sin, z: dx * site.sin + dz * site.cos }
    })
    for (const axis of ['x', 'z'] as const) {
      const half = axis === 'x' ? site.halfX : site.halfZ
      for (const sign of [-1, 1]) {
        const slice: Point[] = []
        const edge = half * sign
        for (let i = 0, j = inside.length - 1; i < inside.length; j = i++) {
          const a = inside[j], b = inside[i]
          const aInside = a[axis] * sign <= half, bInside = b[axis] * sign <= half
          if (aInside !== bInside) {
            const t = (edge - a[axis]) / (b[axis] - a[axis])
            slice.push({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t })
          }
          if (bInside) slice.push(b)
        }
        inside = slice
      }
    }
    area += (index === 0 ? 1 : -1) * Math.abs(signedArea(inside))
  }
  return area > .5
}
