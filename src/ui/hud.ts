import { useMapMode } from '../core/startup'
import type { RoadLine } from '../map/types'
import type { LightingPreset } from '../visuals/atmosphere'
import type { Quality } from '../visuals/quality'
import { bindDriveSettings, type DriveSettingsState, type DriveSettingsActions } from './driveSettings'
import { Album } from '../game/album'
import { bindStudio, type StudioActions } from './studio'
import {bindWorkshop,type ShopActions} from './workshop'
import { bindDrivingDialog } from './drivingDialog'
import { hasDistrict } from '../map/archive'
import type { CityRuns } from '../game/runs'
import { bindJournal } from './journal'
import { bindRuns } from './runPanel'
import { bindAtlas } from './atlas'
import type { AtlasPaint } from './atlasPaint'
import type { PadCommand } from '../vehicle/gamepad'
import { bindLanguage } from './language'
import { icon } from './icons'
import { bindLaunch } from './launchPanel'
import { bindInstruments } from './instruments'
import { layout, metrics, presets } from './layout'
import type { LocalFrame } from '../core/geo'
import type { RoadIndex } from '../map/roadIndex'
import './hud.css'

export interface HudState extends DriveSettingsState {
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
  source: 'OSM Live' | 'OSM Offline' | 'NVDB Offline' | 'Mock Fallback'
  mode: 'auto' | 'mock' | 'atlas'
  paused: boolean
  road: (Pick<RoadLine, 'roadClass' | 'layer' | 'brunnel' | 'oneWay' | 'name' | 'nameEn'> & { againstTraffic: boolean }) | null
  sliding: boolean
  boundaries: boolean
  preset: LightingPreset
  quality: Quality
  wet: boolean
  /** Active tile slots in row-major order, starting in the northwest. */
  cells?: readonly boolean[]
}

interface HudActions extends DriveSettingsActions,StudioActions,ShopActions {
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

const makeFields = (root: HTMLElement) => Object.fromEntries(
  Array.from(root.querySelectorAll<HTMLElement>('[data-field]'), el => [el.dataset.field!, el]),
)

const number = new Intl.NumberFormat('en-US')
const compassPoints = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

export function createHud(root: HTMLElement, actions: HudActions, index: RoadIndex, frame: LocalFrame, paint: AtlasPaint,
  runs:CityRuns,mapOnly?: HTMLCanvasElement) {
  const events = new AbortController()
  const signal = events.signal
  root.innerHTML = layout()
  if (mapOnly && useMapMode()) root.querySelector('.rf-map-notice')!.textContent = 'Map mode'
  const instruments = bindInstruments(root, index, frame, paint)
  root.classList.toggle('rf-flat', !!mapOnly)
  const fields = makeFields(root)
  const query = <T extends HTMLElement>(selector: string) => root.querySelector<T>(selector)!
  const actionButton = (name: string) => query<HTMLButtonElement>(`[data-action="${name}"]`)
  let lastState: HudState | undefined
  const language = bindLanguage(root, signal, () => {
    if (lastState) hud.update(lastState, true)
  })
  const { t } = language
  const settings = bindDriveSettings(root, actions, signal, t)
  const atlas = bindAtlas(root,frame,index,paint,signal,t,actions.onPause,runs,mapOnly)
  query('.rf-map-notice').hidden = !mapOnly
  const walkKeys=root.querySelectorAll<HTMLElement>('.rf-trail-key')
  const coastCredit=query<HTMLElement>('[data-map-credit=norway]')
  const streetCredit=query<HTMLElement>('[data-map-credit=streets]')
  const imageryCredit = query<HTMLElement>('.rf-google-credit')
  const googleLogo = imageryCredit.querySelector<HTMLImageElement>('img')!
  const imagerySources = imageryCredit.querySelector<HTMLElement>('[data-field="imageryCredit"]')!
  const lighting = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-preset]'))
  const qualities = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-quality]'))
  const modes = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-mode]'))
  const cells = Array.from(root.querySelectorAll<HTMLElement>('.rf-grid i'))
  const dialog = query<HTMLDialogElement>('.rf-dialog')
  const dockBody = query<HTMLElement>('#rf-dock-body')
  const toast = query<HTMLElement>('.rf-toast')
  // Keep a single set of controls and keyboard focus order across rotation.
  const sky = query<HTMLElement>('.rf-sky-controls')
  const utilities = query<HTMLElement>('.rf-utilities')
  const compact = matchMedia('(max-width: 595px)')
  const small = matchMedia('(max-width: 910px), (max-height: 520px), (pointer: coarse)')
  const reflow = () => {
    if (compact.matches) query('#rf-lighting-slot').append(sky)
    else query('.rf-toolbar').insertBefore(sky, query('.rf-tools'))
    if (small.matches) query('#rf-utilities-slot').append(utilities)
    else query('.rf-toolbar').after(utilities)
  }
  compact.addEventListener('change', reflow, { signal })
  small.addEventListener('change', reflow, { signal })
  reflow()
  let previousRadio: HudState['radio']['status'] = 'off'
  let activePreset: LightingPreset = 'night'
  let toastTimer = 0
  let paused = false
  const openHelp = bindDrivingDialog(dialog, signal, actions.onPause)

  function notify(message: string) {
    window.clearTimeout(toastTimer)
    toast.textContent = t(message)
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
  function toggleTelemetry(show = dockBody.hidden) {
    if (show) { releaseAll(); settings.close() }
    dockBody.hidden = !show
    root.classList.toggle('rf-telemetry',show)
    const button = actionButton('collapse')
    button.setAttribute('aria-expanded', String(show))
    button.title = t(show ? 'Hide telemetry (H)' : 'Show telemetry (H)')
    button.setAttribute('aria-label', button.title)
  }
  function photoMode(on = !root.classList.contains('rf-clean')) {
    if (on) {
      settings.close()
      toggleTelemetry(false)
      releaseAll()
    }
    root.classList.toggle('rf-clean', on)
  }
  const chronograph=bindLaunch(root,signal,language,()=>lastState?.model??'gt',()=>!runs.guiding,
    show=>{settings.close();photoMode(false);toggleTelemetry(show)},notify,()=>{releaseAll();actions.onReset()})
  onClick('collapse', () => toggleTelemetry())
  onClick('dock-close', () => toggleTelemetry(false))
  const openPanel = () => { releaseAll(); toggleTelemetry(false) }
  onClick('location', openPanel)
  onClick('settings', openPanel)
  function showMap() {
    settings.close()
    photoMode(false)
    toggleTelemetry(false)
    releaseAll()
    atlas.toggle(paused)
  }
  const trips=bindRuns(root,runs,paint,signal,language,actions.onPause,()=>atlas.point)
  function showRuns() {
    settings.close()
    photoMode(false)
    toggleTelemetry(false)
    releaseAll()
    trips.toggle(paused)
  }
  const album=new Album()
  signal.addEventListener('abort',()=>album.dispose(),{once:true})
  const journal=bindJournal(root,actions,signal,t,album,id=>{
    studio.arm(id)
    notify('Open Photo mode to start the challenge')
  },()=>{
    trips.selectCup()
    notify('Open City drives (J) to join the grid')
  })
  function showBook() {
    if (!lastState || studio.open || atlas.open || dialog.open || trips.open) return
    settings.close()
    photoMode(false)
    toggleTelemetry(false)
    releaseAll()
    journal.toggle(paused,lastState.city.id,lastState.mode==='mock')
  }
  onClick('journal',showBook)
  const studio=bindStudio(root,actions,signal,t,()=>lastState,album)
  const workshop=bindWorkshop(root,actions,signal,t,notify)
  function openWorkshop(){
    if(!lastState||mapOnly||studio.open||journal.open||atlas.open||trips.open||dialog.open)return
    settings.close()
    photoMode(false)
    toggleTelemetry(false)
    releaseAll()
    workshop.start(lastState,paused)
  }
  onClick('workshop',openWorkshop)
  function openStudio() {
    if(mapOnly || journal.open || studio.open || trips.open || atlas.open || dialog.open) return
    settings.close()
    photoMode(false)
    toggleTelemetry(false)
    releaseAll()
    studio.openLens(paused)
  }
  onClick('studio',openStudio)
  onClick('shoot',openStudio)
  onClick('drives',showRuns)
  onClick('map', showMap)
  onClick('cycle-camera', settings.cycleCamera)
  onClick('sound', actions.onToggleMute)
  onClick('resume', actions.onPause)
  onClick('photo', () => photoMode())
  let tap: {id: number, x: number, y: number} | undefined
  window.addEventListener('pointerdown', e => {
    if (root.classList.contains('rf-clean')) tap = {id:e.pointerId, x:e.clientX, y:e.clientY}
  }, { signal })
  window.addEventListener('pointerup', e => {
    if (tap?.id === e.pointerId && Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<6) photoMode(false)
    tap = undefined
  }, { signal })
  function paddle(d:1|-1) {
    const state=actions.onShift(d)
    if(state==='redline')notify('Slow down before downshifting')
    else if(state==='off')notify('Press V for manual transmission')
  }
  for(const b of root.querySelectorAll<HTMLButtonElement>('.rf-touch [data-shift]')){
    const select=()=>paddle(b.dataset.shift==='1'?1:-1)
    b.addEventListener('pointerdown',e=>{e.preventDefault();select()},{signal})
    b.addEventListener('click',e=>{if(!e.detail)select()},{signal})
  }
  window.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.repeat || event.metaKey || event.ctrlKey || event.altKey || dialog.open || workshop.open || studio.open) return
    if (journal.open && event.code!=='KeyL') return
    if (trips.open && event.code!=='KeyJ') return
    if (atlas.open && event.code !== 'KeyG') return
    if (event.target instanceof HTMLElement &&
        (event.target.isContentEditable || event.target.closest('input, textarea, select'))) return
    if (!['KeyU','KeyI','KeyV','KeyQ','KeyE','KeyB', 'KeyR', 'KeyT', 'KeyM', 'KeyH', 'KeyC','KeyP','KeyG','KeyJ','KeyK','KeyL','Escape','Slash'].includes(event.code)) return
    event.preventDefault()
    switch (event.code) {
      case 'KeyU': chronograph.toggle();break
      case 'KeyI': openWorkshop();break
      case 'KeyV': notify(actions.onTransmission()?'Manual · Q down / E up':'Automatic');break
      case 'KeyQ': paddle(-1);break
      case 'KeyE': paddle(1);break
      case 'KeyB': actions.onToggleBoundaries(); break
      case 'KeyR': actions.onRecenter(); break
      case 'KeyM': actions.onToggleMute(); break
      case 'KeyH': photoMode(false); toggleTelemetry(); break
      case 'KeyC': if (!mapOnly) settings.cycleCamera(); break
      case 'KeyJ': showRuns(); break
      case 'KeyL': showBook(); break
      case 'KeyK': openStudio(); break
      case 'KeyG': showMap(); break
      case 'KeyP': photoMode(); break
      case 'KeyT': actions.onLighting(presets[(presets.indexOf(activePreset) + 1) % presets.length]); break
      case 'Slash': photoMode(false); actionButton('help').click(); break
      case 'Escape':
        if (root.classList.contains('rf-clean')) photoMode(false)
        else if (!dockBody.hidden) toggleTelemetry(false)
        else actions.onPause()
    }
  }, { signal })
  onClick('help', () => {
    settings.close()
    toggleTelemetry(false)
    openHelp(paused)
  })
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return
    const bounds = dialog.getBoundingClientRect()
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) dialog.close()
  }, { signal })
  onClick('close', () => dialog.close())
  onClick('reset', () => {
    actions.onReset()
    dialog.close()
    notify('Returned to departure point')
  })
  onClick('fullscreen', () => {
    const operation = document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
    void operation.catch(() => notify('Fullscreen is unavailable in this view'))
  })
  const fullscreen = actionButton('fullscreen')
  if (!document.fullscreenEnabled) fullscreen.hidden = true
  document.addEventListener('fullscreenchange', () => {
    fullscreen.innerHTML = icon(document.fullscreenElement ? 'exitFull' : 'full', 18)
    fullscreen.title = t(document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen')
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
    if (![...held.values()].includes(code)) {
      query(`[data-drive="${code}"]`).classList.remove('rf-held')
      actions.onDrive(code, false)
    }
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-drive]')) {
    button.addEventListener('pointerdown', (e) => {
      e.preventDefault()
      const code = button.dataset.drive!
      button.setPointerCapture(e.pointerId)
      button.classList.add('rf-held')
      held.set(e.pointerId, code)
      actions.onDrive(code, true)
    }, { signal })
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      button.addEventListener(type, (e) => release(e.pointerId), { signal })
    }
  }
  const releaseAll = () => { for (const id of held.keys()) release(id) }
  window.addEventListener('blur', releaseAll, { signal })
  window.addEventListener('orientationchange', releaseAll, { signal })
  document.addEventListener('visibilitychange', () => { if (document.hidden) releaseAll() }, { signal })
  root.addEventListener('contextmenu', e => {
    if (e.target instanceof Element && e.target.closest('[data-drive]')) e.preventDefault()
  }, { signal })
  const setText = (key: string, value: string) => {
    if (fields[key].textContent !== value) fields[key].textContent = value
  }
  let noRoad = false
  const hud = {
    timing:chronograph.timer,
    clearMap: atlas.clear,
    openStudio,
    clearDrivingPanels(){
      releaseAll()
      photoMode(false)
      toggleTelemetry(false)
      settings.close()
    },
    workshop,
    get allowGamepad() {
      return !workshop.open && !journal.open && !studio.open && !dialog.open && !atlas.open && !trips.open && !root.classList.contains('rf-configuring')
    },
    gamepad(command: PadCommand) {
      if (command==='shiftDown'||command==='shiftUp')paddle(command==='shiftUp'?1:-1)
      if (command === 'pause') actions.onPause()
      if (command === 'camera' && !mapOnly) settings.cycleCamera()
      if (command === 'recenter') actions.onRecenter()
    },
    instruments(time:number,x:number,z:number,heading:number,speed:number,throttle:number,tach:import('../vehicle/gearbox').TachReading) {
      atlas.update(x,z,heading,speed)
      instruments.update(time,x,z,heading,speed,throttle,runs.guiding?undefined:atlas.point,runs.guiding,tach)
      trips.update(time)
      chronograph.update(time)
    },
    update(state: HudState, translated = false) {
      root.classList.toggle('rf-sequential',state.manual)
      lastState = state
      if(studio.open) studio.update()
      journal.update(workshop.open || studio.open || trips.open || journal.open || atlas.open,notify)
      atlas.style(state)
      trips.street(state.road?.name,state.road?.nameEn)
      if (translated) {
        chronograph.update(0,true)
        fullscreen.title = t(document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen')
        fullscreen.setAttribute('aria-label', fullscreen.title)
        toast.hidden = true
      }
      if (state.radio.status === 'unavailable' && previousRadio !== 'unavailable' &&
          !actionButton('settings').matches('[aria-expanded="true"]')) notify('Radio unavailable')
      previousRadio = state.radio.status
      settings.update(state, translated)
      const isCoast=state.city.id==='atlantic'&&state.mode!=='mock'
      if(streetCredit.hidden!==isCoast){
        streetCredit.hidden=isCoast
        coastCredit.hidden=!isCoast
        walkKeys.forEach(el=>el.hidden=!isCoast||!!mapOnly)
      }
      const showCredit = state.google.status === 'ready'
      imageryCredit.hidden = !showCredit
      root.classList.toggle('rf-hybrid', showCredit)
      if (showCredit) {
        if (!googleLogo.hasAttribute('src')) googleLogo.src = import.meta.env.BASE_URL + 'google-maps-white.png'
        const credit = [t('3D imagery'), state.google.attribution].filter(Boolean).join(' · ')
        if (imagerySources.textContent !== credit) imagerySources.textContent = credit
      }
      setText('district', t(state.city.district))
      setText('cityline', [...new Set([t(state.city.city), t(state.city.country)].filter(Boolean))].join(language.chinese ? ' · ' : ', '))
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
      const road = state.road
      const missing = !road && state.loadedTiles === 9
      if (missing && !noRoad) notify('No roads here. Try another location or switch to Mock.')
      noRoad = missing
      setText('roadClass', t(road ? road.roadClass : missing ? 'No nearby road' : 'Searching'))
      setText('layer', road ? String(road.layer) : '—')
      setText('brunnel', road ? t(road.brunnel || 'Surface') : '—')
      setText('sliding', road ? t(state.sliding ? 'Active' : 'Inactive') : '—')
      fields.sliding.classList.toggle('alert', state.sliding)
      fields.flow.hidden = !road?.oneWay
      if (road?.oneWay) {
        setText('flow', t(road.againstTraffic ? 'Against one-way traffic' : 'One-way traffic'))
        fields.flow.classList.toggle('alert', road.againstTraffic)
      }
      actionButton('boundaries').setAttribute('aria-pressed', String(state.boundaries))
      setText('source', t(state.source))
      fields.sourceState.classList.toggle('live', state.source === 'OSM Live')
      for (const button of modes) {
        button.setAttribute('aria-pressed',String(button.dataset.mode===state.mode))
        if (button.dataset.mode==='atlas') button.disabled=!hasDistrict(state.city.id)
      }
      cells.forEach((cell, i) => {
        const active = state.cells?.[i] ?? (state.loadedTiles === 9)
        cell.classList.toggle('ready', active)
      })
      setText('compactSpeed', String(Math.round(Math.abs(state.speedKmh))))
      if (state.speedKmh > 2) root.classList.add('rf-driving')
      const sound = actionButton('sound')
      if (translated || sound.getAttribute('aria-pressed') !== String(!state.muted)) {
        sound.innerHTML = icon(state.muted ? 'mute' : 'speaker', 19)
        sound.setAttribute('aria-pressed',String(!state.muted))
        sound.title = t(state.muted ? 'Unmute sound (M)' : 'Mute sound (M)')
        sound.setAttribute('aria-label', sound.title)
      }
      if (translated || root.dataset.viewMode !== state.cameraMode) {
        root.dataset.viewMode = state.cameraMode
        const label = query(`[data-camera="${state.cameraMode}"]`).textContent
        actionButton('cycle-camera').title = label + ' · ' + t('Switch camera (C)')
      }
      const heading = ((Math.round(state.headingDeg) % 360) + 360) % 360
      setText('heading', `${String(heading).padStart(3, '0')}°`)
      setText('cardinal', compassPoints[Math.round(heading / 45) % 8])
      if (translated || paused !== state.paused) {
        paused = state.paused
        releaseAll()
        actionButton('resume').hidden = !paused
        actionButton('pause').innerHTML = icon(paused ? 'play' : 'pause', 19)
        actionButton('pause').title = t(paused ? 'Resume simulation' : 'Pause simulation')
        actionButton('pause').setAttribute('aria-label', actionButton('pause').title)
      }
    },
    dispose() {
      releaseAll()
      events.abort()
      atlas.dispose()
      instruments.dispose()
      root.removeAttribute('class')
      delete root.dataset.viewMode
      window.clearTimeout(toastTimer)
      root.replaceChildren()
    },
  }
  return hud
}
