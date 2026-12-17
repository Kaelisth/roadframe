import { departureByName, type Destination } from '../core/cities'
import { albumCapacity, albumSpace, type Album, type Slide } from '../game/album'
import { garage } from '../vehicle/garage'
import { finishes } from '../vehicle/coupe'
import { icon } from './icons'
import { stars } from './shotGuide'

export const albumMarkup=`<section class="rf-album" hidden>
  <div class="rf-album-top"><b data-usage></b><span data-session></span></div>
  <p data-album-message role="status"></p>
  <div class="rf-log-places" data-collection></div>
  <div class="rf-lightbox" hidden>
    <img draggable="false" alt="Captured photograph">
    <span data-details></span>
    <div data-album-actions>
      <button type="button" data-album-back>${icon('album')}Album</button>
      <button type="button" data-revisit>${icon('road')}Revisit start</button>
      <button type="button" data-remove>${icon('trash')}Delete</button>
      <a download>${icon('save')}Save PNG</a>
    </div>
    <div data-delete-check hidden>
      <strong>Delete this photo?</strong>
      <button type="button" data-cancel-delete>Cancel</button>
      <button type="button" data-confirm-delete>${icon('trash')}Delete</button>
    </div>
  </div>
</section>`

/** Every view owns its own URL leases, including the print preview.
 * Ignore slow reads if the dialog has changed or a newer photo is open. */
export function bindAlbum(dialog:HTMLDialogElement,album:Album,signal:AbortSignal,
  t:(s:string)=>string,revisit:(dest:Destination,slide:Slide)=>void) {
  const root=dialog.querySelector<HTMLElement>('.rf-album')!
  const find=<T extends HTMLElement=HTMLElement>(selector:string)=>root.querySelector<T>(selector)!
  const shelf=find('[data-collection]'),note=find('[data-album-message]'),box=find('.rf-lightbox')
  const confirm=find('[data-delete-check]'),actions=find('[data-album-actions]')
  const back=find('[data-album-back]'),cancel=find('[data-cancel-delete]'),ride=find('[data-revisit]')
  const remove=find('[data-remove]'),erase=find<HTMLButtonElement>('[data-confirm-delete]')
  const download=find<HTMLAnchorElement>('.rf-lightbox a'),image=find<HTMLImageElement>('.rf-lightbox img')
  const urls:string[]=[]
  const buttons=new Map<HTMLButtonElement,Slide>()
  const name=(s:Slide)=>t(departureByName(s.place)?.district??'Custom location')
  let current:Slide|undefined
  let generation=0
  let opener:HTMLButtonElement|undefined
  const lease=(blob:Blob)=>{
    const url=URL.createObjectURL(blob)
    urls.push(url)
    return url
  }
  function reset() {
    generation++
    buttons.clear()
    shelf.replaceChildren()
    shelf.hidden=false
    for(const url of urls)URL.revokeObjectURL(url)
    urls.length=0
    box.hidden=true
    confirm.hidden=true
    actions.hidden=false
    erase.disabled=false
    download.removeAttribute('href')
    image.removeAttribute('src')
    note.textContent=''
    current=undefined
    opener=undefined
  }
  function fail(ticket:number) {
    if(ticket===generation)note.textContent=t('Album unavailable. Try again.')
  }
  async function show() {
    reset()
    const ticket=generation
    find('[data-usage]').textContent=''
    find('[data-session]').textContent=''
    try {
      const rows=await album.list()
      if(ticket!==generation)return
      const bytes=rows.reduce((total,s)=>total+s.bytes,0)
      find('[data-usage]').textContent=`${rows.length} / ${albumCapacity}  ·  ${(bytes/1048576).toFixed(1)} / ${albumSpace/1048576} MiB`
      find('[data-session]').textContent=t(album.volatile?'This session only':'This browser only')
      if(!rows.length) note.textContent=t('Take a photo and choose Keep to add it here.')
      for(const item of rows) {
        const el=document.createElement('button')
        el.type='button'
        el.className='rf-postcard'
        el.innerHTML=`<img alt="" loading="lazy" decoding="async">
          <span class="rf-log-badges"><b></b></span>
          <span class="rf-log-caption"><strong></strong><span class="rf-log-row"><span></span>${icon('forward',16)}</span></span>`
        el.querySelector('img')!.src=lease(item.thumb)
        el.querySelector('strong')!.textContent=name(item)
        const rated=Number.isInteger(item.stars) && item.stars>0 && item.stars<=3
        el.querySelector('b')!.textContent=rated?stars(item.stars):'PNG'
        const date=new Date(item.created)
        el.querySelector('.rf-log-row span')!.textContent=date.toLocaleDateString(document.documentElement.lang)
        shelf.append(el)
        buttons.set(el,item)
      }
    } catch {fail(ticket)}
  }
  async function inspect(item:Slide,el:HTMLButtonElement) {
    const ticket=++generation
    try {
      const png=await album.print(item.id)
      if(ticket!==generation)return
      if(!png){fail(ticket);return}
      const model=Object.hasOwn(garage,item.model)?garage[item.model].name:''
      const listed=!!model && Object.hasOwn(finishes,item.finish) &&
        ['day','dusk','night'].includes(item.light) && ['clear','fog','rain'].includes(item.weather)
      ride.hidden=!departureByName(item.place) || !listed
      current=item
      opener=el
      download.download=`roadframe-${item.created}.png`
      download.href=image.src=lease(png)
      find('[data-details]').textContent=[name(item),model,listed?t(item.finish):'',listed?t(item.light):'',
        item.width+' × '+item.height].filter(Boolean).join(' · ')
      shelf.hidden=true
      note.textContent=''
      box.hidden=false
      back.focus({preventScroll:true})
      dialog.querySelector('.rf-log-scroller')!.scrollTop=0
    } catch {fail(ticket)}
  }
  function closeShot() {
    if(!current)return
    generation++
    box.hidden=true
    shelf.hidden=false
    image.removeAttribute('src')
    download.removeAttribute('href')
    URL.revokeObjectURL(urls.pop()!)
    opener?.focus()
    current=undefined
  }
  function ask(on:boolean) {
    confirm.hidden=!on
    actions.hidden=on
    if(on)cancel.focus()
    else remove.focus()
  }
  function returnToList() { if(confirm.hidden)closeShot();else ask(false) }
  shelf.addEventListener('click',e=>{
    const button=e.target instanceof Element?e.target.closest('button'):null
    const item=button && buttons.get(button)
    if(item && !current)void inspect(item,button)
  },{signal})
  ride.addEventListener('click',()=>{
    if(!current || ride.hidden)return
    const place=departureByName(current.place)
    if(place)revisit(place,current)
  },{signal})
  back.addEventListener('click',closeShot,{signal})
  remove.addEventListener('click',()=>ask(true),{signal})
  cancel.addEventListener('click',()=>ask(false),{signal})
  erase.addEventListener('click',async()=>{
    if(!current || erase.disabled)return
    const ticket=generation
    erase.disabled=true
    const ok=await album.remove(current.id)
    if(ticket!==generation)return
    if(!ok){fail(ticket);erase.disabled=false;return}
    await show()
    if(!signal.aborted && dialog.open && !root.hidden)dialog.querySelector<HTMLElement>('[data-page=album]')?.focus()
  },{signal})
  dialog.addEventListener('cancel',e=>{
    if(current) {e.preventDefault();returnToList()}
  },{signal})
  signal.addEventListener('abort',reset,{once:true})
  return {show,reset}
}
