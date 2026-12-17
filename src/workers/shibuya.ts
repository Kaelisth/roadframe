import { hasShowcase } from '../map/scrambleFronts'
import profiles from '../data/shibuya.bin?url&inline'
import { mercatorOf, SPAWN, tileCorner, WORLD_SIZE } from '../core/geo'
import { BUILDING_COLORS } from '../core/palette'
import { landmarkFootprints, overlapsLandmark } from '../map/landmarkFootprints'
import type { TileId } from '../map/types'
import { overlapsTile, type Point } from './clipping'
import { Sections } from './sections'
import type { TileBuilder } from './geometry'

export interface Section { top: number; polygons: Point[][][]; slate?:Point[][][] }
export interface Model { levels: Section[]; phase: number }

/** Derived from MLIT PLATEAU Shibuya 2025 LoD2, CC BY 4.0.
 * See scripts/geodata/shibuya.py. Relative to Shibuya in ground metres. */
export function readProfiles(): Model[] {
  const data = new Sections(profiles)
  const models: Model[] = []
  while (!data.done) {
    const levels: Section[] = []
    for (let h = data.read(); h; h = data.read()) levels.push({ top: h * .1, polygons: data.polygons() })
    const p = levels[0].polygons[0][0][0]
    const phase = Math.abs(Math.round(41 * p.x + 107 * p.z)) & 4095
    models.push({ levels, phase })
  }
  return models
}

function bounds(points: Point[]) {
  let x = Infinity, z = Infinity, X = -Infinity, Z = -Infinity
  for (const p of points) {
    x = Math.min(x, p.x); z = Math.min(z, p.z)
    X = Math.max(X, p.x); Z = Math.max(Z, p.z)
  }
  return { x, z, X, Z }
}

function inside(x: number, z: number, polygon: Point[][]) {
  let odd = false
  for (const ring of polygon) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i], b = ring[j]
      if ((a.z > z) !== (b.z > z) && x < (b.x - a.x) * (z - a.z) / (b.z - a.z) + a.x) odd = !odd
    }
  }
  return odd
}

const anchor = mercatorOf(SPAWN.lon, SPAWN.lat)
const latitudeScale = Math.cos(SPAWN.lat * Math.PI / 180)
let decoded: Model[] | undefined

/** Use measured sections on the live map only. Retain OSM in the gaps
 * between surveyed objects. A sampled area test is insensitive to small
 * differences between roof lines and the cadastral footprint. */
export function shibuyaSurvey(id: TileId, span: number, builder: TileBuilder) {
  const corner = tileCorner(id)
  const scale = span / (WORLD_SIZE / 2 ** id.z)
  const cx = (anchor.x - corner.x) * scale, cz = (anchor.z - corner.z) * scale
  const step = scale / latitudeScale
  const margin = 540 * step
  if (cx < -margin || cz < -margin || cx > span + margin || cz > span + margin) return

  return measured(id,span,builder,cx,cz,step,margin,decoded ??= readProfiles())
}

export function measured(id:TileId, span:number,builder:TileBuilder,cx:number,cz:number,step:number,
  margin:number,models:Model[]) {
  const landmarks = landmarkFootprints(id, span, 100)
  const local = (p: Point) => ({ x: cx + p.x * step, z: cz + p.z * step })
  const sites: (ReturnType<typeof bounds> & { rings: Point[][] })[] = []
  let count = 0
  for (const { levels, phase } of models) {
    // A recessed upper floor may miss the landmark rectangle even though
    // the ground floor intersects it. Suppress that whole surveyed building.
    const landmark = landmarks.length > 0 && levels[0].polygons.some(p =>
      landmarks.some(site => overlapsLandmark(site, p.map(r => r.map(local)))))
    const height = levels[levels.length - 1].top
    const start=levels[0].polygons[0][0][0]
    const bespoke=hasShowcase(phase,start.x,start.z)
    let base = 0, resident = false
    for (const { top, polygons, slate } of levels) {
      for (const polygon of polygons) {
        const outer = polygon[0].map(local)
        if (!overlapsTile(outer, span, 40)) continue
        const rings = [outer, ...polygon.slice(1).map(r => r.map(local))]
        if (base === 0) sites.push({ ...bounds(outer), rings })
        if (landmark || !overlapsTile(outer, span, 4)) continue
        if (!base) resident = true
        builder.building(rings, top, base, BUILDING_COLORS[phase % BUILDING_COLORS.length],
          phase * 2.8, height,slate?.map(poly=>poly.map(r=>r.map(local))),bespoke)
      }
      base = top
    }
    if (resident) count++
  }

  function replaces(polygon: Point[][]) {
    if (!polygon[0]?.length || !overlapsTile(polygon[0], span, 4)) return false
    const box = bounds(polygon[0])
    if (box.x > cx + margin || box.z > cz + margin || box.X < cx - margin || box.Z < cz - margin) return false
    const candidates = sites.filter(s => s.X > box.x && s.Z > box.z && s.x < box.X && s.z < box.Z)
    if (!candidates.length) return false
    const w = box.X - box.x, h = box.Z - box.z
    const nx = Math.max(4, Math.min(28, Math.ceil(w / 2)))
    const nz = Math.max(4, Math.min(28, Math.ceil(h / 2)))
    let total = 0, overlap = 0
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const x = box.x + w * (i + .5) / nx, z = box.z + h * (j + .5) / nz
      if (!inside(x, z, polygon)) continue
      total++
      if (candidates.some(s => x > s.x && x < s.X && z > s.z && z < s.Z && inside(x, z, s.rings))) overlap++
    }
    return overlap > total * .16
  }

  return { replaces, count }
}
