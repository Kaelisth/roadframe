import { altitude,roadReading,surveyRoute,type Roadbook } from '../game/roadbook'
import { pointAt,type Trip } from '../game/itinerary'
import type { Route } from '../game/roadGraph'
import type { Grade } from '../map/grade'
import { distanceLabel } from './atlas'

export const profileMarkup=`<div class="rf-profile" hidden>
  <div><strong><b></b><b></b></strong><span></span></div>
  <svg viewBox="0 0 400 40" preserveAspectRatio="none" aria-hidden="true">
    <defs><linearGradient id="rf-profile-ink" x2="0" y2="1">
      <stop stop-color="#68efca" stop-opacity=".48"/><stop offset="1" stop-color="#68efca" stop-opacity=".03"/>
    </linearGradient></defs>
    <path class="rf-skyline" fill="url(#rf-profile-ink)"/>
    <path class="rf-gradient" fill="none" stroke="#7cffe0" stroke-width="1.7" vector-effect="non-scaling-stroke"/>
  </svg>
  <i></i>
  <input type="range" min="0" max="1000" step="1" aria-label="Elevation profile" title="Drag to inspect the route">
</div>`

export function climbLabel(height:number,slope:number){
  return height+' m  ·  '+(slope>0?'+':'')+slope+'%'
}

/** The section and map are two views of a single chainage. Scrubbing
 * moves a preview pin only. Neither route progress nor the car is edited. */
export function bindProfile(root:HTMLElement,signal:AbortSignal,redraw:()=>void,t:(s:string)=>string){
  const node=root.querySelector<HTMLElement>('.rf-profile')!
  const caption=node.querySelector('strong')!,meter=node.querySelector('span')!,input=node.querySelector('input')!
  const cursor=node.querySelector('i')!
  const line=node.querySelector<SVGPathElement>('.rf-gradient')!,area=node.querySelector<SVGPathElement>('.rf-skyline')!
  const cache=new WeakMap<Route,Roadbook>()
  let current:Route|undefined,profile:Roadbook|undefined
  input.setAttribute('aria-label',t('Elevation profile'))
  input.title=t('Drag to inspect the route')
  function get(route:Route,grade?:Grade) {
    if(!grade?.relief)return
    let p=cache.get(route)
    if(!p){
      p=surveyRoute(route,grade)
      if(p)cache.set(route,p)
    }
    return p
  }
  const distance=()=>Number(input.value)*.001*(profile?.length??0)
  function read(){
    if(!profile)return
    const s=distance(),{height,slope}=roadReading(profile,s)
    const level=climbLabel(height,slope)
    meter.textContent=distanceLabel(s)+'   '+level
    input.setAttribute('aria-valuetext',meter.textContent)
    const pos=Number(input.value)*.001
    cursor.style.left=(pos*100)+'%'
    cursor.style.setProperty('--x',pos*32+'px')
    cursor.style.setProperty('--y',String(y(profile,s)/40*100)+'%')
  }
  function y(p:Roadbook,s:number) {
    return 35-30*(altitude(p,s)-p.low)/Math.max(8,p.high-p.low)
  }
  input.addEventListener('input',()=>{ read();redraw() },{signal})
  return {
    get,
    reset(trip?:Trip,grade?:Grade,progress=0){
      current=trip?.mode==='sprint'?trip.legs[0].route:undefined
      profile=current && get(current,grade)
      node.hidden=!profile
      node.parentElement!.classList.toggle('rf-graded',!!profile)
      if(!profile)return
      caption.children[0].textContent=Math.round(profile.climb)+' m'
      caption.children[1].textContent=Math.round(profile.descent)+' m'
      caption.title=t('Total ascent and descent')
      const points=[]
      for(let i=0;i<=200;i++)points.push(i*2+','+y(profile,profile.length*i/200).toFixed(2))
      const d='M'+points.join('L')
      line.setAttribute('d',d)
      area.setAttribute('d',d+'L400 40H0Z')
      input.value=String(Math.round(progress/profile.length*1000))
      read()
    },
    get inset(){return node.offsetHeight},
    pin(){if(current && profile)return pointAt(current,distance())},
  }
}
