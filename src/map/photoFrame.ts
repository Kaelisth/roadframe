import { Matrix4, Vector2 } from 'three'
import type { LocalFrame } from '../core/geo'

const a = 6378137
const e2 = 6.6943799901413165e-3

/** WGS84 ECEF → east, up, south in the current origin's tangent plane. The
 * JS matrix translation is evaluated in doubles before tile-local GPU draws. */
export function photoFrame(frame: LocalFrame, elevation: number, matrix = new Matrix4(), scale = new Vector2()) {
  const origin = frame.toGeo(0, 0)
  const lat = origin.lat * Math.PI / 180, lon = origin.lon * Math.PI / 180
  const s = Math.sin(lat), c = Math.cos(lat), sl = Math.sin(lon), cl = Math.cos(lon)
  const q = 1 - e2 * s * s, n = a / Math.sqrt(q), m = n * (1 - e2) / q
  const x = (n + elevation) * c * cl, y = (n + elevation) * c * sl, z = (n * (1 - e2) + elevation) * s
  matrix.set(-sl, cl, 0, sl*x - cl*y,
    c*cl, c*sl, s, -(c*cl*x + c*sl*y + s*z),
    s*cl, s*sl, -c, -(s*cl*x + s*sl*y - c*z),
    0, 0, 0, 1)
  // LocalFrame uses spherical Mercator ground metres. East/north radii of
  // curvature on WGS84 differ slightly. Correct X/Z without changing height.
  scale.set(a / (n + elevation), a / (m + elevation))
  return { matrix, scale }
}
