import type { ShibuyaShells } from './shibuyaShells'
import { PlotIndex } from './plotIndex'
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

const anchor = mercatorOf(SPAWN.lon, SPAWN.lat)
const latitudeScale = Math.cos(SPAWN.lat * Math.PI / 180)
let decoded: Model[] | undefined

/** Use measured sections on the live map only. Retain OSM in the gaps
 * between surveyed objects. A sampled area test is insensitive to small
 * differences between roof lines and the cadastral footprint. */
export function shibuyaSurvey(id: TileId, span: number, builder: TileBuilder, shells?:ShibuyaShells) {
  const corner = tileCorner(id)
  const scale = span / (WORLD_SIZE / 2 ** id.z)
  const cx = (anchor.x - corner.x) * scale, cz = (anchor.z - corner.z) * scale
  const step = scale / latitudeScale
  const margin = 540 * step
  if (cx < -margin || cz < -margin || cx > span + margin || cz > span + margin) return

  return measured(id,span,builder,cx,cz,step,margin,decoded ??= readProfiles(),shells)
}

export function measured(id:TileId, span:number,builder:TileBuilder,cx:number,cz:number,step:number,
  _margin:number,models:Model[],shells?:ShibuyaShells) {
  const landmarks = landmarkFootprints(id, span, 100)
  const local = (p: Point) => ({ x: cx + p.x * step, z: cz + p.z * step })
  const sites=new PlotIndex(span)
  let count = 0
  for (const [serial,{ levels, phase }] of models.entries()) {
    // A recessed upper floor may miss the landmark rectangle even though
    // the ground floor intersects it. Suppress that whole surveyed building.
    const landmark = landmarks.length > 0 && levels[0].polygons.some(p =>
      landmarks.some(site => overlapsLandmark(site, p.map(r => r.map(local)))))
    const height = levels[levels.length - 1].top
    const start=levels[0].polygons[0][0][0]
    const bespoke=hasShowcase(phase,start.x,start.z)
    // One datum per parcel, including its neighbouring tile fragments.
    // Sample the uncut ground outline so a tower never separates from
    // its podium when the street below it is on a slope.
    let foundation:number|undefined
    if(builder.grade?.valley){
      let low=Infinity,high=-Infinity
      for(const p of levels[0].polygons)for(const loc of p[0]){
        const {x,z}=local(loc)
        const h=builder.grade.elevation(x,z)
        low=Math.min(low,h);high=Math.max(high,h)
      }
      foundation=Math.round(16*Math.max(.5*(low+high),high-1.12))/16
    }
    const lintel = landmark || bespoke ? undefined : shells?.take(serial,cx,cz,step,phase,builder,foundation)
    let base = 0, resident = false
    for (const { top, polygons, slate } of levels) {
      for (const polygon of polygons) {
        const outer = polygon[0].map(local)
        if (!overlapsTile(outer, span, 40)) continue
        const rings = [outer, ...polygon.slice(1).map(r => r.map(local))]
        if (base === 0) sites.add(rings)
        if (landmark || !overlapsTile(outer, span, 4)) continue
        if (!base) resident = true
        builder.building(rings, top, base, BUILDING_COLORS[phase % BUILDING_COLORS.length],
          phase * 2.8, height,slate?.map(poly=>poly.map(r=>r.map(local))),bespoke,lintel,foundation)
      }
      if(lintel!==undefined)break
      base = top
    }
    if (resident) count++
  }

  const replaces=(polygon:Point[][])=>sites.replaces(polygon)
  return { replaces, count }
}
