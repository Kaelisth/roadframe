import { MAX_MERCATOR_LAT, SPAWN } from './geo'

/** The sign of the lateral offset from a road's direction of travel. */
export type DriveSide = 1 | -1

export interface Destination {
  readonly id: string
  readonly city: string
  readonly district: string
  readonly country: string
  readonly countryCode: string
  readonly lat: number
  readonly lon: number
  readonly driveSide: DriveSide
}

export const DESTINATIONS: readonly Destination[] = [
  { id: 'tokyo', city: 'Tokyo', district: 'Shibuya', country: 'Japan', countryCode: 'JP',
    ...SPAWN, driveSide: 1 },
  { id: 'san-francisco', city: 'San Francisco', district: 'Financial District', country: 'United States', countryCode: 'US',
    lat: 37.7913, lon: -122.4014, driveSide: -1 },
  { id: 'new-york', city: 'New York', district: 'Manhattan', country: 'United States', countryCode: 'US',
    lat: 40.7580, lon: -73.9855, driveSide: -1 },
  { id: 'paris', city: 'Paris', district: 'Arc de Triomphe', country: 'France', countryCode: 'FR',
    lat: 48.8738, lon: 2.2950, driveSide: -1 },
]

export function customDestination(lat: number, lon: number, driveSide: DriveSide = -1): Destination | null {
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return null
  // Polar latitudes project to the northernmost/southernmost Mercator tile.
  return { id: 'custom', city: 'Coordinates', district: 'Custom location', country: '', countryCode: '',
    lat: Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat)), lon, driveSide }
}
