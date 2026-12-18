import {flightKeys} from '../core/drone'
import type {PhotoLens} from '../core/photo'
import {icon} from './icons'
import type {StudioActions} from './studio'
import './flight.css'

export const flightPanel=`
  <aside class="rf-air" aria-label="Drone camera">
    <button data-lens="fly" aria-keyshortcuts="N" aria-label="Toggle drone (N)" title="Toggle drone (N)" type="button" aria-pressed="false">
      ${icon('drone',18)}<span>Drone</span><kbd>N</kbd>
    </button>
    <div class="rf-air-strip" hidden>
      <div class="rf-flight-readout">
        <span><i>ΔH</i><b data-air-h></b>m</span>
        <span><i>R</i><b data-air-r></b>m</span>
        <span><i>V</i><b data-air-v></b>m/s</span>
        <strong data-air-az></strong>
      </div>
      <div class="rf-air-follow">
        <button type="button" data-lens="angle" title="Next aerial view (X)" aria-label="Next aerial view (X)">${icon('scenes',17)}<span>View</span><kbd>X</kbd></button>
        <button type="button" data-lens="lock" title="Track subject (F)" aria-label="Track subject (F)" aria-pressed="false">${icon('center',17)}<span>Track</span><kbd>F</kbd></button>
        <button type="button" data-lens="circle" title="Circle subject (O)" aria-label="Circle subject (O)" aria-pressed="false">${icon('orbit',17)}<span>Orbit</span><kbd>O</kbd></button>
      </div>
    </div>
  </aside>
  <div class="rf-hovercraft" hidden>
    <div class="rf-stick" aria-label="Move camera"><b></b></div>
    <div class="rf-lift">
      <button type="button" data-lens="ascend" title="Ascend (E)" aria-label="Ascend (E)">${icon('up',21)}</button>
      <button type="button" data-lens="descend" title="Descend (Q)" aria-label="Descend (Q)">${icon('down',21)}</button>
    </div>
    <small role="status" hidden></small>
    <i class="rf-air-reticle"></i>
  </div>`

export function bindFlight(dialog:HTMLDialogElement,actions:StudioActions,signal:AbortSignal,
  lens:()=>PhotoLens|undefined,t:(key:string)=>string,refresh:()=>void){
  const get=(s:string)=>dialog.querySelector<HTMLElement>(s)!
  const controls=get('.rf-air-strip'),controller=get('.rf-hovercraft'),stick=get('.rf-stick'),knob=get('.rf-stick b')
  const info=get('.rf-hovercraft small')
  const button=(name:string)=>get(`[data-lens="${name}"]`)
  const h=get('[data-air-h]'),r=get('[data-air-r]'),v=get('[data-air-v]'),az=get('[data-air-az]')
  const toggle=button('fly'),lock=button('lock'),circle=button('circle'),scene=button('angle')
  let pointer:number|undefined,lifting:number|undefined
  const text=(el:HTMLElement,s:string)=>{if(el.textContent!==s)el.textContent=s}
  const press=(el:HTMLElement,on:boolean)=>{
    if(el.getAttribute('aria-pressed')!==String(on))el.setAttribute('aria-pressed',String(on))
  }
  function update(){
    const f=lens()?.flight
    if(!f)return
    text(h,f.altitude.toFixed(0))
    text(r,f.range.toFixed(0))
    text(v,f.speed.toFixed(1))
    text(az,String(Math.round(f.yaw)%360).padStart(3,'0')+'°')
    const warning=f.guarded?t('Roof clearance'):f.limited?t('Range limit'):''
    text(info,warning)
    info.hidden=!warning
    press(circle,f.orbiting)
    press(lock,f.tracking)
  }
  function stop(){
    pointer=lifting=undefined
    knob.style.transform=''
    lens()?.flight?.stop()
  }
  function fly(){
    const camera=lens()
    if(!camera)return
    stop()
    camera.fly(camera.flight?undefined:actions.launchDrone())
    mode()
    refresh()
  }
  function mode(){
    const active=!!lens()?.flight
    press(toggle,active)
    controls.hidden=controller.hidden=!active
    dialog.classList.toggle('rf-inflight',active)
    text(toggle.querySelector('span')!,t(active?'Land':'Drone'))
    update()
  }
  function next(){
    const camera=lens()
    if(!camera?.flight)return
    stop()
    camera.fov=camera.flight.next()
    camera.roll=0
    refresh()
  }
  toggle.addEventListener('click',fly,{signal})
  scene.addEventListener('click',next,{signal})
  circle.addEventListener('click',()=>{lens()?.flight?.circle();update()},{signal})
  lock.addEventListener('click',()=>{lens()?.flight?.target();update()},{signal})
  function drag(e:PointerEvent){
    const f=lens()?.flight
    if(!f||e.pointerId!==pointer)return
    const rect=stick.getBoundingClientRect(),range=rect.width*.345
    const x=e.clientX-rect.left-rect.width/2,y=e.clientY-rect.top-rect.height/2
    const len=Math.max(Math.hypot(x,y),range)
    f.stick(x/len,-y/len)
    knob.style.transform=`translate(${x/len*range}px,${y/len*range}px)`
  }
  stick.addEventListener('pointerdown',e=>{
    if(pointer!==undefined||e.button!==0)return
    e.preventDefault()
    pointer=e.pointerId
    stick.setPointerCapture(pointer)
    drag(e)
  },{signal})
  stick.addEventListener('pointermove',drag,{signal})
  for(const [el,sign] of [[button('ascend'),1],[button('descend'),-1]] as const){
    el.addEventListener('pointerdown',e=>{
      if(lifting!==undefined||e.button!==0)return
      e.preventDefault()
      lifting=e.pointerId
      el.setPointerCapture(lifting)
      lens()?.flight?.vertical(sign)
    },{signal})
    el.addEventListener('click',e=>{
      const f=lens()?.flight
      if(f&&e.detail===0)f.set('distance',f.dial('distance')+10*sign)
    },{signal})
  }
  for(const event of ['pointerup','pointercancel','lostpointercapture'] as const)
    controller.addEventListener(event,e=>{
      if(e.pointerId===pointer){
        pointer=undefined
        knob.style.transform=''
        lens()?.flight?.stick(0,0)
      }
      if(e.pointerId===lifting){
        lifting=undefined
        lens()?.flight?.vertical(0)
      }
    },{signal})
  window.addEventListener('keyup',e=>{lens()?.flight?.held.delete(e.code)},{signal})
  window.addEventListener('blur',stop,{signal})
  document.addEventListener('visibilitychange',stop,{signal})
  return {
    update,mode,stop,
    get touched(){return pointer!==undefined || lifting!==undefined},
    key(e:KeyboardEvent){
      if(e.code==='KeyN'){
        if(!e.repeat)fly()
        return true
      }
      const f=lens()?.flight
      if(!f)return false
      if(e.code==='KeyO'){if(!e.repeat)f.circle();return true}
      if(e.code==='KeyF'){if(!e.repeat)f.target();return true}
      if(e.code==='KeyX'){if(!e.repeat)next();return true}
      if(e.target instanceof HTMLInputElement && e.code.startsWith('Arrow'))return false
      if(flightKeys.some(k=>k===e.code)){
        f.held.add(e.code)
        return !e.code.startsWith('Shift')
      }
      return false
    },
  }
}
