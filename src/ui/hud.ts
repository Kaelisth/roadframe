import type { RoadLine } from '../map/types'
import type { LightingPreset } from '../visuals/atmosphere'
import type { Quality } from '../visuals/quality'
import './hud.css'

export interface HudState {
  fps: number
  drawCalls: number
  triangles: number
  geometries: number
  loadedTiles: number
  tile: { z: number; x: number; y: number }
  latitude: number
  longitude: number
  speedKmh: number
  headingDeg: number
  source: 'OSM Live' | 'Mock Fallback'
  mode: 'auto' | 'mock'
  paused: boolean
  road: (Pick<RoadLine, 'roadClass' | 'layer' | 'brunnel' | 'oneWay'> & { againstTraffic: boolean }) | null
  sliding: boolean
  boundaries: boolean
  preset: LightingPreset
  quality: Quality
  wet: boolean
  /** Active tile slots in row-major order, starting in the northwest. */
  cells?: readonly boolean[]
}

interface HudActions {
  onLighting(preset: LightingPreset): void
  onQuality(quality: Quality): void
  onWetness(): void
  onSource(mode: HudState['mode']): void
  onPause(): void
  onReset(): void
  onRecenter(): void
  onToggleBoundaries(): void
  onDrive(code: string, pressed: boolean): void
}

const presets = ['night', 'dusk', 'day'] as const
const paths = {
  night: '<path d="M20.5 13.2a8.7 8.7 0 0 1-10-10 8.8 8.8 0 1 0 10 10Z"/>',
  dusk: '<path d="M2 16h20M5 20h14M6.3 16a5.7 5.7 0 0 1 11.4 0M12 3v4M3.5 7.8l2.6 2.3m14.4-2.3-2.6 2.3"/>',
  day: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.5 1.5m11.2 11.2 1.5 1.5M4.9 19.1l1.5-1.5M17.6 6.4l1.5-1.5"/>',
  wet: '<path d="M12 2.5s-6.5 7.4-6.5 11.9a6.5 6.5 0 0 0 13 0C18.5 9.9 12 2.5 12 2.5Z"/><path d="M9 14.4a3.1 3.1 0 0 0 3.1 3.1"/>',
  activity: '<path d="M2 13h4l3-8 5 15 3-10 2 3h3"/>',
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.8 8.2-2.6 5-5 2.6 2.6-5z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 0 1 5 .2c0 2.2-2.5 2.1-2.5 4.2"/><path d="M12 16.5h.01"/>',
  full: '<path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/>',
  exitFull: '<path d="M9 4v5H4m11-5v5h5m0 6h-5v5M9 20v-5H4"/>',
  pause: '<path d="M8.5 5v14m7-14v14" stroke-width="3.3"/>',
  play: '<path d="m8 5 11 7-11 7z" fill="currentColor" stroke="none"/>',
  minus: '<path d="M5 12h14"/>',
  plus: '<path d="M5 12h14m-7-7v14"/>',
  pin: '<path d="M19.5 10c0 5-7.5 11-7.5 11S4.5 15 4.5 10a7.5 7.5 0 0 1 15 0Z"/><circle cx="12" cy="10" r="2.4"/>',
  reset: '<path d="M4 10a8 8 0 1 1 1.5 7M4 4v6h6"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  up: '<path d="m5 14 7-7 7 7"/>',
  down: '<path d="m5 10 7 7 7-7"/>',
  left: '<path d="m14 5-7 7 7 7"/>',
  right: '<path d="m10 5 7 7-7 7"/>',
  brake: '<circle cx="12" cy="12" r="7"/><path d="M3.4 5.4a11 11 0 0 0 0 13.2m17.2-13.2a11 11 0 0 1 0 13.2M12 8v5m0 3h.01"/>',
  road: '<path d="m3 20 5-16m8 0 5 16M12 4v3m0 4v3m0 4v2"/>',
  boost: '<path d="m4 13 8-8 8 8m-16 6 8-8 8 8"/>',
  layers: '<path d="m3 8 9-5 9 5-9 5zM3 12l9 5 9-5m-18 4 9 5 9-5"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M6 10h.1m4.9 0h.1m5 0h.1M7 14h10"/>',
} as const

function icon(name: keyof typeof paths, size = 16) {
  return `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</svg>`
}

const metrics = [
  ['fps', 'FPS'],
  ['drawCalls', 'Draw calls'],
  ['triangles', 'Triangles'],
  ['geometries', 'Geometries'],
] as const

const directions = [
  ['KeyA', 'left', 'Steer left'],
  ['KeyW', 'up', 'Accelerate'],
  ['KeyS', 'down', 'Reverse'],
  ['KeyD', 'right', 'Steer right'],
  ['ShiftLeft', 'boost', 'High speed'],
  ['Space', 'brake', 'Handbrake'],
] as const

const makeFields = (root: HTMLElement) => Object.fromEntries(
  Array.from(root.querySelectorAll<HTMLElement>('[data-field]'), el => [el.dataset.field!, el]),
)

const number = new Intl.NumberFormat('en-US')
const compassPoints = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

export function createHud(root: HTMLElement, actions: HudActions) {
  const events = new AbortController()
  const signal = events.signal
  root.innerHTML = `
    <header class="rf-toolbar">
      <div class="rf-brand">
        <span class="rf-logo" aria-hidden="true"><svg viewBox="5 5 38 38" fill="none">
          <path d="m11 35 10-22h15M20 35l6-14h9M29 35l2-6h3" stroke="currentColor" stroke-width="4"/>
        </svg></span>
        <span class="rf-wordmark">ROADFRAME</span>
      </div>
      <span class="rf-product">Driving Simulator</span>
      <div class="rf-lighting" role="group" aria-label="Lighting preset" aria-keyshortcuts="T">
        ${presets.map(preset => `<button type="button" data-preset="${preset}" aria-label="${preset} lighting" title="${preset} lighting" aria-pressed="${preset === 'night'}">${icon(preset, 15)}<span>${preset}</span></button>`).join('')}
      </div>
      <button type="button" class="rf-wet" data-action="wet" aria-label="Wet road" title="Wet road" aria-pressed="true">${icon('wet', 15)}<span>Wet road</span><i aria-hidden="true"></i></button>
      <nav class="rf-tools" aria-label="Simulation controls">
        <button type="button" class="rf-pause" data-action="pause" aria-label="Pause simulation">
          <span data-field="pauseIcon">${icon('pause', 13)}</span><span data-field="pauseLabel">Pause</span>
        </button>
        <i class="rf-divider" aria-hidden="true"></i>
        <button type="button" class="rf-iconbutton" data-action="help" aria-label="Driving controls" title="Driving controls">${icon('help', 19)}</button>
        <button type="button" class="rf-iconbutton" data-action="fullscreen" aria-label="Enter fullscreen" title="Enter fullscreen">${icon('full', 18)}</button>
      </nav>
    </header>
    <div class="rf-shade" aria-hidden="true"></div>
    <aside class="rf-dock" aria-label="Telemetry">
      <div class="rf-dock-title">
        <span class="rf-activity">${icon('activity', 18)}</span>
        <h2>Telemetry</h2>
        <button type="button" class="rf-smallbutton" data-action="collapse" aria-expanded="true" aria-controls="rf-dock-body" aria-label="Collapse telemetry" title="Collapse telemetry">${icon('minus', 15)}</button>
      </div>
      <div id="rf-dock-body">
        <dl class="rf-metrics">${metrics.map(([key, label]) => `<div><dt>${label}</dt><dd data-field="${key}">—</dd></div>`).join('')}</dl>
        <section class="rf-quality">
          <h3 id="rf-quality-title">Quality</h3>
          <div class="rf-switch" role="group" aria-labelledby="rf-quality-title">
            <button type="button" data-quality="high" aria-pressed="true" title="Detailed asphalt, foliage and bloom">High</button>
            <button type="button" data-quality="fast" aria-pressed="false" title="Simplified materials and lower render resolution">Fast</button>
          </div>
        </section>
        <section class="rf-stream">
          <div class="rf-grid" aria-hidden="true">${Array.from({length: 9}, () => '<i></i>').join('')}</div>
          <div><h3>Tile stream</h3><span class="rf-tile" data-field="tile">— / — / —</span></div>
          <span class="rf-count" title="Loaded tiles / active window"><b data-field="loadedTiles">0</b><span> / 9</span></span>
        </section>
        <section class="rf-vehicle-data" aria-label="Vehicle position and speed">
          <div><h3>Vehicle</h3><span class="rf-vehicle-speed"><b data-field="compactSpeed">0</b> km/h</span></div>
          <span class="rf-vehicle-coords" data-field="compactCoords">35.65950° N · 139.70040° E</span>
        </section>
        <section class="rf-road" aria-label="Road constraint">
          <div class="rf-road-heading"><h3>Current road</h3><b data-field="roadClass">Searching</b></div>
          <dl class="rf-road-detail">
            <div><dt>Layer</dt><dd data-field="layer">—</dd></div>
            <div><dt>Structure</dt><dd data-field="brunnel">—</dd></div>
            <div><dt>Edge slide</dt><dd data-field="sliding">—</dd></div>
          </dl>
          <span class="rf-road-flow" data-field="flow" hidden></span>
          <div class="rf-road-controls">
            <button type="button" data-action="boundaries" aria-pressed="false" aria-keyshortcuts="B" title="Toggle centerlines and corridor limits (B)">${icon('road', 13)}<span>Road boundaries</span><kbd>B</kbd></button>
            <button type="button" data-action="recenter" aria-label="Recenter on road" aria-keyshortcuts="R" title="Recenter on road (R)">${icon('reset', 13)}</button>
          </div>
        </section>
        <section class="rf-source">
          <div class="rf-source-heading"><h3>Data source</h3><span class="rf-source-state" data-field="sourceState"><i></i><span data-field="source">Connecting</span></span></div>
          <div class="rf-switch" role="group" aria-label="Map source">
            <button type="button" data-mode="auto" aria-pressed="true" title="Try OpenFreeMap with automatic fallback">Auto</button>
            <button type="button" data-mode="mock" aria-pressed="false" title="Use deterministic offline tiles">Mock</button>
          </div>
        </section>
      </div>
    </aside>
    <section class="rf-compass" aria-label="Vehicle heading">
      <div class="rf-compass-face" aria-hidden="true"><span>N</span><svg viewBox="0 0 44 44" fill="none"><path d="M3 22h3m32 0h3M22 38v3" stroke="currentColor"/><g data-field="needle"><path d="m22 9 4.1 16-4.1-2.2-4.1 2.2z" fill="#e76b36"/><path d="m22 35-4.1-10 4.1-2.2 4.1 2.2z" fill="#828da5"/></g></svg></div>
      <span class="rf-heading"><b data-field="heading">000°</b> <span data-field="cardinal">N</span></span>
    </section>
    <div class="rf-vehicle-locator" aria-hidden="true" hidden><span><i></i>Your coupe</span></div>
    <div class="rf-baseline">
      <section class="rf-location" aria-label="Current location">
        <div class="rf-cityline"><i></i>Tokyo, Japan</div>
        <h1>Shibuya<span lang="ja">渋谷</span></h1>
        <div class="rf-coordinates">${icon('pin', 13)}<span data-field="coords">35.65950° N &nbsp; 139.70040° E</span></div>
      </section>
      <div class="rf-shortcuts" aria-label="Keyboard controls">
        <span class="rf-key-group"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></span><span>Drive</span>
        <i aria-hidden="true"></i><kbd class="rf-shiftkey">Shift</kbd><span>Boost</span>
      </div>
      <div class="rf-touch" aria-label="Touch driving controls">${directions.map(([code, name, label]) => `<button type="button" data-drive="${code}" aria-label="${label}">${icon(name, 20)}</button>`).join('')}</div>
      <section class="rf-speed" aria-label="Vehicle speed">
        <div class="rf-speed-figure"><b data-field="speed">0</b><span>km/h</span></div>
        <div class="rf-speed-ticks" aria-hidden="true">${Array.from({length: 24}, () => '<i></i>').join('')}</div>
        <div class="rf-speed-range"><span>0</span><span>120</span></div>
      </section>
    </div>
    <div class="rf-credits"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a><span>·</span><a href="https://openmaptiles.org/" target="_blank" rel="noopener noreferrer">© OpenMapTiles</a><span>·</span><a href="https://openfreemap.org/" target="_blank" rel="noopener noreferrer">OpenFreeMap</a></div>
    <div class="rf-toast" role="status" hidden></div>
    <dialog class="rf-dialog" aria-labelledby="rf-help-title">
      <div class="rf-dialog-header"><span class="rf-activity">${icon('keyboard', 19)}</span><h2 id="rf-help-title">Driving controls</h2>
      <button type="button" class="rf-iconbutton" data-action="close" autofocus aria-label="Close controls">${icon('close', 18)}</button></div>
      <dl class="rf-help-keys"><div><dt>Accelerate / reverse</dt><dd><kbd>W</kbd><kbd>S</kbd><span>or</span><kbd>↑</kbd><kbd>↓</kbd></dd></div>
        <div><dt>Steer left / right</dt><dd><kbd>A</kbd><kbd>D</kbd><span>or</span><kbd>←</kbd><kbd>→</kbd></dd></div>
        <div><dt>Handbrake / drift</dt><dd><kbd>Space</kbd></dd></div>
        <div><dt>Recenter on road</dt><dd><kbd>R</kbd></dd></div>
        <div><dt>Road boundaries</dt><dd><kbd>B</kbd></dd></div>
        <div><dt>Cycle lighting</dt><dd><kbd>T</kbd></dd></div>
        <div><dt>High-speed test</dt><dd><kbd>Shift</kbd><span>+ accelerate</span></dd></div></dl>
      <button type="button" class="rf-reset" data-action="reset">${icon('reset', 15)}Return to Shibuya spawn</button>
    </dialog>`

  const fields = makeFields(root)
  const query = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const actionButton = (name: string) => query<HTMLButtonElement>(`[data-action="${name}"]`)
  const lighting = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-preset]'))
  const qualities = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-quality]'))
  const modes = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-mode]'))
  const cells = Array.from(root.querySelectorAll<HTMLElement>('.rf-grid i'))
  const ticks = Array.from(root.querySelectorAll<HTMLElement>('.rf-speed-ticks i'))
  const dialog = query<HTMLDialogElement>('dialog')
  const dockBody = query<HTMLElement>('#rf-dock-body')
  const toast = query<HTMLElement>('.rf-toast')
  const locator = query<HTMLElement>('.rf-vehicle-locator')
  const obstacles = Array.from(root.querySelectorAll<HTMLElement>(
    '.rf-toolbar, .rf-dock, .rf-compass, .rf-location, .rf-speed, .rf-touch, .rf-shortcuts',
  ))
  // Reuse overlay bounds during camera movement. ResizeObserver also catches
  // telemetry collapse and mobile orientation changes.
  let bounds: DOMRect[] = []
  const measure = () => { bounds = obstacles.map(el => el.getBoundingClientRect()).filter(box => box.width > 0) }
  const layout = new ResizeObserver(measure)
  for (const obstacle of [root, ...obstacles]) layout.observe(obstacle)
  measure()
  function placeLocator(x: number, y: number, visible: boolean) {
    if (!visible || dialog.open || !Number.isFinite(x) || !Number.isFinite(y)) {
      locator.hidden = true
      return
    }
    // The pill and leader occupy 78 × 46 CSS pixels. Try below if the usual
    // position above the car would intersect another overlay.
    const fits = (below: boolean) => {
      const left = x - 41, right = x + 41
      const top = y - (below ? 2 : 48), bottom = y + (below ? 48 : 2)
      if (left < 3 || right > window.innerWidth - 3 || top < 3 || bottom > window.innerHeight - 3) return false
      return !bounds.some(box => left < box.right && right > box.left && top < box.bottom && bottom > box.top)
    }
    const below = !fits(false)
    if (below && !fits(true)) { locator.hidden = true; return }
    locator.classList.toggle('below', below)
    locator.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`
    locator.hidden = false
  }
  let activePreset: LightingPreset = 'night'
  let toastTimer = 0
  let paused = false
  let resumeOnClose = false

  function notify(message: string) {
    window.clearTimeout(toastTimer)
    toast.textContent = message
    toast.hidden = false
    toastTimer = window.setTimeout(() => { toast.hidden = true }, 2400)
  }
  function onClick(name: string, callback: () => void) {
    actionButton(name).addEventListener('click', callback, { signal })
  }
  for (const button of lighting) {
    button.addEventListener('click', () => actions.onLighting(button.dataset.preset as LightingPreset), { signal })
  }
  for (const button of qualities) {
    button.addEventListener('click', () => actions.onQuality(button.dataset.quality as Quality), { signal })
  }
  onClick('wet', actions.onWetness)
  onClick('pause', actions.onPause)
  onClick('boundaries', actions.onToggleBoundaries)
  onClick('recenter', actions.onRecenter)
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey || dialog.open) return
    if (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input, textarea, select'))) return
    if (!['KeyB', 'KeyR', 'KeyT'].includes(event.code)) return
    event.preventDefault()
    if (event.code === 'KeyB') actions.onToggleBoundaries()
    else if (event.code === 'KeyR') actions.onRecenter()
    else actions.onLighting(presets[(presets.indexOf(activePreset) + 1) % presets.length])
  }, { signal })
  onClick('collapse', () => {
    dockBody.hidden = !dockBody.hidden
    const button = actionButton('collapse')
    button.setAttribute('aria-expanded', String(!dockBody.hidden))
    button.setAttribute('aria-label', dockBody.hidden ? 'Expand telemetry' : 'Collapse telemetry')
    button.title = button.getAttribute('aria-label')!
    button.innerHTML = icon(dockBody.hidden ? 'plus' : 'minus', 15)
  })
  onClick('help', () => {
    resumeOnClose = !paused
    if (resumeOnClose) actions.onPause()
    dialog.showModal()
  })
  dialog.addEventListener('close', () => {
    if (resumeOnClose) actions.onPause()
    resumeOnClose = false
  }, { signal })
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return
    const bounds = dialog.getBoundingClientRect()
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close()
  }, { signal })
  onClick('close', () => dialog.close())
  onClick('reset', () => {
    actions.onReset()
    dialog.close()
    notify('Returned to Shibuya spawn')
  })
  onClick('fullscreen', () => {
    const operation = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
    void operation.catch(() => notify('Fullscreen is unavailable in this view'))
  })
  const fullscreen = actionButton('fullscreen')
  if (!document.fullscreenEnabled) fullscreen.hidden = true
  document.addEventListener('fullscreenchange', () => {
    fullscreen.innerHTML = icon(document.fullscreenElement ? 'exitFull' : 'full', 18)
    fullscreen.title = document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen'
    fullscreen.setAttribute('aria-label', fullscreen.title)
  }, { signal })
  for (const button of modes) {
    button.addEventListener('click', () => actions.onSource(button.dataset.mode as HudState['mode']), { signal })
  }
  const held = new Map<number, string>()
  const release = (pointer: number) => {
    const code = held.get(pointer)
    if (code === undefined) return
    held.delete(pointer)
    if (![...held.values()].includes(code)) actions.onDrive(code, false)
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-drive]')) {
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      const code = button.dataset.drive!
      button.setPointerCapture(e.pointerId)
      held.set(e.pointerId, code)
      actions.onDrive(code, true)
    }, { signal })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      button.addEventListener(type, (e) => release(e.pointerId), { signal })
    }
  }
  const releaseAll = () => { for (const id of held.keys()) release(id) }
  window.addEventListener('blur', releaseAll, { signal })
  const setText = (key: string, value: string) => {
    if (fields[key].textContent !== value) fields[key].textContent = value
  }
  return {
    locateVehicle: placeLocator,
    update(state: HudState) {
      activePreset = state.preset
      qualities.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.quality === state.quality)))
      lighting.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.preset === activePreset)))
      actionButton('wet').setAttribute('aria-pressed', String(state.wet))
      for (const [key] of metrics) setText(key, number.format(Math.round(state[key])))
      setText('loadedTiles', String(state.loadedTiles))
      setText('tile', `${state.tile.z} / ${state.tile.x} / ${state.tile.y}`)
      const coordinate = (v: number, plus: string, minus: string) => `${Math.abs(v).toFixed(5)}° ${v >= 0 ? plus : minus}`
      const lat = coordinate(state.latitude, 'N', 'S')
      const lon = coordinate(state.longitude, 'E', 'W')
      setText('coords', `${lat}   ${lon}`)
      setText('compactCoords', `${lat} · ${lon}`)
      const road = state.road
      setText('roadClass', road ? road.roadClass : 'Searching')
      setText('layer', road ? String(road.layer) : '—')
      setText('brunnel', road ? road.brunnel || 'Surface' : '—')
      setText('sliding', road ? (state.sliding ? 'Active' : 'Clear') : '—')
      fields.sliding.classList.toggle('alert', state.sliding)
      fields.flow.hidden = !road?.oneWay
      if (road?.oneWay) {
        setText('flow', road.againstTraffic ? 'Against one-way traffic' : 'One-way traffic')
        fields.flow.classList.toggle('alert', road.againstTraffic)
      }
      actionButton('boundaries').setAttribute('aria-pressed', String(state.boundaries))
      setText('source', state.source)
      fields.sourceState.classList.toggle('live', state.source === 'OSM Live')
      modes.forEach(button => button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode)))
      cells.forEach((cell, i) => {
        const active = state.cells?.[i] ?? (state.loadedTiles === 9)
        cell.classList.toggle('ready', active)
      })
      const speedKmh = Math.abs(state.speedKmh)
      const speedLabel = String(Math.round(speedKmh))
      setText('speed', speedLabel)
      setText('compactSpeed', speedLabel)
      ticks.forEach((tick, i) => tick.classList.toggle('lit', i < Math.round(speedKmh / 120 * ticks.length)))
      const heading = ((Math.round(state.headingDeg) % 360) + 360) % 360
      setText('heading', `${String(heading).padStart(3, '0')}°`)
      setText('cardinal', compassPoints[Math.round(heading / 45) % 8])
      fields.needle.style.transform = `rotate(${heading}deg)`
      if (paused !== state.paused) {
        paused = state.paused
        fields.pauseIcon.innerHTML = icon(paused ? 'play' : 'pause', 13)
        setText('pauseLabel', paused ? 'Resume' : 'Pause')
        actionButton('pause').setAttribute('aria-label', paused ? 'Resume simulation' : 'Pause simulation')
      }
    },
    dispose() {
      releaseAll()
      events.abort()
      layout.disconnect()
      window.clearTimeout(toastTimer)
      root.replaceChildren()
    },
  }
}
