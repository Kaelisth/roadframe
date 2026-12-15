import {
  Color, DataTexture, DataUtils, EquirectangularReflectionMapping, HalfFloatType, LinearSRGBColorSpace,
  PMREMGenerator, RepeatWrapping, RGBAFormat, type WebGLRenderer,
} from 'three'

export type LightingPreset = 'night' | 'dusk' | 'day'
export type WeatherKind = 'clear' | 'rain' | 'fog'

export const atmospheres = {
  night: {
    background: 0x344d6b, ground: 0x60646b, fogDensity: 0.00485,
    sky: 0x9ebbea, bounce: 0x50627b, skyIntensity: 0.88,
    sun: 0xb3d3ff, sunIntensity: 1.37, sunPosition: [42, 55, -55],
    exposure: 1.065, environmentIntensity: 0.39, nightFactor: 1, bloomStrength: 0.30,
  },
  dusk: {
    background: 0xe5a288, ground: 0x767473, fogDensity: 0.00355,
    sky: 0xa6bde4, bounce: 0x937789, skyIntensity: 1.22,
    sun: 0xffb279, sunIntensity: 3.75, sunPosition: [-75, 24, -48],
    exposure: 1.02, environmentIntensity: 0.65, nightFactor: 0.52, bloomStrength: 0.31,
  },
  day: {
    background: 0xb0ccdf, ground: 0x989794, fogDensity: 0.0035,
    sky: 0xe2eeff, bounce: 0xb6afaa, skyIntensity: 1.23,
    sun: 0xffe5c3, sunIntensity: 3.55, sunPosition: [45, 75, -40],
    exposure: 0.96, environmentIntensity: 0.8, nightFactor: 0, bloomStrength: 0.10,
  },
} as const

// Weather tints follow the local light. Fog at night still has a dark horizon.
const cloud = {
  night: { rain: 0x28354b, fog: 0x5b687d },
  dusk: { rain: 0x736f81, fog: 0xbfb1b4 },
  day: { rain: 0x8593a1, fog: 0xc5cdd1 },
} as const

/** Compose from the original preset every time, including when clearing the weather. */
export function composeAtmosphere(preset: LightingPreset, weather: WeatherKind) {
  const base = atmospheres[preset]
  if (weather === 'clear') return base
  const fog = weather === 'fog'
  const muted = new Color(cloud[preset][weather])
  return {
    ...base,
    background: new Color(base.background).lerp(muted, fog ? .76 : .72).getHex(),
    sky: new Color(base.sky).lerp(muted, fog ? .36 : .28).getHex(),
    fogDensity: base.fogDensity * (fog ? 4.7 : 1.75),
    skyIntensity: base.skyIntensity * (fog ? .96 : .82),
    sunIntensity: base.sunIntensity * (fog ? .43 : .59),
    environmentIntensity: base.environmentIntensity * (fog ? .73 : .84),
  }
}

type RGB = readonly [number, number, number]
interface ReflectionProfile {
  zenith: RGB
  horizon: RGB
  ground: RGB
  // Spherical lobes in linear HDR. Azimuth follows the same X/Z axes as the lights.
  lights: ReadonlyArray<{ azimuth: number; elevation: number; width: number; height: number; color: RGB }>
}
const sunAzimuth = (preset: LightingPreset) => {
  const [x, , z] = atmospheres[preset].sunPosition
  return Math.atan2(z, x)
}

const reflectionProfiles: Record<LightingPreset, ReflectionProfile> = {
  night: {
    zenith: [.12, .22, .44], horizon: [.22, .32, .54], ground: [.024, .031, .049],
    lights: [
      { azimuth: -.55, elevation: .15, width: .56, height: .10, color: [1.1, 2.1, 3.8] },
      { azimuth: -2.74, elevation: .09, width: .46, height: .050, color: [4.8, 2.25, .83] },
      { azimuth: 1.67, elevation: .13, width: .30, height: .081, color: [1.05, 1.9, 3.2] },
    ],
  },
  dusk: {
    zenith: [.21, .33, .66], horizon: [1.16, .63, .48], ground: [.065, .055, .074],
    lights: [
      { azimuth: sunAzimuth('dusk'), elevation: .12, width: .65, height: .16, color: [3.6, 1.42, .48] },
      { azimuth: sunAzimuth('dusk'), elevation: .23, width: .08, height: .053, color: [7, 4.4, 1.9] },
      { azimuth: .50, elevation: .19, width: .92, height: .12, color: [.17, .30, .85] },
    ],
  },
  day: {
    zenith: [.48, .76, 1.20], horizon: [1.17, 1.32, 1.47], ground: [.17, .16, .15],
    lights: [
      { azimuth: sunAzimuth('day'), elevation: .45, width: .77, height: .28, color: [.72, .61, .47] },
      { azimuth: sunAzimuth('day'), elevation: .90, width: .065, height: .059, color: [8.5, 7.7, 6.2] },
    ],
  },
}

/** Equirectangular linear radiance, with a smooth azimuth wrap and a dark lower
 * hemisphere to hold a readable horizon on shiny horizontal surfaces. */
export function makeReflectionSky(preset: LightingPreset) {
  const width = 256, height = 128
  const profile = reflectionProfiles[preset]
  const pixels = new Uint16Array(width * height * 4)
  const lights = profile.lights.map(light => ({
    ...light,
    azimuthWeights: Float32Array.from({ length: width }, (_, x) => {
      const azimuth = ((x + .5) / width - .5) * 2 * Math.PI
      return Math.exp((Math.cos(azimuth - light.azimuth) - 1) / light.width ** 2)
    }),
  }))
  for (let y = 0; y < height; y++) {
    const elevation = ((y + .5) / height - .5) * Math.PI
    const upper = elevation >= 0
    const pole = upper ? profile.zenith : profile.ground
    const blend = Math.abs(Math.sin(elevation)) ** (upper ? .62 : .36)
    const base = profile.horizon.map((c, channel) => c + (pole[channel] - c) * blend)
    const vertical = lights.map(light => Math.exp(-.5 * ((elevation - light.elevation) / light.height) ** 2))
    for (let x = 0; x < width; x++) {
      let r = base[0], g = base[1], b = base[2]
      for (let j = 0; j < lights.length; j++) {
        const light = lights[j], weight = vertical[j] * light.azimuthWeights[x]
        r += weight * light.color[0]
        g += weight * light.color[1]
        b += weight * light.color[2]
      }
      const i = (y * width + x) * 4
      pixels[i] = DataUtils.toHalfFloat(r)
      pixels[i + 1] = DataUtils.toHalfFloat(g)
      pixels[i + 2] = DataUtils.toHalfFloat(b)
      pixels[i + 3] = 0x3c00
    }
  }
  const sky = new DataTexture(pixels, width, height, RGBAFormat, HalfFloatType)
  sky.mapping = EquirectangularReflectionMapping
  sky.colorSpace = LinearSRGBColorSpace
  sky.wrapS = RepeatWrapping
  sky.needsUpdate = true
  return sky
}

export function makeReflectionMap(renderer: WebGLRenderer, preset: LightingPreset) {
  const sky = makeReflectionSky(preset)
  const filter = new PMREMGenerator(renderer)
  try {
    const target = filter.fromEquirectangular(sky)
    target.texture.name = `City reflections · ${preset}`
    return target
  } finally {
    sky.dispose()
    filter.dispose()
  }
}
