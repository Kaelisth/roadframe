import { ATLANTIC, customDestination, departureByName,STREET_STARTS, CIRCUITS, BAY_CIRCUITS, ROAD_TRIPS, EXCURSIONS, DESTINATIONS, type Destination } from '../core/cities'
import type { CameraMode } from '../core/scene'
import type { WeatherKind } from '../visuals/atmosphere'
import type { RadioState } from '../audio/localRadio'
import type { Google3dState } from '../map/google3dTiles'
import type { Quality } from '../visuals/quality'
import { garage, topSpeed, type VehicleModel } from '../vehicle/garage'
import { garageOptions } from './vehicles'
import { finishes, type Finish } from '../vehicle/coupe'
import { cobaltCost } from '../game/cup'
import { flareCost } from '../game/portfolio'
import { rewards, type Reward, type Passport } from '../game/passport'
import { icon } from './icons'

export interface DriveSettingsState {
  cameraMode: CameraMode
  weather: WeatherKind
  weatherSync: 'manual' | 'syncing' | 'live'
  muted: boolean
  radio: RadioState
  city: Destination
  finish: Finish
  manual:boolean
  model: VehicleModel
  cinematic: boolean
  quality: Quality
  google: Google3dState
}

export interface DriveSettingsActions {
  passport:Passport
  onTransmission():boolean
  onShift(direction:1|-1):import('../vehicle/gearbox').ShiftStatus
  onModel(model:VehicleModel):void
  onFinish(finish: Finish): void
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
      <button type="button" data-action="language" class="rf-language" lang="zh-CN">中文</button>
      <button type="button" data-action="settings-close" class="rf-iconbutton" aria-label="Close drive settings">${icon('close',16)}</button>
    </header>
    <div class="rf-sections">
    <form class="rf-destination rf-panel-section" data-location-form>
      <div class="rf-panel-heading"><label for="rf-destination">Destination</label>
        <button type="button" class="rf-live" data-action="journal" aria-haspopup="dialog" aria-keyshortcuts="L" title="Travel book (L)">
          ${icon('book',17)}<span>Travel book</span><small data-stamp-total></small><kbd>L</kbd>
        </button>
      </div>
      <div class="rf-destination-controls"><select name="destination" id="rf-destination">
        ${DESTINATIONS.map(city => `<option value="${city.id}">${city.city} · ${city.district}</option>`).join('')}
        <optgroup label="Closed circuits">
          ${[...CIRCUITS,...BAY_CIRCUITS].map(city => `<option value="${city.stop??city.id}">${city.city} · ${city.district}</option>`).join('')}
        </optgroup>
        <optgroup label="Scenic drives">
          ${[...EXCURSIONS,...ROAD_TRIPS,ATLANTIC].map(city => `<option value="${city.id}">${city.city} · ${city.district}</option>`).join('')}
        </optgroup>
        <optgroup label="Street scenes">
          ${STREET_STARTS.filter(place=>!place.circuit).map(place => `<option value="${place.stop}">${place.city} · ${place.district}</option>`).join('')}
        </optgroup>
        <option value="custom">Custom coordinates</option>
      </select><button type="submit" class="rf-go" data-action="teleport" aria-label="Go to destination">Go ${icon('forward',14)}</button></div>
      <fieldset class="rf-custom" disabled hidden>
        <legend>Custom coordinates</legend>
        <label>Latitude<input type="number" step="any" name="latitude" min="-90" max="90" required></label>
        <label>Longitude<input type="number" step="any" name="longitude" min="-180" max="180" required></label>
        <label class="rf-traffic-side">Drive on<select name="driveSide"><option value="-1">Right side</option><option value="1">Left side</option></select></label>
      </fieldset>
    </form>
    ${garageOptions()}
    <section class="rf-panel-section rf-transmission">
      <div class="rf-panel-heading"><h3>Transmission</h3>
        <button type="button" class="rf-live" data-action="transmission" aria-pressed="false" aria-keyshortcuts="V">
          <span>Automatic</span><kbd>V</kbd>
        </button>
      </div>
      <small hidden>Shift with Q / E, LB / RB or the on-screen paddles.</small>
    </section>
    <section class="rf-panel-section rf-paint">
      <div class="rf-panel-heading"><h3>Paint finish</h3><span data-field="finish">Ember</span></div>
      <div class="rf-colours" role="group" aria-label="Paint finish">
        ${Object.entries(finishes).map(([name,color]) => `<button type="button" data-finish="${name}" title="${name[0].toUpperCase()+name.slice(1)}" aria-label="${name}" aria-pressed="${name === 'ember'}" style="--paint:${color}"><i></i>${name==='aurora'?'<small>3</small>':name==='cobalt'?`<small>${cobaltCost}</small>`:name==='flare'?`<small>${flareCost}★</small>`:Object.hasOwn(rewards,name)?`<small>${rewards[name as Reward]}</small>`:''}</button>`).join('')}
      </div>
    </section>
    <div class="rf-panel-section rf-camera-options"><div class="rf-panel-heading"><h3 id="rf-camera-heading">Camera</h3><button type="button" class="rf-live" data-action="shoot">${icon('aperture',15)}Photo mode <kbd>K</kbd></button></div>
      <div class="rf-options" role="group" aria-labelledby="rf-camera-heading">
        ${cameraModes.map(mode => `<button type="button" data-camera="${mode}" aria-pressed="${mode === 'chase'}">${cameraLabels[mode]}</button>`).join('')}
      </div>
    </div>
    <div id="rf-lighting-slot"></div>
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
      <div class="rf-setting-row"><span id="rf-quality-title">Quality</span>
        <div class="rf-options rf-quality" role="group" aria-labelledby="rf-quality-title">
          <button type="button" data-quality="high" aria-pressed="true">High</button>
          <button type="button" data-quality="fast" aria-pressed="false">Fast</button>
        </div>
      </div>
      <div class="rf-setting-row"><span id="rf-cinematic-label">Cinematic Post</span><button type="button" data-action="cinematic" aria-labelledby="rf-cinematic-label" aria-pressed="true" class="rf-setting-switch">On</button></div>
      <div class="rf-setting-row"><span id="rf-real-label">Real 3D Buildings</span><button type="button" data-action="real-buildings" aria-labelledby="rf-real-label" aria-controls="rf-3d-key" aria-expanded="false" aria-pressed="false" class="rf-setting-switch">Off</button></div>
      <form id="rf-3d-key" class="rf-custom rf-google-key" autocomplete="off" hidden>
        <label for="rf-google-key">Google Maps API key</label>
        <div class="rf-key-controls"><input id="rf-google-key" name="googleKey" type="password" autocomplete="off" autocapitalize="none" spellcheck="false">
          <button type="submit" class="rf-go" data-action="google-apply">Apply</button>
          <button type="button" class="rf-live" data-action="google-clear">Clear key</button></div>
        <span data-field="googleStatus" data-state="off" role="status">Uses your Google Maps quota. Key stays in this tab.</span>
      </form>
    </section>
    <div id="rf-utilities-slot"></div>
    <footer class="rf-settings-credits" aria-label="Data providers"><a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Weather by Open-Meteo</a><span>·</span><a href="https://www.radio-browser.info/" target="_blank" rel="noopener noreferrer">Radio Browser</a><span>·</span><a href="https://www.mlit.go.jp/plateau/open-data/" target="_blank" rel="noopener noreferrer">© MLIT PLATEAU</a><a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a><span>·</span><a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noopener noreferrer">Mapzen · USGS</a><a href="https://www.usgs.gov/the-national-map-data-delivery" target="_blank" rel="noopener noreferrer">3DEP · USDA NAIP</a><a href="https://www.swisstopo.admin.ch/" target="_blank" rel="noopener noreferrer">© swisstopo</a><a href="https://maps.gsi.go.jp/development/ichiran.html#dem5a" target="_blank" rel="noopener noreferrer">国土地理院 · 標高タイル加工</a><a href="https://maps.gsi.go.jp/development/ichiran.html#seamlessphoto" target="_blank" rel="noopener noreferrer">国土地理院 · 全国最新写真加工</a><a href="https://dataspace.copernicus.eu/" target="_blank" rel="noopener noreferrer">Contains modified Copernicus Sentinel data 2024, 2025</a><a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener noreferrer">OSM · ODbL</a><a href="https://opendata.paris.fr/" target="_blank" rel="noopener noreferrer">© Ville de Paris · ODbL</a><a href="https://data.cityofnewyork.us/d/tnru-abg2" target="_blank" rel="noopener noreferrer">NYC OTI · 3D</a><a href="https://data.cityofnewyork.us/d/5zhs-2jue" target="_blank" rel="noopener noreferrer">NYC Building Footprints</a><a href="https://data.cityofnewyork.us/d/hn5i-inap" target="_blank" rel="noopener noreferrer">NYC Parks · Forestry</a><a href="https://data.sfgov.org/d/tkzw-k3nq" target="_blank" rel="noopener noreferrer">SF Public Works · PDDL</a>
      <a href="https://www.kartverket.no/en/api-and-data/terms-of-use" target="_blank" rel="noopener noreferrer">© Kartverket · DTM, DOM · CC BY 4.0</a>
      <a href="https://data.norge.no/nlod/no/1.0" target="_blank" rel="noopener noreferrer">Statens vegvesen · NVDB · NLOD 1.0</a>
      <a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noopener noreferrer">Overture · © OSM contributors · Microsoft ML Buildings · ODbL</a>
    </footer>
    </div>
  </section>`
}

export function bindDriveSettings(root: HTMLElement, actions: DriveSettingsActions, signal: AbortSignal, t: (value: string) => string) {
  const panel = root.querySelector<HTMLElement>('#rf-settings')!
  const toggle = root.querySelector<HTMLButtonElement>('[data-action="settings"]')!
  const button = (name: string) => panel.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!
  const cameras = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-camera]'))
  const transmission=button('transmission')
  transmission.addEventListener('click',()=>actions.onTransmission(),{signal})
  const hint=panel.querySelector<HTMLElement>('.rf-transmission small')!
  const choices=Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-model]'))
  const modelName=panel.querySelector<HTMLElement>('[data-field=modelName]')!
  choices.forEach(el=>el.addEventListener('click',()=>actions.onModel(el.dataset.model as VehicleModel),{signal}))
  const paints = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-finish]'))
  const finish = panel.querySelector<HTMLElement>('[data-field=finish]')!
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
  const scroller = panel.querySelector<HTMLElement>('.rf-sections')!
  const location = root.querySelector<HTMLButtonElement>('[data-action=location]')!
  let keyboard = false
  document.addEventListener('pointerdown', () => { keyboard = false }, { signal })
  document.addEventListener('keydown', () => { keyboard = true }, { signal })
  let opener = toggle
  let city: Destination | undefined
  let camera: CameraMode = 'chase'

  function close(restoreFocus = false) {
    if (panel.hidden) return
    panel.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    location.setAttribute('aria-expanded', 'false')
    root.classList.remove('rf-configuring')
    if (restoreFocus && keyboard) opener.focus({ preventScroll: true })
  }
  function showCustom() {
    custom.hidden = custom.disabled = destination.value !== 'custom'
  }
  function show(buttonEl: HTMLButtonElement) {
    if (!panel.hidden) { close(true); return }
    opener = buttonEl
    root.classList.add('rf-configuring')
    panel.hidden = false
    scroller.scrollTop = 0
    toggle.setAttribute('aria-expanded', 'true')
    location.setAttribute('aria-expanded', String(buttonEl === location))
    // Stop Tab after the settings trigger from stepping through the other toolbar controls.
    const focus = opener === location ? destination : button('settings-close')
    if (keyboard) focus.focus({ preventScroll: true })
  }
  toggle.addEventListener('click', () => show(toggle), { signal })
  location.addEventListener('click', () => show(location), { signal })
  button('settings-close').addEventListener('click', () => close(true), { signal })
  document.addEventListener('pointerdown', event => {
    if (event.target instanceof Node && !panel.contains(event.target) && !toggle.contains(event.target) && !location.contains(event.target)) close()
  }, { signal })
  document.addEventListener('focusin', event => {
    if (event.target instanceof Node && !panel.contains(event.target) && event.target !== toggle && event.target !== location) close()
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
      : departureByName(destination.value)
    if (!place) { form.reportValidity(); return }
    actions.onTeleport(place)
    close(true)
  }, { signal })
  paints.forEach(el => el.addEventListener('click', () => actions.onFinish(el.dataset.finish as Finish), { signal }))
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
      keyForm.scrollIntoView({ block: 'nearest' })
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
    update(state: DriveSettingsState, translated = false) {
      if (city !== state.city) {
        city = state.city
        realBuildings.disabled=!!city.circuit||city.id==='atlantic'
        if(realBuildings.disabled){
          keyInput.value=''
          keyForm.hidden=true
          realBuildings.setAttribute('aria-expanded','false')
        }
        destination.value = city.stop??city.id
        lat.value = String(city.lat)
        lon.value = String(city.lon)
        side.value = String(city.id === 'custom' ? city.driveSide : -1)
        showCustom()
      }
      const gearing=garage[state.model].ratios.length
      if(translated||transmission.dataset.shift!==String(state.manual)||transmission.dataset.gears!==String(gearing)){
        transmission.setAttribute('aria-pressed',String(state.manual))
        transmission.dataset.shift=String(state.manual)
        transmission.dataset.gears=String(gearing)
        transmission.querySelector('span')!.textContent=t(state.manual?'Manual':'Automatic')+' · '+gearing+t('‑speed')
        hint.hidden=!state.manual
      }
      const title=t(garage[state.model].title)+' · '+topSpeed(state.model)+' km/h'
      if (modelName.textContent!==title) modelName.textContent=title
      for (const choice of choices) {
        const active=String(choice.dataset.model===state.model)
        if (choice.getAttribute('aria-pressed')!==active) choice.setAttribute('aria-pressed',active)
      }
      const progress=actions.passport.count+'/'+actions.passport.portfolio.stars+'/'+actions.passport.cup.total+'/'+actions.passport.coast.count
      if(translated || panel.dataset.stamps!==progress) {
        panel.dataset.stamps=progress
        for(const el of paints) {
          const name=el.dataset.finish!
          el.disabled=!actions.passport.canUse(name)
          const label=t(name[0].toUpperCase()+name.slice(1))+
            (el.disabled?name==='aurora'?' · '+t('Coast Watch')+' 3/3':name==='cobalt'?` · ${t('Road Cup')} ${cobaltCost} ${t('pts')}`:name==='flare'?` · ${t('Shot list')} ${flareCost}★`:` · ${rewards[name as Reward]} ${t('stamps')}`:'')
          el.title=label
          el.setAttribute('aria-label',label)
        }
      }
      if (finish.textContent !== t(state.finish)) {
        finish.textContent = t(state.finish)
        paints.forEach(el => el.setAttribute('aria-pressed', String(el.dataset.finish === state.finish)))
      }
      cinematic.disabled = state.quality === 'fast'
      cinematic.setAttribute('aria-pressed', String(state.cinematic && !cinematic.disabled))
      const filmLabel = t(cinematic.disabled ? 'High only' : state.cinematic ? 'On' : 'Off')
      if (cinematic.textContent !== filmLabel) cinematic.textContent = filmLabel
      const tileStatus = state.google.status
      const enabled = tileStatus === 'loading' || tileStatus === 'ready'
      realBuildings.setAttribute('aria-pressed', String(enabled))
      const tilesLabel = t(city?.id==='atlantic'?'Surveyed coast':city?.circuit?'Open streets only':tileStatus === 'loading' ? 'Loading' : tileStatus === 'ready' ? 'On' : 'Off')
      if (realBuildings.textContent !== tilesLabel) realBuildings.textContent = tilesLabel
      if (translated || googleStatus.dataset.state !== tileStatus) {
        googleStatus.dataset.state = tileStatus
        googleStatus.textContent = t(({
          off: 'Uses your Google Maps quota. Key stays in this tab.',
          loading: 'Loading local 3D imagery…',
          ready: 'Google imagery active · OSM roads',
          unavailable: '3D Tiles unavailable — using procedural city',
        })[tileStatus])
      }
      camera = state.cameraMode
      cameras.forEach(el => el.setAttribute('aria-pressed', String(el.dataset.camera === camera)))
      weather.forEach(el => el.setAttribute('aria-pressed', String(el.dataset.weather === state.weather)))
      sync.disabled = state.weatherSync === 'syncing'
      sync.dataset.state = state.weatherSync
      const syncStatus = t(state.weatherSync === 'manual' ? 'Live weather' : state.weatherSync === 'live' ? 'Synced' : 'Syncing…')
      if (syncText.textContent !== syncStatus) syncText.textContent = syncStatus
      const soundText = t(state.muted ? 'Muted' : 'Sound on')
      if (translated || muteText.textContent !== soundText || sound.getAttribute('aria-pressed') !== String(!state.muted)) {
        sound.setAttribute('aria-pressed', String(!state.muted))
        sound.setAttribute('aria-label', t(state.muted ? 'Unmute sound' : 'Mute sound'))
        muteIcon.innerHTML = icon(state.muted ? 'mute' : 'speaker',14)
        muteText.textContent = soundText
      }
      const { status } = state.radio
      const onAir = status === 'playing' || status === 'loading'
      const stationLabel = status === 'playing' ? state.radio.station : t(status === 'loading' ? 'Tuning…' : status === 'unavailable' ? 'Radio unavailable' : 'Off air')
      if (station.textContent !== stationLabel) station.textContent = station.title = stationLabel
      radio.dataset.status = status
      radio.setAttribute('aria-pressed', String(onAir))
      radio.setAttribute('aria-label', t(onAir ? 'Turn off Local FM' : 'Turn on Local FM'))
      radio.title = radio.getAttribute('aria-label')!
      nextStation.disabled = status !== 'playing'
    },
  }
}
