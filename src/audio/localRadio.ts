export interface RadioState {
  status: 'off' | 'loading' | 'playing' | 'unavailable'
  station: string
}

interface RadioLocation { lat: number; lon: number; countryCode?: string }
interface Station { name: string; url: string; distance: number }

const mirrors = ['https://de1.api.radio-browser.info', 'https://de2.api.radio-browser.info']
const stationCodecs: Record<string, string> = {
  MP3: 'audio/mpeg', AAC: 'audio/mp4', 'AAC+': 'audio/mp4', OGG: 'audio/ogg',
  VORBIS: 'audio/ogg; codecs=vorbis', OPUS: 'audio/ogg; codecs=opus', FLAC: 'audio/flac',
}
const radians = Math.PI / 180

function distanceKm(here: RadioLocation, lat: unknown, lon: unknown) {
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat + lon) ||
      Math.abs(lat) > 90 || Math.abs(lon) > 180) return Infinity
  const a = Math.sin((lat - here.lat) * radians / 2) ** 2 +
    Math.cos(lat * radians) * Math.cos(here.lat * radians) * Math.sin((lon - here.lon) * radians / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))))
}

function streamUrl(raw: unknown) {
  if (typeof raw !== 'string' || !raw) return
  try {
    const u = new URL(raw)
    if (u.username || u.password) return
    if (u.protocol === 'https:' || (location.protocol === 'http:' && u.protocol === 'http:')) return u.href
  } catch { /* An individual directory row can have a malformed stream URL. */ }
}

function stationsFrom(rows: unknown, here: RadioLocation, media: HTMLAudioElement): Station[] {
  if (!Array.isArray(rows)) return []
  const seen = new Set<string>(), stations: Station[] = []
  for (const row of rows) {
    if (!row || typeof row.name !== 'string' || !row.name.trim() || Number(row.lastcheckok) === 0) continue
    if (here.countryCode && typeof row.countrycode === 'string' && row.countrycode.toUpperCase() !== here.countryCode) continue
    const url = streamUrl(row.url_resolved) ?? streamUrl(row.url)
    if (!url || seen.has(url)) continue
    const mime = Number(row.hls) === 1 || /\.m3u8(?:[?#]|$)/i.test(url)
      ? 'application/vnd.apple.mpegurl' : stationCodecs[String(row.codec).toUpperCase()]
    if (mime && !media.canPlayType(mime)) continue
    const distance = distanceKm(here, row.geo_lat, row.geo_long)
    // For custom coordinates, avoid calling a station on a different continent "local".
    if (!here.countryCode && distance > 350) continue
    seen.add(url)
    stations.push({ name: row.name.trim().slice(0, 96), url, distance })
  }
  // The API returns popular stations first, retained among stations without a geotag.
  return stations.sort((a, b) => a.distance - b.distance)
}

async function directory(here: RadioLocation, signal: AbortSignal, media: HTMLAudioElement) {
  const query = new URLSearchParams({ hidebroken: 'true', order: 'clickcount', reverse: 'true', limit: '150' })
  if (here.countryCode) query.set('countrycode', here.countryCode)
  else { query.set('has_geo_info', 'true'); query.set('limit', '500') }
  for (const mirror of mirrors) {
    if (signal.aborted) break
    const request = new AbortController()
    const abort = () => request.abort()
    signal.addEventListener('abort', abort, { once: true })
    const timeout = setTimeout(abort, 3500)
    try {
      const response = await fetch(mirror + '/json/stations/search?' + query, {
        signal: request.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { Accept: 'application/json' },
      })
      if (response.ok) return stationsFrom(await response.json(), here, media)
    } catch { /* Try the other public directory mirror if this one is down. */ }
    finally {
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
    }
  }
  return []
}

// 20 ms of silent PCM unlocks this same media element during the FM click on
// browsers which otherwise reject play() after asynchronous station discovery.
const silentSample = 'data:audio/wav;base64,'
  + 'UklGRjgAAABXQVZFZm10IBAAAAABAAEA6AMAAOgDAAABAAgAZGF0YRQAAACA'
  + 'gICAgICAgICAgICAgICAgICAgA=='

export class LocalRadio {
  private place?: RadioLocation
  private stations: Station[] = []
  private index = -1
  private state: RadioState = { status: 'off', station: '' }
  private request?: AbortController
  private media?: HTMLAudioElement
  private timeout?: ReturnType<typeof setTimeout>
  private muted = false
  private disposed = false

  constructor(private readonly onChange: (state: RadioState) => void) {}

  setLocation(place: RadioLocation) {
    if (this.disposed) return
    const retune = this.state.status === 'playing' || this.state.status === 'loading'
    this.release()
    this.place = { ...place, countryCode: place.countryCode?.toUpperCase() }
    this.stations = []
    this.index = -1
    if (retune) void this.start(false)
    else this.publish('off')
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (this.media) this.media.muted = muted
  }

  toggle() {
    if (this.state.status === 'playing' || this.state.status === 'loading') this.stop()
    else void this.start(this.state.status === 'unavailable')
  }

  next() { void this.start(true) }

  private publish(status: RadioState['status'], station = '') {
    this.state = { status, station }
    if (!this.disposed) this.onChange(this.state)
  }

  private release() {
    clearTimeout(this.timeout)
    this.request?.abort()
    this.request = undefined
    if (!this.media) return
    const media = this.media
    this.media = undefined
    media.onerror = media.onended = media.onwaiting = media.onstalled = media.onplaying = null
    media.pause()
    media.removeAttribute('src')
    media.load() // Cancel the media request and release the network decoder.
  }

  private stop() {
    this.release()
    this.publish('off')
  }

  private async start(step: boolean) {
    if (this.disposed || !this.place) return
    this.release()
    this.publish('loading')
    const request = new AbortController()
    this.request = request
    let attempted: Station | undefined
    const fail = () => {
      if (this.request !== request) return
      if (attempted && this.stations[this.index] === attempted) {
        this.stations.splice(this.index, 1)
        this.index--
      }
      this.release()
      this.publish('unavailable')
    }

    try {
      const audio = new Audio()
      this.media = audio
      audio.preload = 'none'
      audio.volume = .29
      audio.muted = this.muted
      if (!this.stations.length) {
        audio.src = silentSample
        void audio.play().catch(() => {}) // The stream's own play() is checked below.
        const found = await directory(this.place, request.signal, audio)
        if (request.signal.aborted) return
        this.stations = found
      }
      if (!this.stations.length) { fail(); return }
      if (step || this.index < 0) this.index = (this.index + 1) % this.stations.length
      const station = this.stations[this.index]
      attempted = station
      const watchdog = () => {
        clearTimeout(this.timeout)
        this.timeout = setTimeout(fail, 8000)
      }
      audio.onerror = audio.onended = fail
      audio.onplaying = () => { clearTimeout(this.timeout) }
      audio.onstalled = audio.onwaiting = watchdog
      audio.src = station.url
      this.publish('loading', station.name)
      watchdog()
      await audio.play()
      if (request.signal.aborted) return
      clearTimeout(this.timeout)
      this.publish('playing', station.name)
    } catch { fail() }
  }

  dispose() {
    this.disposed = true
    this.release()
    this.stations = []
    this.place = undefined
  }
}
