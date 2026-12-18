import {score as racePoints,cobaltCost,maximum,trophyLevels} from '../game/cup'
import { albumMarkup, bindAlbum } from './album'
import type { Album } from '../game/album'
import { flareCost } from '../game/portfolio'
import { assignments, compositions } from '../game/assignments'
import { stars } from './shotGuide'
import type { DriveSettingsActions } from './driveSettings'
import { departureByName, DEPARTURES, type Destination } from '../core/cities'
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
  monaco:'day',bixby:'day',iroha:'day',monument:'dusk',furka:'day',atlantic:'dusk',
}
const paints=Object.keys(rewards) as Reward[]
const places=Object.keys(postcards).map(id=>DEPARTURES.find(d=>d.id===id)!)

export const journalMarkup=`<dialog class="rf-journal" aria-labelledby="rf-log-title">
  <header class="rf-panel-title">
    ${icon('book',21)}<h2 id="rf-log-title">Travel book</h2>
    <span data-odometer></span>
    <button type="button" data-close-journal aria-label="Close travel book" autofocus>${icon('close',18)}</button>
  </header>
  <nav class="rf-pages" aria-label="Travel book">
    <button type="button" data-page="stamps" aria-pressed="true">${icon('book')}Departures</button>
    <button type="button" data-page="standings" aria-pressed="false">${icon('cup')}Road Cup</button>
    <button type="button" data-page="shots" aria-pressed="false">${icon('star')}Shot list</button>
    <button type="button" data-page="album" aria-pressed="false">${icon('album')}Album</button>
  </nav>
  <div class="rf-log-scroller">
    <section class="rf-stamps">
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
    </section>
    <section class="rf-standings" hidden>
      <div class="rf-log-totals">
        <div>${icon('cup',18)}<b data-season></b><small>pts</small></div>
        <div class="rf-log-rewards">
          <span data-reward="cobalt"><i></i><span>Cobalt</span><b>${cobaltCost}</b>${icon('check',16)}</span>
        </div>
      </div>
      <div class="rf-trophy-case">${trophyLevels.map((level,i)=>
        `<span data-level="${level}">${icon('cup',17)}<b>${['I','II','III','IV'][i]}</b>${level}</span>`).join('')}</div>
      <div class="rf-fixtures">
        ${places.map((site,i)=>`<button type="button" data-event="${site.id}">
          <img alt="" width="98" height="54" decoding="async">
          <b>${String(i+1).padStart(2,'0')}</b>
          <div><strong>${site.district}</strong><small></small></div>
          <span></span>${icon('forward',14)}
        </button>`).join('')}
      </div>
    </section>
    <section class="rf-assignments" hidden>
      <div class="rf-log-totals">
        <div><b data-points></b><small>stars</small></div>
        <div class="rf-log-rewards">
          <span data-reward="flare"><i></i><span>Flare</span><b>${flareCost}★</b>${icon('check',16)}</span>
        </div>
      </div>
      <div class="rf-log-places">
        ${assignments.map(task=>`<button type="button" class="rf-postcard" data-shot="${task.id}">
          <img alt="" loading="lazy" decoding="async" width="512" height="290">
          <span class="rf-log-badges">
            <span>${icon(task.light,14)}<b>${departureByName(task.start)!.district}</b></span>
            <span data-stars></span>
          </span>
          <span class="rf-log-caption">
            <strong>${task.title}</strong>
            <span class="rf-log-row">${compositions[task.style]}${icon('forward',17)}</span>
          </span>
        </button>`).join('')}
      </div>
    </section>
    ${albumMarkup}
  </div>
  <footer>
    <span data-log-hint></span>
    <label><input type="checkbox" name="postcard-light" checked>Match lighting</label>
  </footer>
</dialog>`

interface Actions extends Pick<DriveSettingsActions,'onModel'|'onFinish'|'onWeather'> {
  onWetness():void
  passport:Passport
  onPause():void
  onTeleport(place:Destination):void
  onLighting(preset:LightingPreset):void
  onSource(mode:'atlas'):void
}

/** Actual frames from the game. Images are requested only on first open.
 * Revisit also restores the saved light, car, paint, weather and road. */
export function bindJournal(root:HTMLElement,actions:Actions,signal:AbortSignal,t:(s:string)=>string,
    album:Album,requestPhoto:(id:string)=>void,requestCup:()=>void) {
  const book=actions.passport
  const dialog=root.querySelector<HTMLDialogElement>('.rf-journal')!
  const find=<E extends HTMLElement=HTMLElement>(s:string)=>dialog.querySelector<E>(s)!
  const tally=root.querySelector<HTMLElement>('[data-stamp-total]')!
  const match=find<HTMLInputElement>('[name=postcard-light]')
  let grid=false
  const gallery=bindAlbum(dialog,album,signal,t,(site,item)=>{
    dialog.close()
    if(grid)actions.onSource('atlas')
    actions.onLighting(item.light)
    actions.onWeather(item.weather)
    if((item.weather==='rain')!==item.wet)actions.onWetness()
    actions.onModel(item.model)
    if(book.canUse(item.finish))actions.onFinish(item.finish)
    actions.onTeleport(site)
  })
  const open=bindDrivingDialog(dialog,signal,actions.onPause,gallery.reset)
  const score=book.portfolio
  const tabs=Array.from(dialog.querySelectorAll<HTMLButtonElement>('[data-page]'))
  function show(page:string) {
    for(const tab of tabs)tab.setAttribute('aria-pressed',String(tab.dataset.page===page))
    find('.rf-stamps').hidden=page!=='stamps'
    find('.rf-standings').hidden=page!=='standings'
    if(page==='standings'){
      find('[data-season]').textContent=book.cup.total+' / '+maximum
      find('[data-reward=cobalt]').classList.toggle('earned',book.canUse('cobalt'))
      for(const level of trophyLevels){
        find(`[data-level="${level}"]`).classList.toggle('earned',book.cup.total>=level)
      }
      for(const site of places){
        const item=find(`[data-event="${site.id}"]`)
        const best=book.cup.best(site.id)
        const img=item.querySelector('img')!
        if(!img.hasAttribute('src'))img.src=photos[`../data/postcards/${site.id}.jpg`]
        item.querySelector('small')!.textContent=best?t(best.division==='club'?'Club class':'Pro')+' · P'+best.place:t(site.city)
        item.querySelector('span')!.textContent=best?racePoints(best)+' '+t('pts'):'–'
        item.classList.toggle('won',best?.place===1)
      }
    }
    find('.rf-assignments').hidden=page!=='shots'
    find('.rf-album').hidden=page!=='album'
    find('footer label').hidden=page==='album'
    find('.rf-log-scroller').scrollTop=0
    if(page==='album')void gallery.show()
    else gallery.reset()
    if(page==='shots'){
      find('[data-points]').textContent=score.stars+' / '+assignments.length*3
      find('[data-reward=flare]').classList.toggle('earned',book.canUse('flare'))
      for(const task of assignments){
        const tile=find(`[data-shot="${task.id}"]`)
        const img=tile.querySelector('img')!
        if(!img.hasAttribute('src'))img.src=photos[`../data/postcards/shot-${task.id}.jpg`]??
          photos[`../data/postcards/${task.id}.jpg`]
        const n=score.best(task.id)
        tile.querySelector('[data-stars]')!.textContent=stars(n)
        tile.setAttribute('aria-label',[t(task.title),t(task.subject),t(task.light),t(compositions[task.style]),n+'/3'].join(' · '))
      }
    }
    find('[data-log-hint]').textContent=t(page==='shots'?'Pick a scene. Open Photo mode to line up your shot.':
      page==='standings'?'Choose a region. Open City drives (J) to race.':
      page==='album'?'Download your favorites before clearing site data.':
      grid?'Choose a place to drive on offline streets.':'Choose a picture to depart.')
  }
  for(const tab of tabs)tab.addEventListener('click',()=>show(tab.dataset.page!),{signal})
  for(const task of assignments) {
    find(`[data-shot="${task.id}"]`).addEventListener('click',()=>{
      dialog.close()
      if(grid)actions.onSource('atlas')
      if(match.checked)actions.onLighting(task.light)
      actions.onTeleport(departureByName(task.start)!)
      requestPhoto(task.id)
    },{signal})
  }
  for(const place of places) {
    find(`[data-event="${place.id}"]`).addEventListener('click',()=>{
      dialog.close()
      if(grid)actions.onSource('atlas')
      if(match.checked)actions.onLighting(postcards[place.id])
      actions.onTeleport(place)
      requestCup()
    },{signal})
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
    show('stamps')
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
