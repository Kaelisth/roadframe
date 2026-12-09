import {
  CanvasTexture, Color, type ColorRepresentation, MeshLambertMaterial, MeshStandardMaterial,
  RepeatWrapping, SRGBColorSpace,
} from 'three'
import { GROUND_COLOR } from '../core/palette'
import type { GroupName } from '../map/types'

const clamp01 = (n: number) => Math.max(0, Math.min(1, n))

/** Periodic, deterministic aggregate and fine grains, in one mipmapped 4 m patch. */
function asphaltTexture(maxAnisotropy: number) {
  const side = 256
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = side
  const ctx = canvas.getContext('2d')!
  const pixels = ctx.createImageData(side, side)
  let seed = 9013
  function random() {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 4294967296
  }
  const grid = Float32Array.from({ length: 16 * 16 }, random)
  const cell = (x: number, y: number) => grid[(y % 16) * 16 + x % 16]
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t
  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      const i = x >> 4, j = y >> 4
      const u = (x % 16) / 16, v = (y % 16) / 16
      const coarse = lerp(lerp(cell(i,j), cell(i+1,j), u), lerp(cell(i,j+1), cell(i+1,j+1), u), v)
      const grain = 171 + 32 * coarse + 47 * random() + (random() > 0.985 ? 18 : 0)
      const offset = (y * side + x) * 4
      pixels.data[offset] = grain
      pixels.data[offset + 1] = grain + 2
      pixels.data[offset + 2] = grain + 4
      pixels.data[offset + 3] = 255
    }
  }
  ctx.putImageData(pixels, 0, 0)
  const texture = new CanvasTexture(canvas)
  texture.name = 'Asphalt · four metre repeat'
  texture.colorSpace = SRGBColorSpace
  texture.wrapS = texture.wrapT = RepeatWrapping
  texture.repeat.setScalar(0.25)
  texture.anisotropy = Math.max(1, Math.min(8, maxAnisotropy))
  return texture
}

const facadeVarying = 'varying vec2 vFacadeUV; varying vec2 vFacadeSurface;'
const facadeFunctions = `
float rfHash(vec2 p) {
  vec3 v = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}
// Analytic antialiasing keeps thin window frames quiet as the camera moves.
float rfBand(float p, float lo, float hi, float aa) {
  return smoothstep(lo-aa, lo+aa, p) * (1.0-smoothstep(hi-aa, hi+aa, p));
}
`

export class TileMaterials {
  readonly buildings = new MeshStandardMaterial({ vertexColors: true, roughness: 0.77, metalness: 0.05 })
  readonly roads: MeshStandardMaterial
  readonly surfaces = new MeshLambertMaterial({ vertexColors: true })
  private readonly night = { value: 1 }
  private readonly wetness = { value: 0 }
  private readonly ground = { value: new Color(0x425675) }
  private readonly sourceGround = { value: new Color(GROUND_COLOR) }
  private readonly texture: CanvasTexture

  constructor(maxAnisotropy: number) {
    this.texture = asphaltTexture(maxAnisotropy)
    this.roads = new MeshStandardMaterial({ vertexColors: true, map: this.texture })
    this.buildings.name = 'City facades'
    this.roads.name = 'Asphalt'
    this.surfaces.name = 'Parks and water'
    this.surfaces.color.setRGB(0.51, 0.64, 0.68)
    this.setWetness(0)

    const building = this.buildings
    building.onBeforeCompile = shader => {
      shader.uniforms.uNightFactor = this.night
      shader.uniforms.uGroundTint = this.ground
      shader.uniforms.uSourceGround = this.sourceGround
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + facadeVarying)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vFacadeUV = uv;
          vFacadeSurface = vec2(normal.y, position.y);`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          ${facadeVarying}
          uniform float uNightFactor;
          uniform vec3 uGroundTint;
          uniform vec3 uSourceGround;
          ${facadeFunctions}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float pane = 0.0;
          vec3 interior = vec3(0.0);
          if (abs(vFacadeSurface.x) < 0.5) {
            vec2 grid = vFacadeUV / vec2(2.8, 3.4);
            vec2 room = floor(grid), coord = fract(grid);
            vec2 aa = clamp(fwidth(grid)*0.72, vec2(.008), vec2(.22));
            // Ratios cancel the baked vertical AO. A whole building therefore keeps
            // the same glazing system across heights, orientations and tile cuts.
            vec2 finish = floor(180.0 * vColor.rb / max(vColor.g, 0.001) + 0.5);
            float wing = rfHash(finish);
            float ribbon = step(.33, wing) * (1.0-step(.63, wing));
            float punched = step(.63, wing);
            float frame = .095 - .058 * ribbon + .12 * punched;
            float bottom = .20 + .17 * ribbon + .04 * punched;
            float top = .79 - .10 * ribbon;
            float lobby = (1.0 - step(1.0, grid.y)) * step(.30,wing);
            bottom = mix(bottom, .07, lobby);
            pane = rfBand(coord.x, frame, 1.0-frame, aa.x) * rfBand(coord.y, bottom, top, aa.y);
            float cornice = rfBand(coord.y, .90, .98, aa.y);
            float light = rfHash(room + 15.3);
            float suite = rfHash(vec2(floor(room.x/(2.0+2.0*ribbon)),room.y));
            float occupied = smoothstep(.69, .76, suite) * smoothstep(.06, .34, light);
            float floorTone = rfHash(vec2(floor(room.x/10.0),room.y));
            float power = occupied * (.34 + .9 * floorTone) + .19 * step(.82,light);
            power = max(power, lobby*(.27 + .32*floorTone));
            float mullionShade = 1.0 - .43*rfBand(coord.x, .47, .52, aa.x);
            float shade = mix(.49,1.0,smoothstep(bottom,top,coord.y)) * mullionShade;
            float warm = smoothstep(.17, .58, rfHash(vec2(floor(room.x/7.0),floor(room.y/2.0))+4.2));
            vec3 lamp = mix(vec3(.94,1.85,2.48),vec3(3.1,1.58,.63),warm);
            interior = lamp * (power * shade);
            vec3 cladding = mix(vec3(.22,.28,.35), vec3(.52,.46,.39), wing);
            cladding *= mix(1.0, .82, uNightFactor);
            vec3 glass = mix(vec3(.032,.061,.092),vec3(.075,.148,.185),suite);
            diffuseColor.rgb *= mix(cladding * (1.0 + .30 * cornice), glass, pane);
          } else if (vFacadeSurface.y < 0.0) {
            // The baked AO skirt carries a prelit base tint from the worker.
            diffuseColor.rgb *= uGroundTint / uSourceGround;
          } else {
            // A continuous height tint avoids precision noise on flat roofs.
            float roofTone = .5 + .5 * sin(vFacadeSurface.y * .69);
            diffuseColor.rgb *= mix(vec3(.16,.20,.25),vec3(.29,.32,.36),roofTone)
              * mix(1.0,.68,uNightFactor);
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, .32, pane);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += interior * pane * mix(.012,1.0,uNightFactor);`)
    }

    this.roads.onBeforeCompile = shader => {
      shader.uniforms.uWetness = this.wetness
      shader.uniforms.uNightFactor = this.night
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uWetness; uniform float uNightFactor;')
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          // Aggregate protrudes through the water film in the rougher areas.
          roughnessFactor = clamp(roughnessFactor + uWetness * (.56 - sampledDiffuseColor.g) * .26, .12, 1.0);`)
        .replace('#include <opaque_fragment>', `
          float grazing = pow(1.0-max(0.0,dot(normal,normalize(vViewPosition))),2.0);
          outgoingLight += vec3(.008,.021,.039) * uWetness*uNightFactor * (.35 + 1.65*grazing)
            * (.55+sampledDiffuseColor.g);
          #include <opaque_fragment>`)
    }
  }

  forGroup(group: GroupName) {
    if (group === 'buildings') return this.buildings
    if (group === 'roads') return this.roads
    return this.surfaces
  }

  setNightFactor(value: number, ground?: ColorRepresentation) {
    this.night.value = clamp01(value)
    if (ground !== undefined) this.ground.value.set(ground)
  }

  setWetness(value: number) {
    const wet = clamp01(value)
    this.wetness.value = wet
    this.roads.roughness = 0.88 - 0.69 * wet
    this.roads.metalness = 0.035 + 0.29 * wet
    this.roads.color.setRGB(0.81 - 0.32*wet, 0.86 - 0.29*wet, 0.92 - 0.23*wet)
  }

  dispose() {
    this.texture.dispose()
    this.buildings.dispose()
    this.roads.dispose()
    this.surfaces.dispose()
  }
}
