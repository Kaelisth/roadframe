import type { RoadClass } from './types'

export const roadRank: Record<RoadClass, number> = {
  service: 0, minor: 1, tertiary: 2, secondary: 3, primary: 4, trunk: 5, motorway: 6,
}

/** Shared deck height in metres. Layer offsets resolve drawing order at crossings. */
export function roadSurfaceY(roadClass: RoadClass, layer: number): number {
  return 0.34 + Math.max(-5, Math.min(5, layer)) * 0.05 + roadRank[roadClass] * 0.005
}
