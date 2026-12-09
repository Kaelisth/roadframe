import {
  BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, SRGBColorSpace, Vector3,
} from 'three'

const SIDE = 256
const clamp01 = (v: number) => Math.max(0, Math.min(v, 1))

/** Draw a deterministic spray of lanceolate leaves. RGB carries a subtle midrib
 * and front/back value variation. Alpha is reserved for the actual cutout. */
function paintLeaves(pixels: Uint8ClampedArray) {
  let seed = 0x74b123
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }

  function blade(x: number, y: number, angle: number, length: number, width: number, value: number) {
    const c = Math.cos(angle), s = Math.sin(angle)
    const rx = Math.abs(c * length) + Math.abs(s * width) + 1
    const ry = Math.abs(s * length) + Math.abs(c * width) + 1
    const bend = (random() - 0.5) * .65
    for (let iy = Math.max(0, Math.floor(y-ry)); iy < Math.min(SIDE, y+ry); iy++) {
      for (let ix = Math.max(0, Math.floor(x-rx)); ix < Math.min(SIDE, x+rx); ix++) {
        const dx = ix + .5 - x, dy = iy + .5 - y
        const u = (dx*c + dy*s) / length
        if (Math.abs(u) >= 1) continue
        const profile = 1 - u*u
        const v = (-dx*s + dy*c) / width - bend*profile
        const coverage = clamp01((profile * (1-.31*Math.abs(u)) - Math.abs(v)) * width + .45)
        if (!coverage) continue
        const ridge = .14 * (1 - Math.min(1, 6*Math.abs(v)))
        const light = value * (1 + ridge + .08*v - .05*u)
        const i = 4 * (iy*SIDE + ix)
        const oldAlpha = pixels[i+3] / 255
        const alpha = coverage + oldAlpha * (1 - coverage)
        const w = coverage / alpha
        pixels[i]   += w * (230*light - pixels[i])
        pixels[i+1] += w * (238*light - pixels[i+1])
        pixels[i+2] += w * (215*light - pixels[i+2])
        pixels[i+3] = 255*alpha
      }
    }
  }

  // Stagger branch fans around a few broad, irregular lobes. Smaller satellite
  // leaves and the spaces between sprays preserve the silhouette at road level.
  for (let clump = 0; clump < 48; clump++) {
    const radius = Math.sqrt((clump + .35) / 48)
    const a = clump * 2.39996 + random() * .22
    const x = 125 + Math.cos(a) * radius * 91 + 6*Math.sin(3*a)
    const y = 126 + Math.sin(a) * radius * 85 + 6*Math.cos(5*a)
    const front = .51 + .31 * random() + .09*(1 - y / SIDE)
    const fan = a + (random()-.5) * 1.4
    for (let twig = 0; twig < 3; twig++) {
      const direction = fan + (twig-1)*.85
      const c = Math.cos(direction), s = Math.sin(direction)
      const reach = 12 + random()*12
      blade(x + c*reach*.4, y + s*reach*.4, direction, reach*.6, .95, front*.74)
      for (let leaf = 0; leaf < 9; leaf++) {
        const side = leaf % 2 ? -1 : 1
        const t = leaf/9
        const theta = direction + side * (.40 + random()*.72)
        const length = 4.3 + random()*4.7 + (1-t)*1.4
        blade(x + c*reach*t + Math.cos(theta)*length*.75, y + s*reach*t + Math.sin(theta)*length*.75,
          theta, length, length*(.30+random()*.19), front + random()*.23)
      }
    }
  }
}

export function leafTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = SIDE
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(SIDE, SIDE)
  paintLeaves(image.data)
  ctx.putImageData(image, 0, 0)
  const map = new CanvasTexture(canvas)
  map.name = 'Broadleaf sprays · RGBA cutout'
  map.colorSpace = SRGBColorSpace
  return map
}

// Clipped corners reduce overdraw outside the leaf texture's silhouette.
const outline = [
  [.24, .04], [.74, .04], [.98, .30], [.98, .72],
  [.73, .98], [.26, .98], [.025, .73], [.025, .28],
]

/** Six slightly bowed sprays for trees. The top spray faces upward so the
 * stationary chase camera sees foliage between the upright cards. */
export function leafCards(shrub: boolean) {
  const positions: number[] = [], normals: number[] = [], uvs: number[] = [], colors: number[] = []
  const crownY = shrub ? .49 : 4.12
  const count = shrub ? 4 : 6
  const p = new Vector3(), n = new Vector3(), tint = new Color()
  for (let i = 0; i < count; i++) {
    const cap = i === count-1
    const angle = i * Math.PI / (count-1) + [.05, .12, -.09][i%3]
    const dx = Math.cos(angle), dz = Math.sin(angle)
    const tilt = cap ? 1.22 : [-.24, .28, -.15, .35, -.21][i]
    const h = shrub ? (cap ? .78 : .56) : (cap ? 1.58 : 2.08+(i%3)*.13)
    const w = shrub ? .98-(i%2)*.14 : 2.15-(i%3)*.16
    const cx = (cap ? -.11 : .34*Math.cos(i*2.4)) * (shrub ? .34 : 1)
    const cz = (cap ? .19 : .34*Math.sin(i*2.4)) * (shrub ? .34 : 1)
    const cy = crownY + (cap ? (shrub ? .28 : 1) : (i%3-1)*(shrub ? .05 : .16))
    function vertex(u: number, v: number) {
      const x = w*(2*u-1), y = h*(2*v-1)
      const bulge = (1 - Math.min(1, Math.hypot(2*u-1, 2*v-1))) * w * .19
      const depth = y * Math.sin(tilt) + bulge
      p.set(cx + dx*x - dz*depth, cy + y*Math.cos(tilt), cz + dz*x + dx*depth)
      p.toArray(positions, positions.length)
      n.set(p.x / w, (p.y-crownY) / (shrub ? .62 : 2.18) + .22, p.z / w).normalize()
      n.toArray(normals, normals.length)
      uvs.push(i%2 ? 1-u : u, v)
      const sun = clamp01(.53 + n.y*.46)
      tint.setRGB(.65+.35*sun, .76+.24*sun, .82-.065*sun)
      tint.toArray(colors, colors.length)
    }
    for (let j=0; j<outline.length; j++) {
      vertex(.5, .5)
      vertex(outline[j][0], outline[j][1])
      const next = outline[(j+1)%outline.length]
      vertex(next[0], next[1])
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2))
  return geometry
}

const crowns = ['#508657', '#659551', '#468976', '#74a05b', '#588359', '#819a57', '#57977a']
export function plantTint(x: number, z: number, shrub: boolean, result: Color) {
  let hash = Math.imul(Math.round(x*4), 73856093) ^ Math.imul(Math.round(z*4), 19349663)
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b)
  hash = (hash ^ (hash >>> 16)) >>> 0
  const accent = hash % 89
  const hex = !shrub && accent < 3 ? ['#d4b1b3', '#b2985d', '#a9a574'][accent] : crowns[hash % crowns.length]
  return result.set(hex).multiplyScalar((shrub ? .78 : .94) + ((hash >>> 8) % 29) / 100)
}
