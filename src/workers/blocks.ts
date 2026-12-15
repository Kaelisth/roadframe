import type { MeshData } from '../map/types'

const CELL = 72

/**
 * Sort whole triangles into contiguous XZ blocks off the main thread. Bounds
 * cover their full extent, including long road ribbons and clipped rooftops.
 * Layout per block: minX, minZ, maxX, maxZ, first index, index count.
 */
export function partitionMesh(mesh: MeshData, side: number) {
  // A handful of disconnected parks can span an entire square. Keeping
  // small surfaces in the same system prevents invisible neighbouring tiles
  // from being submitted just because their combined bounding sphere is large.
  if (mesh.indices.length === 0) return
  const stride = Math.ceil(side / CELL) + 1
  const slots = stride * stride
  const counts = new Uint32Array(slots)
  const ids = new Uint16Array(mesh.indices.length / 3)
  const { positions: p, indices: input } = mesh
  const bounds = new Float32Array(slots * 6)
  for (let i = 0; i < slots; i++) {
    bounds[6*i] = side
    bounds[6*i+1] = side
  }
  for (let i = 0; i < input.length; i += 3) {
    const a = input[i]*3, b = input[i+1]*3, c = input[i+2]*3
    const x = (p[a] + p[b] + p[c]) / 3, z = (p[a+2] + p[b+2] + p[c+2]) / 3
    // Buffered MVT data may legally straddle the edge. Clamp bin IDs only,
    // never the actual vertex positions or their measured bounding boxes.
    const slot = Math.min(stride-1, Math.max(0, Math.floor(x / CELL))) +
      stride * Math.min(stride-1, Math.max(0, Math.floor(z / CELL)))
    const j = slot*6
    ids[i/3] = slot
    counts[slot] += 3
    bounds[j] = Math.min(bounds[j],p[a],p[b],p[c])
    bounds[j+1] = Math.min(bounds[j+1],p[a+2],p[b+2],p[c+2])
    bounds[j+2] = Math.max(bounds[j+2],p[a],p[b],p[c])
    bounds[j+3] = Math.max(bounds[j+3],p[a+2],p[b+2],p[c+2])
  }
  let used = 0, offset = 0
  for (let slot = 0; slot < slots; slot++) {
    if (counts[slot] === 0) continue
    const j = 6*used++
    bounds.copyWithin(j, slot*6, slot*6+4)
    bounds[j+4] = offset
    bounds[j+5] = counts[slot]
    counts[slot] = offset
    offset += bounds[j+5]
  }
  const output = new Uint32Array(input.length)
  for (let i = 0; i < input.length; i += 3) {
    const slot = ids[i/3]
    const k = counts[slot]
    output[k] = input[i]
    output[k+1] = input[i+1]
    output[k+2] = input[i+2]
    counts[slot] += 3
  }
  mesh.indices = output
  mesh.blocks = bounds.slice(0,used*6)
}
