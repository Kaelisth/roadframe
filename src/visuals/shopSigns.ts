import {
  BoxGeometry, DataTexture, LinearFilter, LinearMipmapLinearFilter, MeshLambertMaterial,
  RedFormat, type BufferGeometry,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// A tiny letterpress atlas stays readable at the glass edge. Each column holds
// one vertical name, with gutters for mip filtering and a fine cap/bar motif.
const words = ['CAFE', 'BOOKS', 'HOTEL', 'JAZZ', 'BISTRO', 'VINYL', 'RAMEN', 'FILM']
const type: Record<string, number[]> = {
  A: [14,17,17,31,17,17,17], B: [30,17,17,30,17,17,30], C: [15,16,16,16,16,16,15],
  E: [31,16,16,30,16,16,31], F: [31,16,16,30,16,16,16], H: [17,17,17,31,17,17,17],
  I: [14,4,4,4,4,4,14], J: [7,2,2,2,2,18,12], K: [17,18,20,24,20,18,17],
  L: [16,16,16,16,16,16,31], M: [17,27,21,21,17,17,17], N: [17,25,25,21,19,19,17],
  O: [14,17,17,17,17,17,14], R: [30,17,17,30,20,18,17], S: [15,16,16,14,1,1,30],
  T: [31,4,4,4,4,4,4], V: [17,17,17,17,17,10,4], Y: [17,17,10,4,4,4,4],
  Z: [31,1,2,4,8,16,31],
}

function signAtlas() {
  const cell = 32, height = 128, width = cell * words.length
  const pixels = new Uint8Array(width * height)
  for (const [index, word] of words.entries()) {
    const stamp = (x: number, y: number, ink: number) => {
      pixels[(height - 1 - y) * width + index * cell + x] = ink
    }
    const top = Math.floor((height - word.length * 18 + 4) / 2)
    for (const [line, letter] of Array.from(word).entries()) {
      const glyph = type[letter]
      for (let y = 0; y < 14; y++) {
        const row = glyph[Math.floor(y / 2)]
        for (let x = 0; x < 15; x++) {
          if (row & (16 >> Math.floor(x / 3))) stamp(9 + x, top + 18 * line + y, 255)
        }
      }
    }
    for (let x = 6; x < 26; x++) { stamp(x, 7, 154); stamp(x, 120, 154) }
    for (let x = 12; x < 20; x++) stamp(x, 10, 225)
  }
  const atlas = new DataTexture(pixels, width, height, RedFormat)
  atlas.name = 'Vertical shop lettering'
  atlas.magFilter = LinearFilter
  atlas.minFilter = LinearMipmapLinearFilter
  atlas.generateMipmaps = true
  atlas.needsUpdate = true
  return atlas
}

function bladeGeometry() {
  // Local +Z points from the supporting wall towards the street, Y starts at
  // the lower edge. Only the two long faces carry lettering; the rest is steel.
  const face = new BoxGeometry(.16, 1, 1.04).translate(0, .5, .70)
  const normal = face.getAttribute('normal'), uv = face.getAttribute('uv')
  for (let i = 0; i < uv.count; i++) if (Math.abs(normal.getX(i)) < .95) uv.setX(i, -1)
  const parts: BufferGeometry[] = [face]
  for (const y of [.13, .84]) {
    const bracket = new BoxGeometry(.085, .054, .24).translate(0, y, .104)
    const uv = bracket.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setX(i, -1)
    parts.push(bracket)
  }
  const geometry = mergeGeometries(parts)!
  for (const part of parts) part.dispose()
  return geometry
}

export const shopColors = [0xf16058, 0x35daca, 0xffb740, 0x5bbce8, 0xf07e9b, 0xe79c5a]

/** A whole tile shares one blade mesh and one atlas across all shop names. */
export class ShopSigns {
  readonly geometry = bladeGeometry()
  private readonly atlas = signAtlas()
  readonly material = new MeshLambertMaterial({ map: this.atlas })
  readonly night = { value: 1 }

  constructor() {
    this.material.name = 'Enamel storefront lightboxes'
    const varying = 'varying float vShopVariant;'
    this.material.onBeforeCompile = shader => {
      shader.uniforms.uShopNight = this.night
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\n' + varying)
        .replace('#include <uv_vertex>', `#include <uv_vertex>
          vShopVariant = mod(floor(abs(instanceMatrix[3].x * .19 + instanceMatrix[3].z * .47)), 8.0);`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + varying + '\nuniform float uShopNight;')
        .replace('#include <map_fragment>', `
          float shopFace = step(0.0, vMapUv.x);
          float ink = texture2D(map, vec2((vShopVariant + clamp(vMapUv.x, .02, .98)) / 8.0, vMapUv.y)).r;
          vec3 enamel = vColor.rgb;
          diffuseColor.rgb *= mix(vec3(.042,.048,.059), mix(.025 + .53 * enamel, vec3(.87,.89,.84), ink), shopFace);
          totalEmissiveRadiance += shopFace * uShopNight *
            mix(enamel * .86, mix(enamel, vec3(1.), .71) * 3.9, ink);`)
        // The face shader uses the per-instance pigment only on the enamel.
        .replace('#include <color_fragment>', '')
    }
  }

  dispose() {
    this.geometry.dispose()
    this.material.dispose()
    this.atlas.dispose()
  }
}
