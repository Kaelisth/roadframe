import { departureByName } from '../core/cities'
import type { PhotoLens } from '../core/photo'
import { Viewfinder, compositions, type Evaluation } from '../game/assignments'
import { flareCost } from '../game/portfolio'
import type { HudState } from './hud'
import type { StudioActions } from './studio'
import { icon } from './icons'

export const stars=(n:number)=>'★'.repeat(n)+'☆'.repeat(3-n)
export const shotGuide=`<aside class="rf-shot-guide" hidden>
  <button type="button" data-lens="guide" aria-expanded="false" aria-controls="rf-challenge">
    ${icon('star',15)}<span>Photo challenge</span><b></b>
  </button>
  <div id="rf-challenge" hidden>
    <div data-subject></div>
    <div data-light></div>
    <div data-style></div>
    <button type="button" data-lens="bearing">${icon('center')}<span>Face subject</span></button>
    <small data-aim></small>
  </div>
</aside>
<div class="rf-shot-pin" hidden aria-hidden="true"></div>`

function guidance(s:Evaluation,t:(text:string)=>string) {
  if(!s.near) {
    const start=departureByName(s.task.start)!
    return t('Start here')+' · '+t(start.district)+' · '+Math.ceil(s.range)+' m'
  }
  if(s.hidden)return t('Wait for the fog to lift')
  if(!s.sharp)return t('Reduce blur to 50% or less')
  if(s.framed)return t(s.stars===3?'Ready to shoot':'In frame')
  if(s.x<.15 || s.x>.85) return (s.pan>=0?'→ ':'← ')+Math.ceil(Math.abs(s.pan))+'°'
  return t('Aim')+(s.y<.11?' ↑':' ↓')
}

/** Guide coordinates are derived from the print lens. The reticle, hints,
 * score and menus live exclusively in the DOM, outside the saved image. */
export function bindGuide(dialog:HTMLDialogElement,actions:StudioActions,signal:AbortSignal,
    t:(s:string)=>string,state:()=>HudState|undefined,getLens:()=>PhotoLens|undefined,onToggle:()=>void) {
  const find=(s:string)=>dialog.querySelector<HTMLElement>(s)!
  const panel=find('.rf-shot-guide'),guide=find('[data-lens=guide]'),details=find('#rf-challenge')
  const pin=find('.rf-shot-pin'),subject=find('[data-subject]'),style=find('[data-style]')
  const title=guide.querySelector('span')!,score=guide.querySelector('b')!
  const light=find('[data-light]'),aim=find('[data-aim]'),face=find('[data-lens=bearing]')
  const finder=new Viewfinder()
  const book=actions.passport.portfolio
  let armed:string|undefined
  let enabled=false
  function inspect() {
    const s=state(),lens=getLens()
    if(!s || !lens || lens.flight || s.mode==='mock')return
    const pose=actions.photoPose()
    if(!pose.source || pose.source==='mock') return
    const result=finder.inspect(s.city.id,pose.lon,pose.lat,pose.altitude,s.preset,s.weather,pose.aspect,lens)
    if(result)return {...result,source:pose.source}
  }
  function update() {
    const s=inspect()
    pin.hidden=true
    panel.hidden=!s
    if(!s)return
    const task=s.task
    guide.setAttribute('aria-expanded',String(enabled))
    details.hidden=!enabled
    const is=enabled?stars(s.stars):''
    if(is!==score.textContent)score.textContent=is
    title.textContent=t(enabled?task.title:'Photo challenge')
    if(!enabled)return
    subject.textContent=t(task.subject)
    style.textContent=t(compositions[task.style])
    light.textContent=t(task.light[0].toUpperCase()+task.light.slice(1))
    subject.classList.toggle('earned',s.framed)
    style.classList.toggle('earned',s.styled)
    light.classList.toggle('earned',s.lit)
    aim.textContent=guidance(s,t)
    face.hidden=!s.near || s.hidden
    if(s.near && s.x>.015 && s.x<.985 && s.y>.018 && s.y<.982) {
      pin.hidden=false
      pin.classList.toggle('rf-aligned',s.framed)
      pin.style.left=s.x*100+'%'
      pin.style.top=s.y*100+'%'
    }
  }
  guide.addEventListener('click',()=>{
    enabled=!enabled
    armed=undefined
    onToggle()
    update()
  },{signal})
  face.addEventListener('click',()=>{
    const lens=getLens()
    if(!lens)return
    // A bearing is an accessibility aid for orbiting, including very
    // narrow screens. The photographer still controls tilt and framing.
    for(let i=0;i<5;i++) {
      const shot=inspect()
      if(!shot || !shot.near || !Number.isFinite(shot.pan))break
      lens.orbit(shot.pan,0)
    }
    update()
  },{signal})
  return {
    update,
    arm(id:string){armed=id},
    begin() {enabled=!!armed && armed===state()?.city.id;update();return enabled},
    snapshot() {return enabled?inspect():undefined},
    commit(shot:ReturnType<typeof inspect>) {
      if(!shot) return ''
      const before=book.stars
      const gained=book.record(shot.task.id,shot.stars,shot.source)
      const reward=before<flareCost && book.stars>=flareCost?t('Unlocked')+' '+t('Flare'):''
      return [stars(shot.stars),gained?'+'+gained:'',reward||t(shot.task.title)].filter(Boolean).join('  ')
    }
  }
}
