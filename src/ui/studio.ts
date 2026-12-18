import type { Album,ShotInfo } from '../game/album'
import type { Passport } from '../game/passport'
import type { Source } from '../map/types'
import { bindFlight,flightPanel } from './flight'
import { bindGuide,shotGuide } from './shotGuide'
import { lensLimits,skyLimits, type LensKey, type PhotoLens } from '../core/photo'
import type { HudState } from './hud'
import { bindDrivingDialog } from './drivingDialog'
import { icon } from './icons'
import { letterPrint, encodePrint } from './print'
import './studio.css'

export interface StudioActions {
  passport:Passport
  photoPose():{altitude:number;lat:number;lon:number;aspect:number;source?:Source}
  photoReady():void
  beginPhoto():PhotoLens|undefined
  launchDrone():import('../core/drone').Flight
  showPhotoCar():void
  endPhoto():void
  exposeFrame():HTMLCanvasElement|undefined
  onPause():void
  onLighting(preset:HudState['preset']):void
}

const dials:Record<LensKey,string>={
  fov:'Lens',distance:'Distance',rise:'Aim',shift:'Pan',roll:'Roll',ev:'Exposure',aperture:'Blur',
  azimuth:'Azimuth',altitude:'Altitude',clouds:'Clouds',haze:'Haze',hours:'Stars',
}
const keys=Object.keys(dials) as LensKey[]
const controls=[
  ['grid','grid','Thirds grid'],['car','car','Show car'],['caption','caption','Location stamp'],
  ['reset','reset','Reset camera'],
] as const

export const studioMarkup=`<dialog class="rf-studio" aria-label="Photo mode">
  <div class="rf-film-area" tabindex="0" autofocus aria-label="Drag to orbit. Pinch or scroll to zoom. Tap to hide tools.">
    <div class="rf-thirds" hidden aria-hidden="true"></div>
  </div>
  <header>
    <div class="rf-film-bar">
      <button type="button" data-lens="exit" title="Exit photo mode" aria-label="Exit photo mode">${icon('close',19)}</button>
      <strong>Photo mode</strong>
    </div>
    <nav class="rf-film-bar" aria-label="Photo tools">
      <button type="button" data-lens="light" aria-label="Cycle lighting" title="Cycle lighting">${icon('night',19)}</button>
      <button type="button" data-lens="sky" aria-label="Sky controls" title="Sky controls" aria-pressed="false">
        ${icon('dusk',17)}<span>Sky</span>
      </button>
      ${controls.map(([key,glyph,label])=>`<button type="button" data-lens="${key}" aria-label="${label}" title="${label}" ${key==='reset'?'':`aria-pressed="${key==='car'}"`}>${icon(glyph,18)}</button>`).join('')}
    </nav>
  </header>
  ${shotGuide}
  ${flightPanel}
  <small role="status" data-film-hint>Drag to orbit. Pinch or scroll to zoom. Tap to hide tools.</small>
  <div class="rf-film-foot">
    <div class="rf-film-row">
      <div class="rf-film-dials">
        <div role="group" aria-label="Lens controls">
          ${keys.filter(k=>!(k in skyLimits)).map(k=>`<button type="button" data-dial="${k}">${dials[k]}</button>`).join('')}
        </div>
        <div role="group" aria-label="Sky controls" data-panel="sky" hidden>
          <button type="button" data-lens="place" aria-label="Place light on upper right third" title="Place light on upper right third">${icon('center',17)}<span>Place light</span></button>
          ${keys.filter(k=>k in skyLimits).map(k=>`<button type="button" data-dial="${k}">${dials[k]}</button>`).join('')}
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
    <span class="rf-print-info" role="status"><b data-rating></b><small data-print-size></small><em data-kept></em></span>
    <img alt="Captured photograph" draggable="false">
    <div>
      <button type="button" data-lens="back">${icon('reset',16)}Retake</button>
      <button type="button" data-lens="keep" title="Keep in local album">${icon('album',16)}<span>Keep</span></button>
      <a download>${icon('save',17)}Save PNG</a>
    </div>
  </section>
</dialog>`

interface Point {x:number;y:number}
const span=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y)
const hint='Drag to orbit. Pinch or scroll to zoom. Tap to hide tools.'

/** The native dialog owns all gestures, leaving the drive canvas, keys,
 * touch pedals and controller idle until the previous pause state returns. */
export function bindStudio(root:HTMLElement,actions:StudioActions,signal:AbortSignal,
  t:(s:string)=>string,state:()=>HudState|undefined,album:Album) {
  const dialog=root.querySelector<HTMLDialogElement>('.rf-studio')!
  const get=<T extends HTMLElement>(selector:string)=>dialog.querySelector<T>(selector)!
  const button=(key:string)=>get<HTMLButtonElement>(`[data-lens="${key}"]`)
  const area=get('.rf-film-area'),grid=get('.rf-thirds'),status=get('[data-film-hint]')
  const preview=get('.rf-print'),image=get<HTMLImageElement>('.rf-print img'),link=get<HTMLAnchorElement>('.rf-print a')
  const slider=get<HTMLInputElement>('input'),output=get<HTMLOutputElement>('output')
  const shutter=button('shutter'),promo=button('caption')
  const dialList=Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-dial]'))
  const pointers=new Map<number,Point>()
  let tap:Point|undefined
  const proof=(active:boolean)=>{
    dialog.classList.toggle('rf-proof',active)
    if(active){
      area.focus({preventScroll:true})
      if(flight.touched)flight.stop()
    }
  }
  let lens:PhotoLens|undefined
  let saved:Pick<PhotoLens,Exclude<LensKey,keyof typeof skyLimits>|'yaw'|'elevation'>
  let current:LensKey='fov'
  let caption=false
  let url=''
  let generation=0
  let lastLight=''
  let captured:{info:ShotInfo;png:Blob}|undefined
  const guide=bindGuide(dialog,actions,signal,t,state,()=>lens,()=>{status.textContent=''})
  const flight=bindFlight(dialog,actions,signal,()=>lens,t,()=>{
    labels()
    status.textContent=t(lens?.flight?'WASD move · Q/E altitude · Drag to aim':hint)
    status.classList.remove('rf-framing-tip')
    void status.offsetWidth
    status.classList.add('rf-framing-tip')
    area.focus({preventScroll:true})
    choose('fov')
  })
  const altLabels={distance:'Height',rise:'Pitch',shift:'Bearing'} as const
  function dialName(key:LensKey){
    return lens?.flight && key in altLabels ? altLabels[key as keyof typeof altLabels] : dials[key]
  }
  function labels(){
    for(const el of dialList)el.textContent=t(dialName(el.dataset.dial as LensKey))
  }
  const keep=button('keep')
  const label=keep.querySelector('span')!,receipt=get('[data-kept]')

  async function keepPhoto() {
    if(!captured || keep.disabled)return
    keep.disabled=true
    const ticket=generation,{info,png}=captured
    try {
      await image.decode()
      if(ticket!==generation || signal.aborted)return
      const small=document.createElement('canvas')
      const scale=Math.min(1,432/Math.max(info.width,info.height))
      small.width=Math.round(info.width*scale)
      small.height=Math.round(info.height*scale)
      const ctx=small.getContext('2d')!
      ctx.imageSmoothingQuality='high'
      ctx.drawImage(image,0,0,small.width,small.height)
      const thumb=await new Promise<Blob|null>(resolve=>small.toBlob(resolve,'image/jpeg',.86))
      if(!thumb)throw new Error('No thumbnail')
      const result=await album.keep(info,thumb,png)
      if(ticket!==generation || signal.aborted)return
      if(result==='unavailable')throw new Error('No album')
      if(result==='full') {
        receipt.textContent=t('Album full. Save PNG or free up space.')
        keep.disabled=false
        return
      }
      receipt.textContent=t(result==='session'?'Session only. Save PNG to keep a copy.':'In Travel book · Album')
      label.textContent=t('Kept')
    } catch {
      if(ticket!==generation || signal.aborted)return
      receipt.textContent=t('Album unavailable. Save PNG instead.')
      keep.disabled=false
    }
  }

  function clearPrint() {
    ++generation
    preview.hidden=true
    dialog.classList.remove('rf-review')
    image.removeAttribute('src')
    link.removeAttribute('href')
    if (url) URL.revokeObjectURL(url)
    url=''
    captured=undefined
    receipt.textContent=''
    keep.disabled=false
    label.textContent=t('Keep')
    shutter.disabled=false
    dialog.removeAttribute('aria-busy')
    get('.rf-air').inert=get('.rf-hovercraft').inert=false
  }
  function finish() {
    flight.stop()
    pointers.clear()
    tap=undefined
    proof(false)
    clearPrint()
    root.classList.remove('rf-shooting')
    if(lens && !signal.aborted) actions.endPhoto()
    lens=undefined
  }
  const openDialog=bindDrivingDialog(dialog,signal,actions.onPause,finish)
  signal.addEventListener('abort',finish,{once:true})

  function redraw() {
    if (!lens) return
    if(dialog.open && preview.hidden)guide.update()
    const v=lens.value(current)
    slider.value=String(v)
    output.value=current==='distance'?v.toFixed(1)+' m':current==='ev'?(v>0?'+':'')+v.toFixed(1)+' EV':
      current==='hours'?(v>0?'+':'')+v.toFixed(1)+' h':
      current==='aperture'||current==='clouds'||current==='haze'?Math.round(v)+'%':Number(v.toFixed(2))+'°'
    slider.setAttribute('aria-valuetext',output.value)
    button('car').setAttribute('aria-pressed',String(lens.showCar))
    promo.setAttribute('aria-pressed',String(caption))
  }
  function choose(key:LensKey) {
    current=key
    const sky=key in skyLimits
    button('sky').setAttribute('aria-pressed',String(sky))
    get('[data-panel=sky]').hidden=!sky
    get('[data-dial=fov]').parentElement!.hidden=sky
    for(const item of dialList) item.setAttribute('aria-pressed',String(item.dataset.dial===key))
    const [min,max,step]=lens?.limits(key)??lensLimits[key]
    slider.min=String(min)
    slider.max=String(max)
    slider.step=String(step)
    slider.setAttribute('aria-label',t(dialName(key)))
    redraw()
  }
  function adjust(by:number) {
    if(!lens) return
    lens.set(current,lens.value(current)+by*lens.limits(current)[2])
    redraw()
  }
  function lighting() {
    const preset=state()?.preset
    actions.onLighting(preset==='night'?'dusk':preset==='dusk'?'day':'night')
  }
  async function shoot() {
    if(!lens || shutter.disabled || !preview.hidden) return
    proof(false)
    const details=state()
    if(!details) return
    const ticket=++generation
    shutter.disabled=true
    get('.rf-air').inert=true
    get('.rf-hovercraft').inert=true
    flight.stop()
    if(lens.flight)lens.flight.paused=true
    status.classList.remove('rf-framing-tip')
    status.textContent=t('Developing photo…')
    dialog.setAttribute('aria-busy','true')
    try {
      // Let the progress indication reach the compositor before the
      // synchronous WebGL draw and transfer to a detached 2D canvas.
      await new Promise<void>(done=>{
        const timer=window.setTimeout(()=>{cancelAnimationFrame(frame);done()},96)
        const frame=requestAnimationFrame(()=>{clearTimeout(timer);window.setTimeout(done,0)})
      })
      if(ticket!==generation || !dialog.open || signal.aborted)return
      const shot=guide.snapshot()
      const print=actions.exposeFrame()
      if (!print) throw new Error('Capture unavailable')
      const {width,height}=print
      const dimensions=width+' × '+height
      letterPrint(print,details,caption,t,root.querySelector<HTMLImageElement>('.rf-google-credit img')!)
      const png=await encodePrint(print)
      if(ticket!==generation || !dialog.open || signal.aborted) return
      url=URL.createObjectURL(png)
      const created=Date.now()
      const {city,model,finish,weather,preset:light,wet}=details
      captured={png,info:{created,width,height,place:city.stop??city.id,model,finish,weather,light,wet,stars:shot?.stars??0}}
      link.download=`roadframe-${city.id}-${model}-${created}.png`
      link.href=image.src=url
      get('[data-rating]').textContent=guide.commit(shot)
      actions.photoReady()
      get('[data-print-size]').textContent=dimensions
      preview.hidden=false
      dialog.classList.add('rf-review')
      link.focus({preventScroll:true})
      status.textContent=''
    } catch {
      if(ticket===generation) status.textContent=t('Photo unavailable. Try again.')
    } finally {
      if(ticket===generation) {
        shutter.disabled=false
        dialog.removeAttribute('aria-busy')
        get('.rf-air').inert=get('.rf-hovercraft').inert=false
        if(lens?.flight)lens.flight.paused=!preview.hidden
      }
    }
  }
  function back() {
    if(lens?.flight)lens.flight.paused=false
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
  click('sky',()=>choose(current in skyLimits?'fov':'azimuth'))
  click('place',()=>{
    if(!lens)return
    lens.placeLight(actions.photoPose().aspect)
    choose('altitude')
  })
  click('more',()=>adjust(1))
  click('less',()=>adjust(-1))
  click('back',back)
  click('keep',()=>void keepPhoto())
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
    if(lens.flight){
      flight.stop()
      lens.fov=lens.flight.reset(0)
      lens.roll=lens.aperture=lens.ev=0
    } else Object.assign(lens,saved)
    lens.resetSky()
    lens.showCar=true
    actions.showPhotoCar()
    choose('fov')
  })
  area.addEventListener('pointerdown',e=>{
    if (status.classList.contains('rf-framing-tip')) status.textContent=''
    if (e.button!==0 || pointers.size>=2) return
    tap=pointers.size?undefined:{x:e.clientX,y:e.clientY}
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
    area.setPointerCapture(e.pointerId)
  },{signal})
  area.addEventListener('pointermove',e=>{
    const last=pointers.get(e.pointerId)
    if(!last || !lens) return
    const pos={x:e.clientX,y:e.clientY}
    if(tap&&span(tap,pos)>6)tap=undefined
    if (pointers.size===2) {
      const other=Array.from(pointers.values()).find(p=>p!==last)!
      const zoom=lens.flight?'fov':'distance'
      lens.set(zoom,lens.value(zoom)*span(last,other)/Math.max(1,span(pos,other)))
      choose(zoom)
    } else {
      const factor=274/Math.max(468,Math.min(1260,area.clientWidth))
      lens.orbit((last.x-pos.x)*factor,(pos.y-last.y)*factor*.68)
      guide.update()
    }
    pointers.set(e.pointerId,pos)
  },{signal})
  for (const type of ['pointerup','pointercancel','lostpointercapture'] as const)
    area.addEventListener(type,e=>{
      if(type==='pointerup'&&tap&&pointers.has(e.pointerId)&&span(tap,{x:e.clientX,y:e.clientY})<=6)
        proof(!dialog.classList.contains('rf-proof'))
      pointers.delete(e.pointerId)
      tap=undefined
    },{signal})
  area.addEventListener('wheel',e=>{
    if(!lens) return
    e.preventDefault()
    const zoom=lens.flight?'fov':'distance'
    lens.set(zoom,lens.value(zoom)*Math.exp(Math.min(1,Math.max(-1,e.deltaY*.00125))))
    choose(zoom)
  },{signal,passive:false})
  dialog.addEventListener('cancel',e=>{
    if (!preview.hidden) {e.preventDefault();back()}
    else if(dialog.classList.contains('rf-proof')){e.preventDefault();proof(false)}
  },{signal})
  dialog.addEventListener('keydown',e=>{
    if (!lens || e.ctrlKey || e.altKey || e.metaKey) return
    if(e.code==='KeyK') {e.preventDefault();dialog.close();return}
    if(!preview.hidden || shutter.disabled) return
    if(flight.key(e)){e.preventDefault();return}
    if(e.code==='KeyH'){e.preventDefault();if(!e.repeat)proof(!dialog.classList.contains('rf-proof'));return}
    if(e.code==='KeyT') {e.preventDefault();lighting();return}
    if(e.code==='Enter' && !(e.target instanceof HTMLButtonElement)) {e.preventDefault();void shoot();return}
    if (e.target===slider || !e.code.startsWith('Arrow')) return
    e.preventDefault()
    lens.orbit(e.code==='ArrowLeft'?-4:e.code==='ArrowRight'?4:0,e.code==='ArrowDown'?-2:e.code==='ArrowUp'?2:0)
    guide.update()
  },{signal})
  function update() {
    if(lens && preview.hidden){
      if(lens.flight){
        flight.update()
        if(current in altLabels)redraw()
      }else guide.update()
    }
    const preset=state()?.preset
    if(preset && preset!==lastLight) {
      button('light').innerHTML=icon(preset,19)
      lastLight=preset
      get('[data-dial=hours]').hidden=preset!=='night'
      if(current==='hours'&&preset!=='night')choose('azimuth')
      else if(lens)redraw()
    }
  }
  return {
    get open() {return dialog.open},
    update,
    arm:guide.arm,
    openLens(paused:boolean) {
      if(dialog.open) return
      lens=actions.beginPhoto()
      if(!lens) return
      saved={yaw:lens.yaw,elevation:lens.elevation,fov:lens.fov,distance:lens.distance,
        rise:lens.rise,shift:lens.shift,ev:0,roll:0,aperture:0}
      const details=state()
      get('[data-dial=aperture]').hidden=!details?.cinematic || details.quality==='fast'
      flight.mode()
      labels()
      status.textContent=guide.begin()?'':t(hint)
      status.classList.add('rf-framing-tip')
      update()
      choose('fov')
      root.classList.add('rf-shooting')
      openDialog(paused)
    },
  }
}
