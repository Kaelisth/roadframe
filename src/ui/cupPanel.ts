import { cobaltCost,maximum,points,score,trophyLevels,type Division } from '../game/cup'
import { opponents, type Entry } from '../game/race'
import type { CityRuns } from '../game/runs'
import { garage } from '../vehicle/garage'
import { icon } from './icons'
import './cupPanel.css'

type Translate=(s:string)=>string
export function groupName(d:Division,t:Translate){return t(d==='club'?'Club class':'Pro')}

export function cupDetails(list:HTMLElement,runs:CityRuns,division:Division,t:Translate,
  clock:(n:number)=>string,choose:(d:Division)=>void){
  const {race,cup}=runs
  const lead=cup.best(runs.region())
  const podium=race?.finished
  const eligible=runs.position?.source!=='mock'&&runs.region()!=='custom'
  const target=trophyLevels.find(level=>level>cup.total)??maximum
  const next=cup.total<cobaltCost?cobaltCost:target
  const earned=race?.award
  // The strings in this template are closed enums or entries in the
  // translation dictionary. Never interpolate OSM tags or user names.
  const grid:Entry[]=race?.sequence??[{id:0,s:0},{id:1,s:0},{id:2,s:0},{id:'player',s:0}]
  list.innerHTML=`
    ${race?'':`<div class="rf-class" role="group" aria-label="${t('Road Cup')}">
      ${(['club','pro'] as const).map(d=>`<button type="button" data-action="${d}" aria-pressed="${division===d}">
        <b>${groupName(d,t)}</b><small>${points[d].join(' / ')}</small>
      </button>`).join('')}
    </div>`}
    <div class="rf-grid-title"><b>${t(podium?'Race results':race?'Race order':'Grid')}</b>
      <small>${race?groupName(division,t):eligible&&lead?t('Personal score')+' · '+score(lead)+' '+t('pts'):t('Road Cup')}</small></div>
    ${grid.map(({id,finish,s},i)=>{
      const self=id==='player',pilot=self?undefined:opponents[id]
      const paint=pilot?.tint??'#ff8349'
      const model=runs.position?.model==='f6'?'f6':self?runs.position?.model??'gt':id===0?'s72':id===1?'r4':'apex'
      const number=pilot?String(pilot.number).padStart(2,'0'):model==='f6'?'06':'01'
      const status=finish!==undefined?clock(finish):!race||race.locked?garage[model].name:
        i?'−'+Math.round(grid[0].s-s)+' m':clock(race.clock)
      return `<div class="rf-grid-row${self?' rf-local':''}" style="--team:${paint}">
         <em>P${i+1}</em><i>${number}</i><strong>${pilot?.name??t('You')}</strong>
         <small>${status}</small>
         ${podium?`<b>${finish!==undefined?'+'+points[division][i]:'–'}</b>`:''}
      </div>`
    }).join('')}
    <div class="rf-points">
      <div>${icon('cup',14)}<b>${cup.total} / ${maximum} ${t('pts')}</b>
        <small>${eligible?earned?'+'+earned.gain+' '+t('pts'):next===cobaltCost?t('cobalt')+' · '+cobaltCost:cup.trophies+' / '+trophyLevels.length+' ◆':t('Practice only')}</small>
      </div>
      <div aria-hidden="true"><i style="width:${100*cup.total/maximum}%"></i>
        ${[cobaltCost,...trophyLevels].map(n=>`<em style="left:${100*n/maximum}%"></em>`).join('')}
      </div>
      <small>${earned?.unlocked?t('Unlocked')+' · '+t('cobalt'):t('Only the best finish per region counts.')}</small>
    </div>`
  for(const key of ['club','pro'] as const){
    const target=list.querySelector<HTMLButtonElement>(`[data-action=${key}]`)
    target?.addEventListener('click',()=>{
      choose(key)
      list.querySelector<HTMLButtonElement>(`[data-action=${key}]`)?.focus({preventScroll:true})
    })
  }
}
