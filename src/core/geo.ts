import type { TileId } from '../map/types'

export const WORLD_SIZE = 2 * Math.PI * 6378137
export const SPAWN = { lat: 35.6595, lon: 139.7004 }
export const ZOOM = 15
export const MAX_MERCATOR_LAT = 85.0511287798066
const HALF = WORLD_SIZE / 2
const RAD = Math.PI / 180
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))
const mod = (n: number, length: number) => ((n % length) + length) % length
const wrap = (n: number) => mod(n + HALF, WORLD_SIZE) - HALF

/** EPSG:3857 in metres, positive Y points north. */
export function project(lon: number, lat: number) {
  return { x: lon * RAD * 6378137, y: 6378137 * Math.asinh(Math.tan(clamp(lat, -MAX_MERCATOR_LAT, MAX_MERCATOR_LAT) * RAD)) }
}

export function unproject(x: number, y: number) {
  return { lon: wrap(x) / 6378137 / RAD, lat: Math.atan(Math.sinh(clamp(y, -HALF, HALF) / 6378137)) / RAD }
}

/** The renderer uses X east, Y up, Z south. */
export function mercatorOf(lon: number, lat: number) {
  const { x, y } = project(lon, lat)
  return { x, z: -y }
}

export function tileCorner({ x, y, z }: TileId) {
  const span = WORLD_SIZE / 2 ** z
  return { x: x * span - HALF, z: y * span - HALF }
}

/** Independent of the active origin. Also used to compare native MVT
 * dimensions when sibling display tiles use slightly different scales. */
export function tileGroundSize(id: TileId) {
  const span = WORLD_SIZE / 2 ** id.z
  const northing = HALF - (id.y + 0.5) * span
  return span / Math.cosh(northing / 6378137)
}

export class LocalFrame {
  private origin = mercatorOf(SPAWN.lon, SPAWN.lat)
  private scale = Math.cos(SPAWN.lat * RAD)

  constructor(lon = SPAWN.lon, lat = SPAWN.lat) { this.reset(lon, lat) }

  reset(lon = SPAWN.lon, lat = SPAWN.lat) {
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) throw new RangeError('Expected finite geographic coordinates')
    this.origin = mercatorOf(lon, lat)
    this.scale = Math.cos(clamp(lat, -MAX_MERCATOR_LAT, MAX_MERCATOR_LAT) * RAD)
  }

  /** Stop at the edge of the Mercator chart; longitude remains periodic. */
  clampLocalZ(z: number) {
    return clamp(z, (-HALF - this.origin.z) * this.scale, (HALF - this.origin.z) * this.scale)
  }

  toMercator(x: number, z: number) {
    return { x: wrap(this.origin.x + x / this.scale), z: clamp(this.origin.z + z / this.scale, -HALF, HALF) }
  }

  toLocal(lon: number, lat: number) {
    const p = mercatorOf(lon, lat)
    return { x: wrap(p.x - this.origin.x) * this.scale, z: (p.z - this.origin.z) * this.scale }
  }

  toGeo(x: number, z: number) {
    const p = this.toMercator(x, z)
    return unproject(p.x, -p.z)
  }

  tileAt(x: number, z: number): TileId {
    const p = this.toMercator(x, z)
    const count = 2 ** ZOOM
    return { z: ZOOM, x: mod(Math.floor((p.x + HALF) / WORLD_SIZE * count), count), y: clamp(Math.floor((p.z + HALF) / WORLD_SIZE * count), 0, count - 1) }
  }

  tileSize(zoom: number) { return WORLD_SIZE / 2 ** zoom * this.scale }

  tileGroundSize(id: TileId) { return tileGroundSize(id) }

  tilePosition(id: TileId) {
    const p = tileCorner(id)
    return { x: wrap(p.x - this.origin.x) * this.scale, z: (p.z - this.origin.z) * this.scale }
  }

  /** Shared horizontal transform for GPU tile roots and tile-local road queries. */
  tileTransform(id: TileId) {
    const { x, z } = this.tilePosition(id)
    return { x, z, scale: this.tileSize(id.z) / this.tileGroundSize(id) }
  }

  /** All absolute arithmetic stays in JS doubles. Only tile-local metres reach GPU buffers. */
  rebaseIfNeeded(x: number, z: number) {
    if (x * x + z * z <= 2000 ** 2) return null
    const next = this.toGeo(x, z)
    this.reset(next.lon, next.lat)
    return { x: -x, z: -z }
  }
}
