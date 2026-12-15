import { BufferGeometry, Float32BufferAttribute, type Color } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export function colored(shape: BufferGeometry, color: Color) {
  const geometry = shape.index ? shape.toNonIndexed() : shape
  if (geometry !== shape) shape.dispose()
  geometry.deleteAttribute('uv')
  const colors = new Float32Array(geometry.getAttribute('position').count * 3)
  for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i)
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}

export function merge(parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts)!
  for (const part of parts) part.dispose()
  return geometry
}
