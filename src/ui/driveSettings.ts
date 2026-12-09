import { customDestination, DESTINATIONS, type Destination } from '../core/cities'
import type { CameraMode } from '../core/scene'
import type { WeatherKind } from '../visuals/atmosphere'
import type { RadioState } from '../audio/localRadio'
import type { Google3dState } from '../map/google3dTiles'
import type { Quality } from '../visuals/quality'
import { icon } from './icons'

export interface DriveSettingsState {
  cameraMode: CameraMode
  weather: WeatherKind
  weatherSync: 'manual' | 'syncing' | 'live'
  muted: boolean
  radio: RadioState
  city: Destination
  cinematic: boolean
  quality: Quality
  google: Google3dState
}

export interface DriveSettingsActions {
  onCamera(mode: CameraMode): void
  onWeather(weather: WeatherKind): void
  onLiveWeather(): void
  onToggleMute(): void
  onToggleRadio(): void
  onNextStation(): void
  onTeleport(destination: Destination): void
  onCinematic(enabled: boolean): void
  onGoogleApply(key: string): void
  onGoogleDisable(): void
}

const cameraModes = ['chase', 'cockpit', 'tiltshift'] as const
const cameraLabels: Record<CameraMode, string> = { chase: 'Chase', cockpit: 'Cockpit', tiltshift: 'Tilt-shift' }
const weatherKinds = ['clear', 'rain', 'fog'] as const
const weatherLabels: Record<WeatherKind, string> = { clear: 'Clear', rain: 'Rain', fog: 'Fog' }

export function driveSettingsMarkup() {
  return `<section id="rf-settings" class="rf-settings-panel" aria-labelledby="rf-settings-name" hidden>
    <header class="rf-panel-title"><span>${icon('settings', 18)}</span><h2 id="rf-settings-name">Drive settings</h2>
      <button type="button" data-action="settings-close" class="rf-iconbutton" aria-label="Close drive settings">${icon('close',16)}</button>
    </header>
    <form class="rf-destination" data-location-form>
      <label for="rf-destination">Destination</label>
      <div class="rf-destination-controls"><select name="destination" id="rf-destination">
        ${DESTINATIONS.map(city => `<option value="${city.id}">${city.city} · ${city.district}</option>`).join('')}
        <option value="custom">Custom coordinates</option>
      </select><button type="submit" class="rf-go" data-action="teleport" aria-label="Go to destination">Go ${icon('forward',14)}</button></div>
      <fieldset class="rf-custom" disabled hidden>
        <legend>Custom coordinates</legend>
        <label>Latitude<input type="number" step="any" name="latitude" min="-90" max="90" required></label>
        <label>Longitude<input type="number" step="any" name="longitude" min="-180" max="180" required></label>
        <label class="rf-traffic-side">Drive on<select name="driveSide"><option value="-1">Right side</option><option value="1">Left side</option></select></label>
      </fieldset>
    </form>
    <div class="rf-panel-section"><div class="rf-panel-heading"><h3 id="rf-camera-heading">Camera</h3><kbd>C</kbd></div>
      <div class="rf-options" role="group" aria-labelledby="rf-camera-heading">
        ${cameraModes.map(mode => `<button type="button" data-camera="${mode}" aria-pressed="${mode === 'chase'}">${cameraLabels[mode]}</button>`).join('')}
      </div>
    </div>
    <div class="rf-panel-section"><div class="rf-panel-heading"><h3 id="rf-weather-heading">Weather</h3>
      <button type="button" class="rf-live" data-action="weather-sync" title="Sync current weather at your location">${icon('sync',13)}<span data-field="weatherSync">Live weather</span></button></div>
      <div class="rf-options" role="group" aria-labelledby="rf-weather-heading">
        ${weatherKinds.map(kind => `<button type="button" data-weather="${kind}" aria-pressed="${kind === 'clear'}">${icon(kind === 'clear' ? 'day' : kind,14)}${weatherLabels[kind]}</button>`).join('')}
      </div>
    </div>
    <div class="rf-panel-section rf-audio-controls">
      <div class="rf-panel-heading"><h3>Master sound</h3><button type="button" class="rf-audio-button" data-action="mute" aria-keyshortcuts="M" aria-label="Unmute sound" aria-pressed="false"><span data-mute-icon>${icon('mute',14)}</span><span data-mute-text>Muted</span><kbd>M</kbd></button></div>
      <div class="rf-radio-row"><div class="rf-station"><h3>Local FM</h3><span data-field="radioStatus" role="status">Off air</span></div>
        <div class="rf-radio-buttons"><button type="button" data-action="radio" aria-label="Turn on Local FM" aria-pressed="false">${icon('radio',16)}</button>
        <button type="button" data-action="station-next" title="Next station" aria-label="Next station" disabled>${icon('next',12)}</button></div>
      </div>
    </div>
    <section class="rf-panel-section rf-visuals" aria-labelledby="rf-visuals-heading">
      <div class="rf-panel-heading"><h3 id="rf-visuals-heading">Visuals &amp; 3D Tiles</h3></div>
      <div class="rf-setting-row"><span id="rf-cinematic-label">Cinematic Post</span><button type="button" data-action="cinematic" aria-labelledby="rf-cinematic-label" aria-pressed="true" class="rf-setting-switch">On</button></div>
      <div class="rf-setting-row"><span id="rf-real-label">Real 3D Buildings</span><button type="button" data-action="real-buildings" aria-labelledby="rf-real-label" aria-controls="rf-3d-key" aria-expanded="false" aria-pressed="false" class="rf-setting-switch">Off</button></div>
      <form id="rf-3d-key" class="rf-custom rf-google-key" autocomplete="off" hidden>
        <label for="rf-google-key">Google Maps API key</label>
        <div class="rf-key-controls"><input id="rf-google-key" name="googleKey" type="password" autocomplete="off" autocapitalize="none" spellcheck="false">
          <button type="submit" class="rf-go" data-action="google-apply">Apply</button>
          <button type="button" class="rf-live" data-action="google-clear">Clear</button></div>
        <span data-field="googleStatus" data-state="off" role="status">Uses your Google Maps quota. Key stays in this tab.</span>
      </form>
    </section>
    <footer class="rf-settings-credits" aria-label="Data providers"><a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather by Open-Meteo</a><span>·</span><a href="https://www.radio-browser.info/" target="_blank" rel="noopener noreferrer">Radio Browser</a></footer>
  </section>`
}

export function bindDriveSettings(root: HTMLElement, actions: DriveSettingsActions, signal: AbortSignal) {
  const panel = root.querySelector<HTMLElement>('#rf-settings')!
  const toggle = root.querySelector<HTMLButtonElement>('[data-action="settings"]')!
  const button = (name: string) => panel.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!
  const cameras = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-camera]'))
  const weather = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-weather]'))
  const destination = panel.querySelector<HTMLSelectElement>('[name="destination"]')!
  const form = panel.querySelector('form')!
  const custom = form.querySelector('fieldset')!
  const lat = form.querySelector<HTMLInputElement>('[name="latitude"]')!
  const lon = form.querySelector<HTMLInputElement>('[name="longitude"]')!
  const side = form.querySelector<HTMLSelectElement>('[name="driveSide"]')!
  const radio = button('radio'), nextStation = button('station-next'), sound = button('mute'), sync = button('weather-sync')
  const cinematic = button('cinematic'), realBuildings = button('real-buildings')
  const keyForm = panel.querySelector<HTMLFormElement>('#rf-3d-key')!
  const keyInput = keyForm.querySelector<HTMLInputElement>('input')!
  const googleStatus = keyForm.querySelector<HTMLElement>('[data-field=googleStatus]')!
  const syncText = sync.querySelector('span')!
  const station = panel.querySelector<HTMLElement>('[data-field="radioStatus"]')!
  const muteIcon = sound.querySelector<HTMLElement>('[data-mute-icon]')!
  const muteText = sound.querySelector<HTMLElement>('[data-mute-text]')!
  let city: Destination | undefined
  let camera: CameraMode = 'chase'

  function close(restoreFocus = false) {
    if (panel.hidden) return
    panel.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    if (restoreFocus) toggle.focus({ preventScroll: true })
  }
  function showCustom() {
    custom.hidden = custom.disabled = destination.value !== 'custom'
  }
  toggle.addEventListener('click', () => {
    if (!panel.hidden) { close(true); return }
    panel.hidden = false
    toggle.setAttribute('aria-expanded', 'true')
    // Stop Tab after the settings trigger from stepping through the other toolbar controls.
    button('settings-close').focus({ preventScroll: true })
  }, { signal })
  button('settings-close').addEventListener('click', () => close(true), { signal })
  document.addEventListener('pointerdown', event => {
    if (event.target instanceof Node && !panel.contains(event.target) && !toggle.contains(event.target)) close()
  }, { signal })
  document.addEventListener('focusin', event => {
    if (event.target instanceof Node && !panel.contains(event.target) && event.target !== toggle) close()
  }, { signal })
  document.addEventListener('keydown', event => {
    if (event.code !== 'Escape' || panel.hidden) return
    event.preventDefault()
    close(true)
  }, { signal })

  destination.addEventListener('change', showCustom, { signal })
  form.addEventListener('submit', event => {
    event.preventDefault()
    const place = destination.value === 'custom'
      ? customDestination(lat.valueAsNumber, lon.valueAsNumber, side.value === '1' ? 1 : -1)
      : DESTINATIONS.find(place => place.id === destination.value)
    if (!place) { form.reportValidity(); return }
    actions.onTeleport(place)
    close(true)
  }, { signal })
  cameras.forEach(el => el.addEventListener('click', () => {
    actions.onCamera(el.dataset.camera as CameraMode)
    close(true)
  }, { signal }))
  weather.forEach(el => el.addEventListener('click', () => actions.onWeather(el.dataset.weather as WeatherKind), { signal }))
  sync.addEventListener('click', actions.onLiveWeather, { signal })
  sound.addEventListener('click', actions.onToggleMute, { signal })
  radio.addEventListener('click', actions.onToggleRadio, { signal })
  nextStation.addEventListener('click', actions.onNextStation, { signal })

  cinematic.addEventListener('click', () => actions.onCinematic(cinematic.getAttribute('aria-pressed') !== 'true'), { signal })
  function setKeyEditor(open: boolean) {
    keyForm.hidden = !open
    realBuildings.setAttribute('aria-expanded', String(open))
    if (!open) {
      keyInput.value = ''
      actions.onGoogleDisable()
    } else {
      keyInput.focus({ preventScroll: true })
    }
  }
  realBuildings.addEventListener('click', () => setKeyEditor(keyForm.hidden), { signal })
  button('google-clear').addEventListener('click', () => {
    setKeyEditor(false)
    realBuildings.focus({ preventScroll: true })
  }, { signal })
  keyForm.addEventListener('submit', event => {
    event.preventDefault()
    const key = keyInput.value.trim()
    keyInput.value = ''
    actions.onGoogleApply(key)
  }, { signal })

  return {
    close,
    cycleCamera() {
      actions.onCamera(cameraModes[(cameraModes.indexOf(camera) + 1) % cameraModes.length])
      if (!panel.hidden) close(true)
    },
    update(state: DriveSettingsState) {
      if (city !== state.city) {
        city = state.city
        destination.value = city.id
        lat.value = String(city.lat)
        lon.value = String(city.lon)
        side.value = String(city.id === 'custom' ? city.driveSide : -1)
        showCustom()
      }
      cinematic.disabled = state.quality === 'fast'
      cinematic.setAttribute('aria-pressed', String(state.cinematic && !cinematic.disabled))
      const filmLabel = cinematic.disabled ? 'High only' : state.cinematic ? 'On' : 'Off'
      if (cinematic.textContent !== filmLabel) cinematic.textContent = filmLabel
      const tileStatus = state.google.status
      const enabled = tileStatus === 'loading' || tileStatus === 'ready'
      realBuildings.setAttribute('aria-pressed', String(enabled))
      const tilesLabel = tileStatus === 'loading' ? 'Loading' : tileStatus === 'ready' ? 'On' : 'Off'
      if (realBuildings.textContent !== tilesLabel) realBuildings.textContent = tilesLabel
      if (googleStatus.dataset.state !== tileStatus) {
        googleStatus.dataset.state = tileStatus
        googleStatus.textContent = ({
          off: 'Uses your Google Maps quota. Key stays in this tab.',
          loading: 'Loading local 3D imagery…',
          ready: 'Google imagery active · OSM roads',
          unavailable: '3D Tiles unavailable — using procedural city',
        })[tileStatus]
      }
      camera = state.cameraMode
      cameras.forEach(el => el.setAttribute('aria-pressed', String(el.dataset.camera === camera)))
      weather.forEach(el => el.setAttribute('aria-pressed', String(el.dataset.weather === state.weather)))
      sync.disabled = state.weatherSync === 'syncing'
      sync.dataset.state = state.weatherSync
      const syncStatus = state.weatherSync === 'manual' ? 'Live weather' : state.weatherSync === 'live' ? 'Synced' : 'Syncing…'
      if (syncText.textContent !== syncStatus) syncText.textContent = syncStatus
      if (sound.getAttribute('aria-pressed') !== String(!state.muted)) {
        sound.setAttribute('aria-pressed', String(!state.muted))
        sound.setAttribute('aria-label', state.muted ? 'Unmute sound' : 'Mute sound')
        muteIcon.innerHTML = icon(state.muted ? 'mute' : 'speaker',14)
        muteText.textContent = state.muted ? 'Muted' : 'Sound on'
      }
      const { status } = state.radio
      const onAir = status === 'playing' || status === 'loading'
      const stationLabel = status === 'playing' ? state.radio.station : status === 'loading' ? 'Tuning…' : status === 'unavailable' ? 'Radio unavailable' : 'Off air'
      if (station.textContent !== stationLabel) station.textContent = station.title = stationLabel
      radio.dataset.status = status
      radio.setAttribute('aria-pressed', String(onAir))
      radio.setAttribute('aria-label', onAir ? 'Turn off Local FM' : 'Turn on Local FM')
      radio.title = radio.getAttribute('aria-label')!
      nextStation.disabled = status !== 'playing'
    },
  }
}
