import type { Front } from './seams'
import { gridApproaches } from '../workers/gridApproach'
import { SPAWN, WORLD_SIZE } from '../core/geo'
import { BUILDING_COLORS } from '../core/palette'
import type { TileBuilder } from '../workers/geometry'
import type { Point } from '../workers/clipping'
import type { RoadClass } from './types'
import { landmarkFootprints, overlapsLandmark } from './landmarkFootprints'

const radius = WORLD_SIZE / (2 * Math.PI)
const shibuyaLat = SPAWN.lat * Math.PI / 180
const shibuyaU = (SPAWN.lon + 180) / 360
const columns = 262144
// Place 109 inside its block. Keeping both adjacent corridors clear lets
// a stock offline car travel west from Shibuya without a forced detour.
const avenueU = shibuyaU + 47 / (WORLD_SIZE * Math.cos(shibuyaLat))
const blockDepth = 90
const crossStreetOffset = 27

type Rect = { west: number; north: number; east: number; south: number }
type Street = { class: RoadClass; width: number; lanes: number }
const townAvenue: Street = { class: 'primary', width: 22, lanes: 4 }
const boulevard: Street = { class: 'secondary', width: 15, lanes: 4 }
const sideStreet: Street = { class: 'minor', width: 8, lanes: 2 }

function hash(column: number, row: number, seed: number): number {
  let bits = Math.imul(column, 73856093) ^ Math.imul(row, 19349663) ^ Math.imul(seed, 83492791)
  bits = Math.imul(bits ^ (bits >>> 16), 0x85ebca6b)
  bits = Math.imul(bits ^ (bits >>> 13), 0xc2b2ae35)
  return ((bits ^ (bits >>> 16)) >>> 0) / 4294967296
}

function outline({ west, north, east, south }: Rect, cut = 0): Point[] {
  const points = [{ x: west, z: north }, { x: east - cut, z: north }]
  if (cut) points.push({ x: east, z: north + cut })
  points.push({ x: east, z: south }, { x: west, z: south })
  return points
}

function inset(box: Rect, x: number, z: number): Rect {
  return { west: box.west + x, east: box.east - x, north: box.north + z, south: box.south - z }
}

function developBlock(builder: TileBuilder, column: number, row: number, box: Rect,occupied?:(r:Rect)=>boolean): void {
  const width = box.east - box.west
  const depth = box.south - box.north
  if (width < 10 || depth < 10) return
  const park = hash(column, row, 11)
  if (park < 0.075 || (column === columns - 1 && row === -2)) {
    builder.area('park', [outline(box, 4)])
    if (park < 0.027&&!occupied?.(box)) {
      const pond = inset(box, width * 0.23, depth * 0.25)
      builder.area('water', [outline(pond, Math.min(width, depth) * 0.12)])
    }
    return
  }

  const parcelsAcross = hash(column, row, 12) < 0.4 ? 2 : 3
  const parcelWidth = width / parcelsAcross
  const parcelDepth = depth / 2
  for (let i = 0; i < parcelsAcross; i++) {
    for (let j = 0; j < 2; j++) {
      const seed = 31 + (i * 2 + j) * 8
      const density = hash(column, row, seed)
      const parcel: Rect = {
        west: box.west + i * parcelWidth, east: box.west + (i + 1) * parcelWidth,
        north: box.north + j * parcelDepth, south: box.north + (j + 1) * parcelDepth,
      }
      const footprint = inset(parcel, parcelWidth * (0.06 + 0.13 * density),
        parcelDepth * (0.05 + 0.12 * hash(column, row, seed + 1)))
      if(occupied?.(footprint))continue
      const tint = BUILDING_COLORS[Math.floor(hash(column, row, seed + 2) * BUILDING_COLORS.length)]
      const height = 6 + Math.round(10 * density * density) * 3.4
      const chamfer = density < 0.38 ? 0.15 * Math.min(parcelWidth, parcelDepth) : 0
      builder.building([outline(footprint, chamfer)], height, 0, tint)
      if (hash(column, row, seed + 3) < 0.34) {
        const upper = inset(footprint, parcelWidth * 0.20, parcelDepth * 0.19)
        builder.building([outline(upper)], height + 4.5, height, tint)
      }
    }
  }
}

function street(index: number, northSouth: boolean): Street {
  if (!northSouth && index % 8 === 0) return townAvenue
  return index % 4 === 0 ? boulevard : sideStreet
}

function rowAtV(v: number): number {
  const latitude = Math.atan(Math.sinh(Math.PI * (1 - 2 * v)))
  return ((shibuyaLat - latitude) * radius - crossStreetOffset) / blockDepth
}

function latitudeOfRow(row: number): number {
  return shibuyaLat - (row * blockDepth + crossStreetOffset) / radius
}

function vOfRow(row: number): number {
  return (1 - Math.asinh(Math.tan(latitudeOfRow(row))) / Math.PI) / 2
}

/** Block IDs live in a world grid. Each tile regenerates the same overlapping blocks
 * and passes them to the shared clipper. The longitude lattice wraps at ±180°.
 * Cross streets are spaced in ground metres; thinner polar blocks join in pairs. */
export function generateMock(builder: TileBuilder, x: number, y: number, z: number, span: number,fronts?:Front[]): void {
  const tileCount = 2 ** z
  const toZ = (row: number) => (vOfRow(row) * tileCount - y) * span
  const originColumn = (x / tileCount - avenueU) * columns
  const columnStep = tileCount / columns * span
  const toX = (column: number) => (column - originColumn) * columnStep

  // A geographic monument can straddle two otherwise unrelated synthetic
  // streets. Reserve its block on the deterministic grid, including the
  // neighbour's copy of a section crossing a tile seam.
  const monuments = landmarkFootprints({ x, y, z }, span, 180)
  const border=new Set(fronts?.filter(f=>!f.bufferOnly&&!f.corner).map(f=>f.side))
  const incoming=fronts?.some(f=>f.entries.length)
  const nodes:Point[]=[]
  const blocks:{column:number;row:number;rect:Rect}[]=[]
  const addStreet = (a: Point, b: Point, spec: Street, id: string) => {
    // On a mixed boundary the synthetic streets begin at the first
    // intersection, not at unrelated points along the real map edge.
    if(border.has(0)&&a.x<0||border.has(1)&&a.z<0||
       border.has(2)&&b.x>span||border.has(3)&&b.z>span)return
    if (monuments.length) {
      const pad = spec.width / 2 + 2.7
      const rect = { west: Math.min(a.x,b.x)-pad, east: Math.max(a.x,b.x)+pad,
        north: Math.min(a.z,b.z)-pad, south: Math.max(a.z,b.z)+pad }
      if (monuments.some(site => overlapsLandmark(site, [outline(rect)]))) return
    }
    builder.road([a,b], { ...spec, id })
  }

  // Include clipped portions of streets whose center lies just outside the tile.
  const pad = townAvenue.width * 0.5
  const firstRow = Math.floor(rowAtV((y - pad / span) / tileCount))
  const lastRow = Math.floor(rowAtV((y + 1 + pad / span) / tileCount))
  for (let row = firstRow; row <= lastRow; row++) {
    const regularWidth = WORLD_SIZE / columns * Math.cos(latitudeOfRow(row + 0.5))
    const stride = 2 ** Math.max(0, Math.ceil(Math.log2(70 / regularWidth)))
    const firstColumn = Math.floor((originColumn - pad / columnStep) / stride) * stride
    const lastColumn = originColumn + (span + pad) / columnStep
    const north = toZ(row)
    const south = toZ(row + 1)
    const northStreet = street(row, false)
    const southStreet = street(row + 1, false)
    for (let col = firstColumn; col <= lastColumn; col += stride) {
      const column = ((col % columns) + columns) % columns
      const west = toX(col)
      const east = toX(col + stride)
      const westStreet = street(column / stride, true)
      const eastStreet = street((column + stride) / stride, true)

      addStreet({ x: west, z: north }, { x: west, z: south }, westStreet, `mock/ns/${row}/${column}`)
      addStreet({ x: west, z: north }, { x: east, z: north }, northStreet, `mock/ew/${row}/${column}`)
      if(incoming&&west>2&&north>2&&west<span-2&&north<span-2)nodes.push({x:west,z:north})
      blocks.push({column,row,rect:{
        west: west + westStreet.width / 2 + 2, east: east - eastStreet.width / 2 - 2,
        north: north + northStreet.width / 2 + 2, south: south - southStreet.width / 2 - 2,
      }})
    }
  }
  const occupied=fronts?.length?gridApproaches(builder,fronts,nodes,span):undefined
  for(const {column,row,rect} of blocks)developBlock(builder,column,row,rect,occupied)
}
