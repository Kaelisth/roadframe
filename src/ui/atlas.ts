import type { CityRuns } from '../game/runs'
import type { LocalFrame } from '../core/geo'
import type { RoadIndex } from '../map/roadIndex'
import { landmarkSites } from '../map/landmarkFootprints'
import { bindDrivingDialog } from './drivingDialog'
import { icon } from './icons'
import type { AtlasPaint, ChartView, Driver, MapStyle, Position } from './atlasPaint'
import './atlas.css'

interface Pin { lat: number; lon: number; name: string }

export const atlasMarkup = `<dialog class="rf-atlas" aria-labelledby="rf-atlas-name">
  <header class="rf-panel-title">${icon('compass',19)}<h2 id="rf-atlas-name">City map</h2>
    <span data-atlas="coords"></span>
    <button data-action="close-map" aria-label="Close map">${icon('close',17)}</button>
  </header>
  <div class="rf-chart">
    <canvas aria-label="North-up map. Tap a street to set a waypoint."></canvas>
    <div class="rf-map-zoom">
      <button data-action="zoom-in" aria-label="Zoom in">+</button>
      <button data-action="zoom-out" aria-label="Zoom out">−</button>
      <button data-action="map-center" aria-label="Center on car">${icon('compass',19)}</button>
    </div>
    <span class="rf-map-scale"></span>
  </div>
  <footer><div class="rf-pin-data">
    <strong data-atlas="pin">Tap a street to pin it</strong>
    <span data-atlas="detail">Drag to pan</span>
  </div>
  <button class="rf-pin-remove" data-action="clear-pin" aria-label="Remove waypoint" hidden>${icon('close',15)}</button>
  <button data-action="pin-site" class="rf-go">${icon('pin',14)}<span>Landmark</span></button>
  </footer>
</dialog>`

export function screenPoint(p: Position, v: ChartView, w: number, h: number) {
  return {x: w/2+(p.x-v.x)*v.scale, y: h/2+(p.z-v.z)*v.scale}
}
export function mapPoint(x: number, y: number, v: ChartView, w: number, h: number) {
  return {x: v.x+(x-w/2)/v.scale, z: v.z+(y-h/2)/v.scale}
}
export const distanceLabel = (n: number) => n >= 1000 ? (n/1000).toFixed(2)+' km' : Math.round(n)+' m'

/** An overview of the actual resident roads. Waypoints store geographic
 * coordinates; a floating-origin shift can never change their destination. */
export function bindAtlas(root: HTMLElement, frame: LocalFrame, roads: RoadIndex, paint: AtlasPaint,
  signal: AbortSignal, t: (value:string)=>string, togglePause: () => void, runs:CityRuns, fallback?: HTMLCanvasElement) {
  const dialog = root.querySelector<HTMLDialogElement>('.rf-atlas')!
  const canvas = dialog.querySelector('canvas')!
  const g = canvas.getContext('2d')!
  const button = (id:string) => dialog.querySelector<HTMLButtonElement>(`[data-action="${id}"]`)!
  const text = (id:string) => dialog.querySelector<HTMLElement>(`[data-atlas="${id}"]`)!
  const overview: ChartView = {x:0,z:0,scale:1,bearing:0}
  const player: Driver = {x:0,z:0,heading:0}
  const style: MapStyle = {preset:'night',finish:'ember',boundaries:false}
  const meter = root.querySelector<HTMLElement>('.rf-pin-meter')!
  const scaleBar = dialog.querySelector<HTMLElement>('.rf-map-scale')!
  const siteButton = button('pin-site')
  const clearButton = button('clear-pin')
  const coords = text('coords'), pinName = text('pin'), hint = text('detail')
  let site: Pin | undefined
  let pin: Pin | undefined
  let drag: {id:number; x:number; y:number; start:Position; moved:boolean} | undefined
  let dirty = true
  let sceneRevision = -1
  let previousWidth = 0, previousHeight = 0

  function position(place: Pin) { return frame.toLocal(place.lon,place.lat) }
  function measure(point: Position) { return Math.hypot(point.x-player.x,point.z-player.z) }
  function clampView() {
    const reach = frame.tileSize(15) * 1.45
    overview.x = Math.min(player.x+reach,Math.max(player.x-reach,overview.x))
    overview.z = Math.min(player.z+reach,Math.max(player.z-reach,overview.z))
    overview.scale = Math.max(.12,Math.min(5,overview.scale))
  }
  function center(target?: Pin) {
    const p = target ? position(target) : player
    overview.x = (p.x+player.x)*.5
    overview.z = (p.z+player.z)*.5
    const w = canvas.clientWidth, h = canvas.clientHeight
    overview.scale = Math.min(w / Math.max(280,Math.abs(p.x-player.x)+195),
      h / Math.max(350,Math.abs(p.z-player.z)+190),1.15)
    clampView()
    dirty=true
  }
  function redraw() {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    previousWidth = w
    previousHeight = h
    paint.draw(canvas,overview,player,style,true,0,runs.guiding)
    const anchor = screenPoint(player,overview,w,h)
    const location = frame.toGeo(player.x,player.z)
    coords.textContent = location.lat.toFixed(5)+'°, '+location.lon.toFixed(5)+'°'
    clearButton.hidden = !pin
    siteButton.hidden = !site
    const scale = [10,20,50,100,200,500].find(m => m * overview.scale > 32) ?? 500
    scaleBar.style.width = Math.round(scale*overview.scale)+'px'
    scaleBar.textContent = distanceLabel(scale)
    const paintPin = (item: Pin, active: boolean) => {
      const point = position(item)
      const pos = screenPoint(point,overview,w,h)
      if (active) {
        g.beginPath()
        g.moveTo(anchor.x,anchor.y)
        g.lineTo(pos.x,pos.y)
        g.setLineDash([4,5])
        g.strokeStyle = '#ffd2aa'
        g.lineWidth = 1.5
        g.stroke()
        g.setLineDash([])
        pinName.textContent = t(item.name)
        hint.textContent = t('Straight-line distance')+' · '+distanceLabel(measure(point))
      }
      g.save()
      g.translate(pos.x,pos.y)
      const ink = active ? '#ff7736' : '#89eee0'
      g.rotate(Math.PI/4)
      g.fillStyle=ink
      g.fillRect(-8,-8,16,16)
      g.strokeStyle='#101a28'
      g.lineWidth=2
      g.strokeRect(-8,-8,16,16)
      g.fillStyle='#142231'
      g.fillRect(-3,-3,6,6)
      g.restore()
      const label = t(item.name)
      g.font='600 12px Inter, sans-serif'
      const width = g.measureText(label).width + 20
      const left = Math.min(w-width-8,Math.max(8,pos.x-width/2))
      if (pos.x<0 || pos.x>w || pos.y<0 || pos.y>h) return
      const top = pos.y>=47 ? pos.y-44 : pos.y+17
      g.beginPath()
      g.roundRect(left,top,width,25,8)
      g.fillStyle='#0d1727eb'
      g.fill()
      g.fillStyle=ink
      g.textAlign='center'
      g.fillText(label,left+width*.5,top+17)
    }
    if (site && site !== pin) paintPin(site,false)
    if (pin) paintPin(pin,true)
    else {
      pinName.textContent = t('Tap a street to pin it')
      hint.textContent = t('Drag to pan')
    }
    g.save()
    g.translate(anchor.x,anchor.y)
    g.rotate(player.heading)
    g.beginPath()
    g.arc(0,0,22,0,Math.PI*2)
    g.fillStyle='#ff84383f'
    g.fill()
    g.beginPath()
    g.moveTo(0,-14);g.lineTo(9,11);g.lineTo(0,7);g.lineTo(-9,11)
    g.closePath()
    g.fillStyle='#ff681f'
    g.fill()
    g.strokeStyle='#fff'
    g.lineWidth=2.2
    g.lineJoin='round'
    g.stroke()
    g.restore()
    dirty=false
  }

  function zoom(by:number, x=canvas.clientWidth/2,y=canvas.clientHeight/2) {
    const fixed = mapPoint(x,y,overview,canvas.clientWidth,canvas.clientHeight)
    overview.scale *= by
    clampView()
    const after = mapPoint(x,y,overview,canvas.clientWidth,canvas.clientHeight)
    overview.x += fixed.x-after.x
    overview.z += fixed.z-after.z
    clampView()
    dirty=true
  }
  button('close-map').addEventListener('click',()=>dialog.close(),{signal})
  button('map-center').addEventListener('click',()=>center(),{signal})
  button('zoom-in').addEventListener('click',()=>zoom(1.5),{signal})
  button('zoom-out').addEventListener('click',()=>zoom(1/1.5),{signal})
  clearButton.addEventListener('click',()=>{pin=undefined; dirty=true},{signal})
  siteButton.addEventListener('click',()=>{pin=site;center(site)},{signal})
  canvas.addEventListener('wheel',e=>{
    e.preventDefault()
    zoom(Math.exp(Math.max(-.48,Math.min(.48,-e.deltaY*.0025))),e.offsetX,e.offsetY)
  },{signal,passive:false})
  canvas.addEventListener('pointerdown',e=>{
    if (drag || e.button!==0) return
    canvas.setPointerCapture(e.pointerId)
    drag = {id:e.pointerId, x:e.clientX, y:e.clientY, start:{...overview},moved:false}
  },{signal})
  canvas.addEventListener('pointermove',e=>{
    if (drag?.id!==e.pointerId) return
    const dx = e.clientX-drag.x, dy=e.clientY-drag.y
    drag.moved ||= Math.hypot(dx,dy)>4
    if (!drag.moved) return
    overview.x = drag.start.x-dx/overview.scale
    overview.z = drag.start.z-dy/overview.scale
    clampView()
    dirty=true
  },{signal})
  canvas.addEventListener('pointerup',e=>{
    if (drag?.id !== e.pointerId) return
    if (!drag.moved) {
      const p = mapPoint(e.offsetX,e.offsetY,overview,canvas.clientWidth,canvas.clientHeight)
      const monument = site && position(site)
      if (site && monument && Math.hypot(monument.x-p.x,monument.z-p.z)*overview.scale<20) pin=site
      else {
        const road = roads.nearest(p.x,p.z)
        if (road && road.distance < 120) pin = {...frame.toGeo(road.x,road.z),name:'Waypoint'}
      }
      dirty=true
    }
    drag=undefined
  },{signal})
  canvas.addEventListener('lostpointercapture',()=>{ drag=undefined },{signal})
  dialog.addEventListener('click',e=>{
    if (e.target === dialog) dialog.close()
  },{signal})
  const openMap = bindDrivingDialog(dialog, signal, togglePause, () => {
    drag=undefined
    canvas.width=canvas.height=0
    if (!fallback) paint.clear()
  })

  return {
    toggle(paused:boolean) {
      if (dialog.open) { dialog.close();return }
      openMap(paused)
      site=landmarkSites.find(s=>measure(position(s))<Math.min(1800,frame.tileSize(15)*1.45))
      const goal=runs.guiding?.goal
      center(goal ? {...frame.toGeo(goal.x,goal.z),name:''} : pin ?? site)
      redraw()
    },
    get open() { return dialog.open },
    get point() { return pin ? position(pin) : undefined },
    clear() { pin = undefined; site=undefined; paint.clear(); dirty=true },
    style(value: MapStyle) {
      style.preset = value.preset
      style.finish = value.finish
      style.boundaries = value.boundaries
    },
    update(x:number,z:number,bearing:number,speed:number) {
      const moved = Math.abs(x-player.x)+Math.abs(z-player.z)+Math.abs(player.heading-bearing) > .001
      player.x=x; player.z=z; player.heading=bearing
      meter.hidden=!pin
      if (pin) {
        const label = distanceLabel(measure(position(pin)))
        if (meter.textContent!==label) meter.textContent=label
      }
      if (dialog.open) {
        if (moved || dirty || sceneRevision!==roads.revision || canvas.clientWidth!==previousWidth || canvas.clientHeight!==previousHeight) redraw()
        sceneRevision=roads.revision
      } else if (fallback) {
        const scale = Math.min(fallback.clientHeight/72,fallback.clientWidth/52,11)/(1+Math.abs(speed)*.012)
        const lead = 6 + Math.min(14,Math.abs(speed)*.44)
        paint.draw(fallback,{x:x+Math.sin(bearing)*lead,z:z-Math.cos(bearing)*lead,scale,bearing},player,style,false,roads.revision,runs.guiding)
      }
    },
    dispose() {
      canvas.width=canvas.height=0
      if (fallback) fallback.width=fallback.height=0
      paint.clear()
    },
  }
}
