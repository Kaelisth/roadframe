import { DEPARTURES, type Destination } from '../core/cities'
import { type Passport, goals, rewards, totalStamps, type Reward } from '../game/passport'
import type { LightingPreset } from '../visuals/atmosphere'
import { finishes } from '../vehicle/coupe'
import { icon } from './icons'
import { bindDrivingDialog } from './drivingDialog'
import './journal.css'

const photos=import.meta.glob<string>('../data/postcards/*.jpg',{eager:true,query:'?url',import:'default'})
const postcards:Record<string,LightingPreset>={
  tokyo:'night',gate:'dusk',fuji:'day',
  'new-york':'dusk',brooklyn:'day','tokyo-tower':'night',
  paris:'dusk','san-francisco':'day',eiffel:'dusk',
  bixby:'day',iroha:'day',monument:'dusk',
}
const paints=Object.keys(rewards) as Reward[]
const places=Object.keys(postcards).map(id=>DEPARTURES.find(d=>d.id===id)!)

export const journalMarkup=`<dialog class="rf-journal" aria-labelledby="rf-log-title">
  <header class="rf-panel-title">
    ${icon('book',21)}<h2 id="rf-log-title">Travel book</h2>
    <span data-odometer></span>
    <button type="button" data-close-journal aria-label="Close travel book" autofocus>${icon('close',18)}</button>
  </header>
  <div class="rf-log-scroller">
    <div class="rf-log-totals">
      <div><b data-tally></b><small>stamps</small></div>
      <div class="rf-log-legend">
        <span>${icon('road')}Mileage</span>
        <span class="rf-log-photo">${icon('aperture')}Take photo</span>
        <span>${icon('flag')}Finish a drive</span>
      </div>
    </div>
    <div class="rf-log-places">
      ${places.map(place=>`<button type="button" class="rf-postcard" data-place="${place.id}">
        <img alt="" loading="lazy" decoding="async" width="512" height="290">
        <span class="rf-log-badges">
          <span>${icon(postcards[place.id],14)}<b>${place.city}</b></span>
          <small hidden>${icon('pin',12)}Here</small>
        </span>
        <span class="rf-log-caption">
          <strong>${place.district}</strong>
          <span class="rf-log-row">
            <span data-mark="road">${icon('road',14)}<b></b></span>
            <span data-mark="photo" class="rf-log-photo">${icon('aperture',15)}</span>
            <span data-mark="trip">${icon('flag',15)}</span>
            ${icon('forward',17)}
          </span>
        </span>
        <span class="rf-log-meter"></span>
      </button>`).join('')}
    </div>
    <div class="rf-log-rewards">
      <small>Special paint</small>
      ${paints.map(key=>`<span data-reward="${key}">
        <i style="--body:${finishes[key]}"></i><span>${key[0].toUpperCase()+key.slice(1)}</span>
        <b>${rewards[key]}</b>${icon('check',16)}
      </span>`).join('')}
    </div>
  </div>
  <footer>
    <span data-log-hint></span>
    <label><input type="checkbox" name="postcard-light" checked>Match lighting</label>
  </footer>
</dialog>`

interface Actions {
  passport:Passport
  onPause():void
  onTeleport(place:Destination):void
  onLighting(preset:LightingPreset):void
  onSource(mode:'atlas'):void
}

/** Actual frames from the game. Images are requested only on first open.
 * Choosing a picture starts a new drive but never changes car or weather. */
export function bindJournal(root:HTMLElement,actions:Actions,signal:AbortSignal,t:(s:string)=>string) {
  const book=actions.passport
  const dialog=root.querySelector<HTMLDialogElement>('.rf-journal')!
  const open=bindDrivingDialog(dialog,signal,actions.onPause)
  const find=<E extends HTMLElement=HTMLElement>(s:string)=>dialog.querySelector<E>(s)!
  const tally=root.querySelector<HTMLElement>('[data-stamp-total]')!
  const match=find<HTMLInputElement>('[name=postcard-light]')
  let grid=false
  for(const place of places) {
    const button=find<HTMLButtonElement>(`[data-place="${place.id}"]`)
    button.addEventListener('click',()=>{
      dialog.close()
      if(grid) actions.onSource('atlas')
      if(match.checked) actions.onLighting(postcards[place.id])
      actions.onTeleport(place)
    },{signal})
  }
  find('[data-close-journal]').addEventListener('click',()=>dialog.close(),{signal})
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog) return
    const rect=dialog.getBoundingClientRect()
    if (e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom) dialog.close()
  },{signal})
  function refresh(id:string) {
    find('[data-tally]').textContent=`${book.count} / ${totalStamps}`
    find('[data-odometer]').textContent=book.distance<1000?`${Math.floor(book.distance)} m`:`${(book.distance/1000).toFixed(2)} km`
    find('[data-log-hint]').textContent=t(grid?'Choose a place to drive on offline streets.':'Choose a picture to depart.')
    for(const site of places) {
      const {metres,photo,trip}=book.page(site.id)!
      const goal=goals[site.id]
      const here=site.id===id
      const button=find<HTMLButtonElement>(`[data-place="${site.id}"]`)
      const img=button.querySelector('img')!
      if(!img.hasAttribute('src')) img.src=photos[`../data/postcards/${site.id}.jpg`]
      const distance=`${Math.min(goal,Math.floor(metres))} / ${goal} m`
      button.setAttribute('aria-label',[t(site.city),t(site.district),distance,photo?t('Photo collected'):'',trip?t('Drive completed'):''].filter(Boolean).join(' · '))
      button.setAttribute('aria-current',String(here))
      button.querySelector<HTMLElement>('.rf-log-badges small')!.hidden=!here
      button.querySelector<HTMLElement>('.rf-log-meter')!.style.transform=`scaleX(${Math.min(1,metres/goal)})`
      button.querySelector('[data-mark=road] b')!.textContent=distance
      for(const [key,has] of Object.entries({road:metres>=goal,photo,trip})) {
        button.querySelector(`[data-mark="${key}"]`)!.classList.toggle('earned',has)
      }
    }
    for(const key of paints) find(`[data-reward="${key}"]`).classList.toggle('earned',book.canUse(key))
  }
  return {
    get open(){return dialog.open},
    toggle(paused:boolean,id:string,mock:boolean) {
      if(dialog.open) { dialog.close();return }
      grid=mock
      refresh(id)
      open(paused)
    },
    update(silent:boolean,notify:(message:string)=>void) {
      const total=`${book.count}/${totalStamps}`
      if(tally.textContent!==total) tally.textContent=total
      if(silent) return
      const a=book.takeAward()
      if(!a) return
      const title=t(places.find(place=>place.id===a.id)!.district)
      const name=t(a.kind==='road'?'Mileage':a.kind==='photo'?'Photo collected':'Drive completed')
      const unlock=a.finish?` · ${t('Unlocked')} ${t(a.finish[0].toUpperCase()+a.finish.slice(1))}`:''
      notify(`${title} · ${name} +1${unlock}`)
    },
  }
}
