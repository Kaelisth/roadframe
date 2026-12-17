import { lensLimits, type LensKey, type PhotoLens } from '../core/photo'
import type { HudState } from './hud'
import { bindDrivingDialog } from './drivingDialog'
import { icon } from './icons'
import { letterPrint, encodePrint } from './print'
import './studio.css'

export interface StudioActions {
  photoReady():void
  beginPhoto():PhotoLens|undefined
  showPhotoCar():void
  endPhoto():void
  exposeFrame():HTMLCanvasElement|undefined
  onPause():void
  onLighting(preset:HudState['preset']):void
}

const dials:Record<LensKey,string>={
  fov:'Lens',distance:'Distance',rise:'Aim',shift:'Pan',roll:'Roll',ev:'Exposure',aperture:'Blur',
}
const keys=Object.keys(dials) as LensKey[]
const controls=[
  ['grid','grid','Thirds grid'],['car','car','Show car'],['caption','caption','Location stamp'],
  ['reset','reset','Reset camera'],
] as const

export const studioMarkup=`<dialog class="rf-studio" aria-label="Photo mode">
  <div class="rf-film-area" tabindex="0" autofocus aria-label="Drag to orbit. Pinch or scroll to zoom.">
    <div class="rf-thirds" hidden aria-hidden="true"></div>
  </div>
  <header>
    <div class="rf-film-bar">
      <button type="button" data-lens="exit" title="Exit photo mode" aria-label="Exit photo mode">${icon('close',19)}</button>
      <strong>Photo mode</strong>
    </div>
    <nav class="rf-film-bar" aria-label="Photo tools">
      <button type="button" data-lens="light" aria-label="Cycle lighting" title="Cycle lighting">${icon('night',19)}</button>
      ${controls.map(([key,glyph,label])=>`<button type="button" data-lens="${key}" aria-label="${label}" title="${label}" ${key==='reset'?'':`aria-pressed="${key==='car'}"`}>${icon(glyph,18)}</button>`).join('')}
    </nav>
  </header>
  <small role="status" data-film-hint>Drag to orbit. Pinch or scroll to zoom.</small>
  <div class="rf-film-foot">
    <div class="rf-film-row">
      <div class="rf-film-dials">
        <div role="group" aria-label="Lens controls">
          ${keys.map(k=>`<button type="button" data-dial="${k}">${dials[k]}</button>`).join('')}
        </div>
        <div class="rf-film-slider">
          <button type="button" data-lens="less" aria-label="Decrease">${icon('minus',16)}</button>
          <input type="range" id="rf-adjust" name="adjust" aria-label="Lens">
          <button type="button" data-lens="more" aria-label="Increase">${icon('plus',16)}</button>
          <output for="rf-adjust"></output>
        </div>
      </div>
      <button class="rf-shutter" type="button" data-lens="shutter" title="Take photo" aria-label="Take photo">${icon('aperture',28)}</button>
    </div>
  </div>
  <section class="rf-print" hidden>
    <img alt="Captured photograph" draggable="false">
    <div>
      <button type="button" data-lens="back">${icon('reset',16)}Retake</button>
      <small data-print-size></small>
      <a download>${icon('save',17)}Save PNG</a>
    </div>
  </section>
</dialog>`

interface Point {x:number;y:number}
const span=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
const hint='Drag to orbit. Pinch or scroll to zoom.'

/** The native dialog owns all gestures, leaving the drive canvas, keys,
 * touch pedals and controller idle until the previous pause state returns. */
export function bindStudio(root:HTMLElement,actions:StudioActions,signal:AbortSignal,
  t:(s:string)=>string,state:()=>HudState|undefined) {
  const dialog=root.querySelector<HTMLDialogElement>('.rf-studio')!
  const get=<T extends HTMLElement>(selector:string)=>dialog.querySelector<T>(selector)!
  const button=(key:string)=>get<HTMLButtonElement>(`[data-lens="${key}"]`)
  const area=get('.rf-film-area'),grid=get('.rf-thirds'),status=get('[data-film-hint]')
  const preview=get('.rf-print'),image=get<HTMLImageElement>('.rf-print img'),link=get<HTMLAnchorElement>('.rf-print a')
  const slider=get<HTMLInputElement>('input'),output=get<HTMLOutputElement>('output')
  const shutter=button('shutter'),promo=button('caption')
  const dialList=Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-dial]'))
  const pointers=new Map<number,Point>()
  let lens:PhotoLens|undefined
  let saved:Pick<PhotoLens,LensKey|'yaw'|'elevation'>
  let current:LensKey='fov'
  let caption=false
  let url=''
  let generation=0
  let lastLight=''

  function clearPrint() {
    ++generation
    preview.hidden=true
    dialog.classList.remove('rf-review')
    image.removeAttribute('src')
    link.removeAttribute('href')
    if (url) URL.revokeObjectURL(url)
    url=''
    shutter.disabled=false
  }
  function finish() {
    pointers.clear()
    clearPrint()
    root.classList.remove('rf-shooting')
    if(lens && !signal.aborted) actions.endPhoto()
    lens=undefined
  }
  const openDialog=bindDrivingDialog(dialog,signal,actions.onPause,finish)
  signal.addEventListener('abort',finish,{once:true})

  function redraw() {
    if (!lens) return
    const v=lens[current]
    slider.value=String(v)
    output.value=current==='distance'?v.toFixed(1)+' m':current==='ev'?(v>0?'+':'')+v.toFixed(1)+' EV':
      current==='aperture'?Math.round(v)+'%':Number(v.toFixed(1))+'°'
    slider.setAttribute('aria-valuetext',output.value)
    button('car').setAttribute('aria-pressed',String(lens.showCar))
    promo.setAttribute('aria-pressed',String(caption))
  }
  function choose(key:LensKey) {
    current=key
    for(const item of dialList) item.setAttribute('aria-pressed',String(item.dataset.dial===key))
    const [min,max,step]=lensLimits[key]
    slider.min=String(min)
    slider.max=String(max)
    slider.step=String(step)
    slider.setAttribute('aria-label',t(dials[key]))
    redraw()
  }
  function adjust(by:number) {
    if(!lens) return
    lens.set(current,lens[current]+by*lensLimits[current][2])
    redraw()
  }
  function lighting() {
    const preset=state()?.preset
    actions.onLighting(preset==='night'?'dusk':preset==='dusk'?'day':'night')
  }
  async function shoot() {
    if(!lens || shutter.disabled || !preview.hidden) return
    const details=state()
    if(!details) return
    const ticket=++generation
    shutter.disabled=true
    status.classList.remove('rf-framing-tip')
    status.textContent=t('Developing photo…')
    try {
      const print=actions.exposeFrame()
      if (!print) throw new Error('Capture unavailable')
      const dimensions=print.width+' × '+print.height
      letterPrint(print,details,caption,t,root.querySelector<HTMLImageElement>('.rf-google-credit img')!)
      const png=await encodePrint(print)
      if(ticket!==generation || !dialog.open || signal.aborted) return
      url=URL.createObjectURL(png)
      link.download=`roadframe-${details.city.id}-${details.model}-${Date.now()}.png`
      link.href=image.src=url
      actions.photoReady()
      get('[data-print-size]').textContent=dimensions
      preview.hidden=false
      dialog.classList.add('rf-review')
      link.focus({preventScroll:true})
      status.textContent=''
    } catch {
      if(ticket===generation) status.textContent=t('Photo unavailable. Try again.')
    } finally {
      if(ticket===generation) shutter.disabled=false
    }
  }
  function back() {
    clearPrint()
    shutter.focus({preventScroll:true})
  }
  function click(name:string,callback:()=>void) {
    button(name).addEventListener('click',callback,{signal})
  }
  for(const el of dialList) el.addEventListener('click',()=>choose(el.dataset.dial as LensKey),{signal})
  slider.addEventListener('input',()=>{ lens?.set(current,slider.valueAsNumber);redraw() },{signal})
  click('exit',()=>dialog.close())
  click('light',lighting)
  click('more',()=>adjust(1))
  click('less',()=>adjust(-1))
  click('back',back)
  click('grid',()=>{
    grid.hidden=!grid.hidden
    button('grid').setAttribute('aria-pressed',String(!grid.hidden))
  })
  click('car',()=>{
    if(!lens) return
    lens.showCar=!lens.showCar
    actions.showPhotoCar()
    redraw()
  })
  click('caption',()=>{caption=!caption;redraw()})
  click('shutter',()=>void shoot())
  click('reset',()=>{
    if(!lens) return
    Object.assign(lens,saved)
    lens.showCar=true
    actions.showPhotoCar()
    choose('fov')
  })
  area.addEventListener('pointerdown',e=>{
    if (status.classList.contains('rf-framing-tip')) status.textContent=''
    if (e.button!==0 || pointers.size>=2) return
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
    area.setPointerCapture(e.pointerId)
  },{signal})
  area.addEventListener('pointermove',e=>{
    const last=pointers.get(e.pointerId)
    if(!last || !lens) return
    const pos={x:e.clientX,y:e.clientY}
    if (pointers.size===2) {
      const other=Array.from(pointers.values()).find(p=>p!==last)!
      lens.set('distance',lens.distance*span(last,other)/Math.max(1,span(pos,other)))
      choose('distance')
    } else {
      const factor=274/Math.max(468,Math.min(1260,area.clientWidth))
      lens.orbit((last.x-pos.x)*factor,(pos.y-last.y)*factor*.68)
    }
    pointers.set(e.pointerId,pos)
  },{signal})
  for (const type of ['pointerup','pointercancel','lostpointercapture'] as const)
    area.addEventListener(type,e=>{pointers.delete(e.pointerId)},{signal})
  area.addEventListener('wheel',e=>{
    if(!lens) return
    e.preventDefault()
    lens.set('distance',lens.distance*Math.exp(Math.min(1,Math.max(-1,e.deltaY*.00125))))
    choose('distance')
  },{signal,passive:false})
  dialog.addEventListener('cancel',e=>{
    if (!preview.hidden) {e.preventDefault();back()}
  },{signal})
  dialog.addEventListener('keydown',e=>{
    if (!lens || e.ctrlKey || e.altKey || e.metaKey) return
    if(e.code==='KeyK') {e.preventDefault();dialog.close();return}
    if(!preview.hidden) return
    if(e.code==='KeyT') {e.preventDefault();lighting();return}
    if(e.code==='Enter' && !(e.target instanceof HTMLButtonElement)) {e.preventDefault();void shoot();return}
    if (e.target===slider || !e.code.startsWith('Arrow')) return
    e.preventDefault()
    lens.orbit(e.code==='ArrowLeft'?-4:e.code==='ArrowRight'?4:0,e.code==='ArrowDown'?-2:e.code==='ArrowUp'?2:0)
  },{signal})
  function update() {
    const preset=state()?.preset
    if(preset && preset!==lastLight) {
      button('light').innerHTML=icon(preset,19)
      lastLight=preset
    }
  }
  return {
    get open() {return dialog.open},
    update,
    openLens(paused:boolean) {
      if(dialog.open) return
      lens=actions.beginPhoto()
      if(!lens) return
      saved={yaw:lens.yaw,elevation:lens.elevation,fov:lens.fov,distance:lens.distance,
        rise:lens.rise,shift:lens.shift,ev:0,roll:0,aperture:0}
      const details=state()
      get('[data-dial=aperture]').hidden=!details?.cinematic || details.quality==='fast'
      status.textContent=t(hint)
      status.classList.add('rf-framing-tip')
      update()
      choose('fov')
      root.classList.add('rf-shooting')
      openDialog(paused)
    },
  }
}
