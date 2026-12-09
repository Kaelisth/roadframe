export interface TileId { z: number; x: number; y: number }
export type Source = 'live' | 'mock'
export type SourceMode = 'auto' | 'mock'
// Readers also accept phase-1 payloads with separate water / parks buffers.
export const groups = ['buildings', 'roads', 'surfaces', 'water', 'parks'] as const
export type GroupName = (typeof groups)[number]
export interface MeshData {
  positions: Float32Array
  normals: Float32Array
  colors: Float32Array
  indices: Uint32Array
  /** Physical texture coordinates in metres, interleaved U/V. */
  uvs?: Float32Array
  /** Road batch only: width in metres, lanes, finish (0 asphalt, 1 paint, 2 kerb, 3 guardrail). */
  roadInfo?: Float32Array
}
export const roadClasses = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'minor', 'service'] as const
export type RoadClass = (typeof roadClasses)[number]
/** Coordinates are interleaved x/z ground metres from the tile's NW corner.
 * Original line direction is retained, including reverse-only OSM ways. */
export interface RoadLine {
  id: string
  points: Float32Array
  roadClass: RoadClass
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
  /** Flush facade mounts: x, z, bottom Y, outward yaw, sign height, palette index. */
  signs?: Float32Array
  /** Roof obstruction light centres: x, z, elevation in metres. */
  beacons?: Float32Array
}
export interface TileData {
  id: TileId
  source: Source
  meshes: Partial<Record<GroupName, MeshData>>
  centerlines: RoadLine[]
  furniture?: TileFurniture
}
export interface TileJob {
  requestId: number
  id: TileId
  /** Physical side length of the requested child in the shared reference-latitude scale. */
  size: number
  source: Source
  /** Actual source tile, possibly a coarser parent. */
  sourceId?: TileId
  bytes?: ArrayBuffer
}
export type TileReply = {requestId: number; data: TileData} | {requestId: number; error: string}
