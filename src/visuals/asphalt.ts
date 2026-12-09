import {
  DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace,
} from 'three'

/** Filtered height and pigment of the same aggregate stones. Both maps repeat
 * over a 2 m patch; 512 texels resolve individual millimetre-scale grains. */
export function asphaltMaps(maxAnisotropy: number) {
  const side = 512, lattice = 144
  let state = 0xcfc697d
  const random = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0
    return state / 4294967296
  }
  const centresX = Float32Array.from({ length: lattice * lattice }, random)
  const centresY = Float32Array.from({ length: lattice * lattice }, random)
  const mineral = Float32Array.from({ length: lattice * lattice }, random)
  const mottling = Float32Array.from({ length: 16 * 16 }, random)
  const height = new Float32Array(side * side)
  const albedo = new Uint8Array(side * side * 4)
  const normals = new Uint8Array(albedo.length)
  const mask = side - 1

  for (let y = 0; y < side; y++) {
    const sy = y * lattice / side, cy = Math.floor(sy)
    for (let x = 0; x < side; x++) {
      const sx = x * lattice / side, cx = Math.floor(sx)
      let nearest = Infinity, next = Infinity, stone = 0
      // A wrapped Voronoi field leaves dark binder between the angular chips.
      for (let j = -1; j <= 1; j++) {
        const row = (cy + j + lattice) % lattice * lattice
        for (let i = -1; i <= 1; i++) {
          const k = row + (cx + i + lattice) % lattice
          const dx = cx + i + .16 + .68 * centresX[k] - sx
          const dy = cy + j + .16 + .68 * centresY[k] - sy
          const d = dx * dx + dy * dy
          if (d < nearest) { next = nearest; nearest = d; stone = k }
          else if (d < next) next = d
        }
      }
      const ridge = Math.min(1, (next - nearest) * 3.8)
      const chip = mineral[stone], grain = random()
      const column = x >> 5, row = y >> 5, u = (x & 31) / 32, v = (y & 31) / 32
      const a = row * 16, b = ((row + 1) & 15) * 16, right = (column + 1) & 15
      const patch = (1 - v) * ((1 - u) * mottling[a + column] + u * mottling[a + right]) +
        v * ((1 - u) * mottling[b + column] + u * mottling[b + right])
      const k = y * side + x
      height[k] = ridge * (.27 + .35 * chip) + .12 * grain + .17 * patch
      const tone = 131 + 27 * patch + 15 * grain + ridge * (13 + 28 * chip)
      const quartz = Math.max(0, chip - .86) * 75 * ridge
      albedo[4 * k] = tone + quartz
      albedo[4 * k + 1] = tone + 2 + quartz * .43
      albedo[4 * k + 2] = tone + 4 - quartz * .12
      albedo[4 * k + 3] = 255
    }
  }

  // Central differences wrap across BOTH edges. DataTexture rows are bottom-up,
  // so increasing the row index is increasing normal-map v.
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const dx = (height[y * side + ((x - 1) & mask)] - height[y * side + ((x + 1) & mask)]) * .92
      const dy = (height[((y - 1) & mask) * side + x] - height[((y + 1) & mask) * side + x]) * .92
      const k = 4 * (y * side + x), length = Math.hypot(dx, dy, 1)
      normals[k] = Math.round(127.5 * (dx / length + 1))
      normals[k + 1] = Math.round(127.5 * (dy / length + 1))
      normals[k + 2] = Math.round(127.5 * (1 / length + 1))
      normals[k + 3] = 255
    }
  }
  const make = (data: Uint8Array<ArrayBuffer>, name: string) => {
    const texture = new DataTexture(data, side, side)
    texture.name = name
    texture.wrapS = texture.wrapT = RepeatWrapping
    texture.repeat.setScalar(.5)
    texture.magFilter = LinearFilter
    texture.minFilter = LinearMipmapLinearFilter
    texture.generateMipmaps = true
    texture.anisotropy = Math.max(1, Math.min(8, maxAnisotropy))
    texture.needsUpdate = true
    return texture
  }
  const color = make(albedo, 'Asphalt aggregate · sRGB')
  color.colorSpace = SRGBColorSpace
  return { color, normal: make(normals, 'Asphalt aggregate · tangent normals') }
}
