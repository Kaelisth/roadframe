import { EdgeCuts, capPad } from './edgeCuts'
import { moveAxis } from './eastRiver'
import type { LocalFrame } from '../core/geo'
import type { CenterlineEvent, TileStream } from './stream'
import type { RoadLine, Source, TileId } from './types'

const CELL_SIZE = 32
const tileKey = (tile: TileId) => `${tile.z}/${tile.x}/${tile.y}`

interface Segment {
  key: string
  line: RoadLine
  ax: number
  az: number
  bx: number
  bz: number
  length: number
  tx: number
  tz: number
  startNode: boolean
  endNode: boolean
  startVertex: boolean
  endVertex: boolean
}

interface IndexedTile {
  id: TileId
  source: Source
  span: number
  lines: readonly RoadLine[]
  columns: number
  segments: Segment[]
  edgeCuts?: EdgeCuts
  cells: Map<number, number[]>
}

/** A segment in the current world frame. x/z is its closest point to the query
 * and t is measured from A to B in the original geometry's direction. */
export interface RoadHit extends Segment {
  tile: TileId
  source: Source
  width: number
  x: number
  z: number
  t: number
  distance: number
  crossing?: import('./eastRiver').Crossing
  fork?: import('./fork').ForkFrame
  directionX: number
  directionZ: number
}

function cellIndex(metres: number, tile: IndexedTile) {
  return Math.max(0, Math.min(tile.columns - 1, Math.floor(metres / CELL_SIZE)))
}

function buildTile(event: Extract<CenterlineEvent, {type: 'load'}>, span: number): IndexedTile {
  const key = tileKey(event.tile)
  const tile: IndexedTile = {
    id: event.tile, source: event.source, lines: event.lines, span, columns: Math.ceil(span / CELL_SIZE),
    segments: [], cells: new Map(), edgeCuts:event.source==='mock'?undefined:new EdgeCuts(span),
  }
  // Older payloads lack endpoint provenance. Never infer a junction from an
  // artificial clipping endpoint lying on a tile boundary.
  const inside = (x: number, z: number) =>
    Math.min(x, z, span - x, span - z) > 0.001

  event.lines.forEach(line => {
    if (line.access === 'private' || line.access === 'no' || !(line.width > 0)) return
    const p = line.points
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3]
      const dx = bx - ax, dz = bz - az
      const length = Math.hypot(dx, dz)
      if (!(length > 1e-6) || !Number.isFinite(length)) continue
      const index = tile.segments.length
      const startNode = i === 0 && (line.startNode ?? inside(ax, az))
      const endNode = i + 4 === p.length && (line.endNode ?? inside(bx, bz))
      tile.segments.push({
        key: `${key}/${index}`, line, ax, az, bx, bz,
        length, tx: dx / length, tz: dz / length,
        startNode, endNode, startVertex: i > 0 || startNode, endVertex: i + 4 < p.length || endNode,
      })
      const segment=tile.segments[index]
      const pad=segment.startVertex&&segment.endVertex?0:capPad
      if(pad){
        tile.edgeCuts?.add(segment,true)
        tile.edgeCuts?.add(segment,false)
      }
      const x0 = cellIndex(Math.min(ax, bx)-pad, tile), x1 = cellIndex(Math.max(ax, bx)+pad, tile)
      const z0 = cellIndex(Math.min(az, bz)-pad, tile), z1 = cellIndex(Math.max(az, bz)+pad, tile)
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const cell = z * tile.columns + x
          const entries = tile.cells.get(cell)
          if (entries) entries.push(index)
          else tile.cells.set(cell, [index])
        }
      }
    }
  })
  return tile
}

type TilePose = ReturnType<LocalFrame['tileTransform']>

function projectSegment(tile: IndexedTile, s: Segment, pose: TilePose, qx: number, qz: number, r: number) {
  const along = Math.max(0, Math.min(s.length, (qx - s.ax) * s.tx + (qz - s.az) * s.tz))
  const px = s.ax + s.tx * along, pz = s.az + s.tz * along
  const dx = px - qx, dz = pz - qz
  if (dx * dx + dz * dz > r * r) return
  const sign = s.line.oneWay === -1 ? -1 : 1
  const axis=s.line.crossing, fork=s.line.fork
  return {
    key: s.key, line: s.line, tile: tile.id, source: tile.source,
    ...(axis && {crossing:moveAxis(axis,pose.x,pose.z,pose.scale)}),
    ...(fork&&{fork:{x:pose.x+fork.x*pose.scale,z:pose.z+fork.z*pose.scale,k:fork.k*pose.scale}}),
    ax: pose.x + s.ax * pose.scale, az: pose.z + s.az * pose.scale,
    bx: pose.x + s.bx * pose.scale, bz: pose.z + s.bz * pose.scale,
    tx: s.tx, tz: s.tz, directionX: sign * s.tx, directionZ: sign * s.tz,
    startNode: s.startNode, endNode: s.endNode, startVertex: s.startVertex, endVertex: s.endVertex,
    width: s.line.width * pose.scale, length: s.length * pose.scale,
    x: pose.x + px * pose.scale, z: pose.z + pz * pose.scale,
    t: along / s.length, distance: Math.hypot(dx, dz) * pose.scale,
  } satisfies RoadHit
}

export class RoadIndex {
  private readonly tiles = new Map<string, IndexedTile>()
  private readonly unsubscribe: () => void
  private generation = 0

  constructor(stream: Pick<TileStream, 'onCenterlines'>, private readonly frame: LocalFrame) {
    this.unsubscribe = stream.onCenterlines(event => {
      const key = tileKey(event.tile)
      const old = this.tiles.get(key)
      if (event.type==='load' && old?.lines===event.lines && old.source===event.source) return
      const lookup=(id:TileId)=>this.tiles.get(tileKey(id))?.edgeCuts
      old?.edgeCuts?.connect(event.tile,lookup,true)
      if (event.type === 'unload') {
        if (this.tiles.delete(key)) this.generation++
      } else {
        const tile=buildTile(event, frame.tileGroundSize(event.tile))
        tile.edgeCuts?.connect(event.tile,lookup)
        this.tiles.set(key,tile)
        this.generation++
      }
    })
  }

  get revision() { return this.generation }
  hasTile(id: TileId) { return this.tiles.has(tileKey(id)) }
  readyAt(x: number, z: number) { return this.hasTile(this.frame.tileAt(x, z)) }

  /** Radius is a world-space distance to the centerline. A vehicle near a
   * seam can see segments from either side, including diagonally adjacent tiles. */
  query(x: number, z: number, radius: number): RoadHit[] {
    const hits: RoadHit[] = []
    for (const tile of this.tiles.values()) {
      const pose = this.frame.tileTransform(tile.id)
      const qx = (x - pose.x) / pose.scale, qz = (z - pose.z) / pose.scale
      const r = radius / pose.scale
      if (qx + r < -capPad || qz + r < -capPad ||
          qx - r > tile.span+capPad || qz - r > tile.span+capPad) continue
      const x0 = cellIndex(qx - r, tile), x1 = cellIndex(qx + r, tile)
      const z0 = cellIndex(qz - r, tile), z1 = cellIndex(qz + r, tile)
      const seen = new Set<number>()
      for (let cz = z0; cz <= z1; cz++) {
        for (let cx = x0; cx <= x1; cx++) {
          const entries = tile.cells.get(cz * tile.columns + cx)
          if (!entries) continue
          for (const index of entries) {
            if (seen.has(index)) continue
            seen.add(index)
            const hit = projectSegment(tile, tile.segments[index], pose, qx, qz, r)
            if (hit) hits.push(hit)
          }
        }
      }
    }
    return hits
  }

  /** Read-only snapshots in the current render frame. Omitting the tile visits
   * every resident public segment. Hold the key and line identity across frames. */
  *segments(id?: TileId): IterableIterator<Readonly<RoadHit>> {
    const resident = id ? [this.tiles.get(tileKey(id))] : this.tiles.values()
    for (const tile of resident) {
      if (!tile) continue
      const pose = this.frame.tileTransform(tile.id)
      for (const segment of tile.segments) {
        yield projectSegment(tile, segment, pose, segment.ax, segment.az, Infinity)!
      }
    }
  }

  /** Reproject a retained candidate after rebasing. Compare its line object
   * with the previous hit to detect reuse of its ordinal by a replacement. */
  resolve(key: string, x: number, z: number): RoadHit | undefined {
    const split = key.lastIndexOf('/')
    const tile = this.tiles.get(key.slice(0, split))
    const segment = tile?.segments[Number(key.slice(split + 1))]
    if (!tile || !segment || segment.key !== key) return
    const pose = this.frame.tileTransform(tile.id)
    return projectSegment(tile, segment, pose, (x - pose.x) / pose.scale, (z - pose.z) / pose.scale, Infinity)
  }

  /** Recovery can use all resident tiles even on a sparse map. Most calls
   * finish in the first, local grid query. */
  nearest(x: number, z: number): RoadHit | undefined {
    for (const radius of [32, 128, 512, Infinity]) {
      let nearest: RoadHit | undefined
      for (const hit of this.query(x, z, radius)) {
        // A collinear cut is rounded to tile-local Float32. A difference
        // below a millimetre cannot distinguish the upper deck from the
        // same street below it. Prefer street level on those ties.
        const delta=nearest?hit.distance-nearest.distance:0
        if(!nearest||delta<-.001||Math.abs(delta)<=.001&&(
          Math.abs(hit.line.layer)<Math.abs(nearest.line.layer)||
          Math.abs(hit.line.layer)===Math.abs(nearest.line.layer)&&delta<0))nearest=hit
      }
      if (nearest) return nearest
    }
  }

  dispose() {
    this.unsubscribe()
    this.tiles.clear()
    this.generation++
  }
}
