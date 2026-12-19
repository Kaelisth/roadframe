export interface TileId { z: number; x: number; y: number }
export type Source = 'live' | 'mock' | 'archive'
export type SourceMode = 'auto' | 'mock' | 'atlas'
/** A bundled excerpt and a live update can meet on the same geographic
 * route. Generated streets have a different topology and cannot. */
export function sameNetwork(a:Source,b:Source) { return (a==='mock')===(b==='mock') }
// Readers also accept phase-1 payloads with separate water / parks buffers.
export const groups = ['buildings', 'roads', 'surfaces', 'water', 'parks'] as const
export type GroupName = (typeof groups)[number]
export interface MeshData {
  positions: Float32Array
  /** Workers use normalized byte attributes. Unpacked analysis meshes retain floats. */
  normals: Float32Array | Int8Array
  colors: Float32Array | Uint8Array
  indices: Uint32Array
  /** Spatial bounds and index ranges for visibility compaction. */
  blocks?: Float32Array
  /** Position along the original wall, width, height in 1/32 m, and building finish seed. */
  facade?: Uint16Array
  /** First vertex of each near-field eligible wall, independent of index reordering. */
  wallStarts?: Uint32Array
  /** Flat foundation height paired with each near wall. */
  footings?:Float32Array
  /** Physical texture coordinates in metres, interleaved U/V. */
  uvs?: Float32Array
  /** Road batch only: width in metres, lanes, finish (-1 plaza, 0 asphalt, 1 paint, 2 kerb, 3 guardrail, 4 delineator). */
  // The uploaded form stores width in mm, then 128 + (finish+2)*64 + lanes+8.
  roadInfo?: Float32Array|Uint16Array
}
export const roadClasses = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'] as const
export type RoadClass = (typeof roadClasses)[number]
/** Coordinates are interleaved x/z ground metres from the tile's NW corner.
 * Original line direction is retained, including reverse-only OSM ways. */
export interface RoadLine {
  id: string
  /** Original road name, plus the international variant when present. */
  name?: string
  nameEn?: string
  points: Float32Array
  /** A grade-separated approach in tile space. */
  crossing?: import('./eastRiver').Crossing
  roadClass: RoadClass
  /** The two inner lanes carry the California Street cable. */
  cable?:boolean
  /** Generated approach, including its final section on the receiving street's layer. */
  gridLink?:boolean
  /** Only the first section can connect across data sources at a real map limit. */
  outlet?:boolean
  /** Surveyed open road junction in the same local metres as points. */
  fork?:import('./fork').ForkFrame
  width: number
  layer: number
  oneWay: -1 | 0 | 1
  access: string
  brunnel: 'bridge' | 'tunnel' | ''
  /** True at source line ends, false at clipping cuts. Older tiles may omit these flags. */
  startNode?: boolean
  endNode?: boolean
}
export interface TileFurniture {
  /** Interleaved tile-local x, z, rotation around Y (local +Z faces the road), road surface y. */
  lamps: Float32Array
  /** Interleaved tile-local x, z, rotation around Y, uniform scale. */
  trees: Float32Array
  /** Low shrub clusters, in the same x/z/yaw/scale layout as trees. */
  shrubs: Float32Array
  /** Junction masts: x, z, inward yaw, road deck. */
  crossings?: Float32Array
  /** Clear sidewalk runs: midpoint x, z, tangent yaw, length, height. */
  walks?: Float32Array
  /** Exterior ground-storey segments for nearby contact lighting. ax, az, bx, bz, seed. */
  frontages?: Float32Array
  /** Lake-town joinery strip. Midpoint x,z, facing x,z, bay width,
   * bay count, sill height, floor height and storeys (negative at entry). */
  verandas?: Float32Array
  /** Flush facade mounts: x, z, bottom Y, outward yaw, sign height, palette index. */
  signs?: Float32Array
  /** Roof obstruction light centres: x, z, elevation in metres. */
  beacons?: Float32Array
}
export type PlaceKind = 'metro' | 'bus' | 'culture' | 'park' | 'stay' | 'cafe' | 'food' | 'shop' | 'bike' | 'parking'
/** Points and lines use the same NW anchor. All labels are untrusted text. */
export interface Place {
  x: number
  z: number
  name: string
  nameEn?: string
  kind: PlaceKind
}
export interface Portal {
  x: number; z: number; tx: number; tz: number
  width: number; length: number; name: string; nameEn?: string
}
export interface TileData {
  id: TileId
  source: Source
  meshes: Partial<Record<GroupName, MeshData>>
  centerlines: RoadLine[]
  /** Building survey records present in this live child tile. */
  surveyCount?: number
  /** Number of measured Shibuya upper shells carried by the building batch. */
  envelopes?:number
  /** Nonzero for live tiles with relief under a featured bridge. */
  basin?:number
  places?: Place[]
  portals?: Portal[]
  /** Per ring: signed vertex count (negative for holes), height in metres
   * or -1 for water / -2 for park, then x,z in eighths of a metre. */
  plan?: Int16Array
  furniture?: TileFurniture
}
export interface TileJob {
  /** Isolate the closed event from public through traffic and live map revisions. */
  circuit?:import('../core/cities').CircuitId
  /** Official FV64 alignment, open in both directions. */
  atlantic?:boolean
  /** Authoritative station grade on archived and live Shibuya streets. */
  valley?:boolean
  marine?:boolean
  requestId: number
  planOnly?: boolean
  /** Authoring only. Export the original lane positions for survey registration. */
  unregistered?: boolean
  /** Standalone demo grids in the mountains must not follow the canyon floor. */
  flatGrid?: boolean
  fronts?:import('./seams').Front[]
  id: TileId
  /** Physical side length of the requested child in the shared reference-latitude scale. */
  size: number
  source: Source
  /** Actual source tile, possibly a coarser parent. */
  sourceId?: TileId
  /** Surveyed buildings for one child tile, independently replaceable. */
  buildings?:ArrayBuffer
  bytes?: ArrayBuffer
}
export type TileReply = {requestId: number; data: TileData} | {requestId: number; error: string}
