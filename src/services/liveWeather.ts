import type { WeatherKind } from '../visuals/atmosphere'

/** Snow, showers, drizzle and thunderstorms share the precipitation effect. */
export function mapWeatherCode(code: unknown): WeatherKind | null {
  if (typeof code !== 'number' || !Number.isInteger(code)) return null
  if (code >= 0 && code <= 3) return 'clear'
  if (code === 45 || code === 48) return 'fog'
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 71, 73, 75, 77, 80, 81, 82, 85, 86, 95, 96, 99].includes(code)) return 'rain'
  return null
}

/** Returning null keeps the user's current setting on service failures or superseded requests. */
export class LiveWeather {
  private active?: AbortController
  constructor(private readonly request: typeof fetch = fetch, private readonly timeoutMs = 5500) {}

  cancel() {
    this.active?.abort()
    this.active = undefined
  }

  async sync(lat: number, lon: number): Promise<WeatherKind | null> {
    this.cancel()
    if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) return null
    const params = new URLSearchParams({ latitude: String(lat), longitude: String(lon), current: 'weather_code' })
    const controller = new AbortController()
    this.active = controller
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    try {
      // A native Window.fetch rejects a LiveWeather instance as its receiver.
      const request = this.request
      const response = await request(`https://api.open-meteo.com/v1/forecast?${params}`, {
        signal: controller.signal, credentials: 'omit',
      })
      if (!response.ok) return null
      const body = await response.json()
      if (controller.signal.aborted || this.active !== controller) return null
      return mapWeatherCode(body?.current?.weather_code)
    } catch {
      return null
    } finally {
      clearTimeout(timer)
      if (this.active === controller) this.active = undefined
    }
  }
}
