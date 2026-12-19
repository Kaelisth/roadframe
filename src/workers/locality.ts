import type { VectorTileLayer, VectorTileFeature } from '@mapbox/vector-tile'
import { roadClasses, type RoadLine, type PlaceKind, type Place } from '../map/types'
import type { Point } from './clipping'

type Tags = VectorTileFeature['properties']
type Project = (p: { x: number; y: number }) => Point
export interface Label { name: string; nameEn?: string }
const kinds = new Map<string, PlaceKind>([
  ['subway_entrance','metro'], ['station','metro'], ['halt','metro'], ['tram_stop','metro'],
  ['bus_stop','bus'], ['bus_station','bus'], ['bicycle_rental','bike'], ['bicycle_parking','bike'],
  ['cafe','cafe'], ['bakery','cafe'], ['ice_cream','cafe'], ['tea','cafe'],
  ['restaurant','food'], ['fast_food','food'], ['bar','food'], ['pub','food'],
  ['hotel','stay'], ['hostel','stay'], ['lodging','stay'],
  ['parking','parking'], ['parking_entrance','parking'], ['park','park'], ['garden','park'],
  ['museum','culture'], ['theatre','culture'], ['attraction','culture'], ['cinema','culture'],
  ['art_gallery','culture'], ['viewpoint','culture'], ['monument','culture'], ['memorial','culture'],
  ['library','culture'], ['stadium','culture'], ['shop','shop'], ['convenience','shop'],
  ['books','shop'], ['clothing_store','shop'], ['department_store','shop'], ['mall','shop'],
])
const priority: Record<PlaceKind, number> = {
  metro: 1, culture: 2, park: 3, bus: 4, stay: 5, bike: 6, cafe: 7, shop: 8, parking: 9, food: 10,
}

function clean(value: unknown) {
  return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ')
    .replace(/\s+/g, ' ').trim().slice(0, 72) : ''
}

export function label(tags: Tags): Label {
  const name = clean(tags.name) || clean(tags.ref) || clean(tags.name_int)
  const nameEn = clean(tags['name:en']) || clean(tags.name_en) || clean(tags.name_int)
  return nameEn && nameEn !== name ? { name: name || nameEn, nameEn } : { name }
}

/** Use named public points, with equal opportunity for quieter streets.
 * An additional local entrance can be useful even without a display name. */
export function readPlaces(layer: VectorTileLayer, project: Project, span: number) {
  const sectors = new Map<number, Place[]>()
  const seen = new Set<string>()
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i)
    if (feature.type !== 1) continue
    const tags = feature.properties
    const kind = kinds.get(String(tags.subclass)) ?? kinds.get(String(tags.class))
    if (!kind || Number(tags.level || 0) > 1 || tags.access === 'private' || tags.access === 'no') continue
    const source = feature.loadGeometry()[0]?.[0]
    if (!source) continue
    const { x, z } = project(source)
    if (x < 0 || z < 0 || x >= span || z >= span) continue
    const title = label(tags)
    if (!title.name && kind !== 'bike' && kind !== 'metro' && kind !== 'bus') continue
    const key = kind + '/' + title.name + '/' + Math.round(x/9) + '/' + Math.round(z/9)
    if (seen.has(key)) continue
    seen.add(key)
    const cell = Math.floor(x * 12 / span) + 12 * Math.floor(z * 12 / span)
    let group = sectors.get(cell)
    if (!group) sectors.set(cell, group = [])
    group.push({ x, z, kind, ...title })
  }
  const places: Place[] = []
  for (const group of sectors.values()) {
    group.sort((a,b) => priority[a.kind] - priority[b.kind])
    // Retain a mix of storefronts, stops and places to visit.
    const counts = new Map<PlaceKind, number>()
    let n = 0
    for (const p of group) {
      const m = counts.get(p.kind) ?? 0
      if (m >= (p.kind === 'metro' ? 4 : 2)) continue
      counts.set(p.kind, m+1)
      places.push(p)
      if (++n >= 9) break
    }
  }
  return places
}

interface Trace extends Label {
  x: number; z: number; tx: number; tz: number; length: number
  roadClass: string; layer?: number
}

/** OpenMapTiles splits transportation_name from transportation, frequently
 * with different feature ids, direction and polyline segmentation. Match in
 * metres by layer, lateral error and parallel overlap, never by OSM id. */
export class StreetNames {
  private cells = new Map<number, Trace[]>()
  private static readonly width = 44

  add(points: Point[], tags: Tags, span: number) {
    const title = label(tags)
    if (!title.name || !roadClasses.some(c => c === tags.class)) return
    const grid = StreetNames.width
    for (let i=1; i<points.length; i++) {
      const { x,z } = points[i-1], b = points[i]
      const X = Math.min(span+5, Math.max(x,b.x)+5), Z = Math.min(span+5, Math.max(z,b.z)+5)
      const x0 = Math.max(-5, Math.min(x,b.x)-5), z0 = Math.max(-5, Math.min(z,b.z)-5)
      const length = Math.hypot(b.x-x,b.z-z)
      if (x0 > X || z0 > Z || length < .2) continue
      const trace = { x,z, tx:(b.x-x)/length, tz:(b.z-z)/length, length,
        roadClass: String(tags.class), layer: tags.layer === undefined ? undefined : Number(tags.layer), ...title }
      for (let a = Math.floor(x0/grid); a <= Math.floor(X/grid); a++) {
        for (let b = Math.floor(z0/grid); b <= Math.floor(Z/grid); b++) {
          const k = a+b*1024
          const cell = this.cells.get(k)
          if (cell) cell.push(trace)
          else this.cells.set(k, [trace])
        }
      }
    }
  }

  read(layer: VectorTileLayer, project: Project, span: number) {
    for (let i=0; i<layer.length; i++) {
      const f = layer.feature(i)
      if (f.type !== 2 || !roadClasses.some(c => c === f.properties.class)) continue
      for (const line of f.loadGeometry()) this.add(line.map(project), f.properties, span)
    }
  }

  assign(line: Pick<RoadLine, 'points' | 'roadClass' | 'layer' | 'name' | 'nameEn'>) {
    if (line.name) return
    const p = line.points, grid = StreetNames.width
    const weights = new Map<string,number>()
    let max = 0
    for (let i=2; i<p.length; i+=2) {
      const dx = p[i]-p[i-2], dz = p[i+1]-p[i-1], len = Math.hypot(dx,dz)
      if (len < .2) continue
      const n = Math.ceil(len/24)
      for (let j=0; j<n; j++) {
        const x = p[i-2]+dx*((j+.5)/n), z = p[i-1]+dz*((j+.5)/n)
        const group = this.cells.get(Math.floor(x/grid)+1024*Math.floor(z/grid))
        if (!group) continue
        let best: Trace | undefined, cost = 3.2
        for (const s of group) {
          if (s.layer !== undefined && s.layer !== line.layer) continue
          const dot = Math.abs(s.tx*dx + s.tz*dz)/len
          if (dot < .93) continue
          const d = Math.min(s.length,Math.max(0,(x-s.x)*s.tx+(z-s.z)*s.tz))
          const candidate = Math.hypot(x-s.x-d*s.tx,z-s.z-d*s.tz) +
            (1-dot)*20 + (line.roadClass === s.roadClass ? 0 : 2)
          if (candidate < cost) { best = s; cost = candidate }
        }
        if (!best) continue
        const w = (weights.get(best.name) ?? 0) + len/n / (1+cost)
        weights.set(best.name,w)
        if (w > max) { max=w; line.name=best.name; line.nameEn=best.nameEn }
      }
    }
  }
}
