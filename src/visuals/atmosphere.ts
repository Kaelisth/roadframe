import {
  DataTexture, DataUtils, EquirectangularReflectionMapping, HalfFloatType, LinearSRGBColorSpace,
  PMREMGenerator, RGBAFormat, type WebGLRenderer,
} from 'three'

export type LightingPreset = 'night' | 'dusk' | 'day'

export const atmospheres = {
  night: {
    background: 0x293951, ground: 0x425675, fogDensity: 0.0041,
    sky: 0x9ab8e9, bounce: 0x635d83, skyIntensity: 0.92,
    sun: 0xb3d3ff, sunIntensity: 1.22, sunPosition: [42, 55, -55],
    exposure: 1.04, environmentIntensity: 0.48, nightFactor: 1, bloomStrength: 0.33,
  },
  dusk: {
    background: 0xa88e95, ground: 0x807979, fogDensity: 0.00355,
    sky: 0xa6bde4, bounce: 0x937789, skyIntensity: 1.22,
    sun: 0xffb279, sunIntensity: 2.65, sunPosition: [-75, 24, -48],
    exposure: 1.02, environmentIntensity: 0.65, nightFactor: 0.52, bloomStrength: 0.31,
  },
  day: {
    background: 0xb4cad9, ground: 0xa2a8ab, fogDensity: 0.0035,
    sky: 0xe2eeff, bounce: 0xb6afaa, skyIntensity: 1.45,
    sun: 0xffe5c3, sunIntensity: 2.35, sunPosition: [45, 75, -40],
    exposure: 0.96, environmentIntensity: 0.8, nightFactor: 0, bloomStrength: 0.10,
  },
} as const

/** Broad sky and narrow horizon highlights for the car paint, glass and wet
 * asphalt. Pre-filter once; changing time of day only changes light intensity. */
export function makeReflectionMap(renderer: WebGLRenderer) {
  const width = 256, height = 128
  const pixels = new Uint16Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    const elevation = ((y + 0.5) / height - 0.5) * Math.PI
    const sky = Math.max(0, Math.sin(elevation))
    const horizon = Math.exp(-((elevation - 0.10) ** 2) * 30)
    for (let x = 0; x < width; x++) {
      const azimuth = (x + 0.5) / width * Math.PI * 2
      const cool = horizon * Math.max(0, Math.cos(azimuth - 0.6)) ** 16
      const warm = horizon * Math.max(0, Math.cos(azimuth + 1.35)) ** 32
      const i = (y * width + x) * 4
      pixels[i] = DataUtils.toHalfFloat(0.035 + 0.40 * sky + 1.25 * cool + 2.5 * warm)
      pixels[i + 1] = DataUtils.toHalfFloat(0.044 + 0.50 * sky + 1.7 * cool + 1.3 * warm)
      pixels[i + 2] = DataUtils.toHalfFloat(0.066 + 0.73 * sky + 2.3 * cool + 0.65 * warm)
      pixels[i + 3] = 0x3c00 // IEEE 754 half-float 1.0
    }
  }
  const sky = new DataTexture(pixels, width, height, RGBAFormat, HalfFloatType)
  sky.mapping = EquirectangularReflectionMapping
  sky.colorSpace = LinearSRGBColorSpace
  sky.needsUpdate = true
  const filter = new PMREMGenerator(renderer)
  try {
    return filter.fromEquirectangular(sky)
  } finally {
    sky.dispose()
    filter.dispose()
  }
}
