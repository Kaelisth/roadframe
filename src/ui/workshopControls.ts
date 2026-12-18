import { finishes,type Finish } from '../vehicle/coupe'
import { garage, models } from '../vehicle/garage'
import { alloys, alloyColor, rims, wraps, type Rim } from '../vehicle/options'
import { cobaltCost } from '../game/cup'
import { flareCost } from '../game/portfolio'
import { rewards, type Passport,type Reward } from '../game/passport'
import { silhouette } from './vehicles'
import { icon } from './icons'

type Label=(k:string)=>string
const names:Record<string,string>={
  frost:'Softbox',carbon:'Neon',amber:'Sunset',
  blade:'Split six',mesh:'Cross mesh',stock:'Stock',fan:'Turbofan',
  original:'Original',brushed:'Brushed silver',bronze:'Satin bronze',obsidian:'Obsidian',ivory:'Ivory',
  factory:'Factory',plain:'Solid',club:'Club',spectrum:'Spectrum',ribbons:'Contours',
  hero:'Front',tail:'Rear',deck:'Above',wheel:'Wheel',profile:'Side',
}
export function shopLabel(t:Label,key:string){return t(names[key]??key)}

function rimFace(id:Rim){
  const count=id==='mesh'?10:id==='blade'?6:id==='stock'?5:18
  const path=id==='mesh'?'M18 18V12L12 6M18 12L24 6':id==='blade'?'M18 18L15 6L17 4L19 12L21 6':id==='stock'?'M18 18V4':'M18 17L16 4'
  const sw=id==='mesh'?1:id==='fan'?1.6:id==='stock'?3:1.75
  return `<svg viewBox="0 0 36 36" width="32" height="32" fill="none" stroke="currentColor" aria-hidden="true">
    <circle cx="18" cy="18" r="15" stroke-width="2.5"/>
    ${Array.from({length:count},(_,i)=>`<path d="${path}" stroke-width="${sw}" transform="rotate(${360*i/count} 18 18)"/>`).join('')}
    <circle cx="18" cy="18" r="3.4" fill="currentColor"/>
  </svg>`
}

export function shopControls(t:Label,passport:Passport){
  const pick=(group:string,id:string,inside:string,legend=shopLabel(t,id),extra='')=>
    `<button type="button" data-pick="${group}" data-option="${id}" aria-label="${legend}" title="${legend}" aria-pressed="false" ${extra}>${inside}</button>`
  const button=(name:string,symbol:Parameters<typeof icon>[0],label:string,caption=false)=>
    `<button type="button" data-bay="${name}" title="${t(label)}" aria-label="${t(label)}">${icon(symbol,17)}${caption?`<span>${t(label)}</span>`:''}</button>`
  const chip=(heading:string,field:string)=>
    `<div class="rf-fitting-line"><h3>${t(heading)}</h3><span data-read="${field}"></span></div>`
  return `
    <section class="rf-platform">
      <header>
        <div><span class="rf-works-stripes"><i></i><i></i><i></i></span><h2 id="rf-works-title">${t('3D workshop')}</h2></div>
        <div class="rf-camera-keys">
          ${button('spin','sync','Auto rotate')}
          ${button('expose','camera','Save car photo')}
          ${button('leave','close','Cancel')}
        </div>
      </header>
      <div class="rf-works-model" aria-live="polite"><strong data-read="model"></strong><span data-read="edition"></span></div>
      <div class="rf-turntable" tabindex="0" aria-label="${t('Drag to rotate. Pinch or scroll to zoom.')}"></div>
      <div class="rf-zoom-car">${button('in','plus','Zoom in')}${button('out','minus','Zoom out')}</div>
      <div class="rf-platform-foot">
        <div class="rf-work-views">
          ${['hero','profile','tail','deck','wheel'].map(k=>pick('angle',k,shopLabel(t,k))).join('')}
        </div>
        <span data-read="hint" role="status"></span>
      </div>
    </section>
    <section class="rf-rack">
      <nav>
        ${[['shell','Body'],['rims','Wheels'],['rig','Lighting']].map(([key,label])=>pick('page',key,t(label),t(label))).join('')}
      </nav>
      <div class="rf-drawers">
        <div data-shelf="shell">
          <div class="rf-works-grid rf-works-series">
            ${models.map(m=>pick('model',m,`${silhouette(m)}<span>${garage[m].name}</span>`,garage[m].name+' · '+t(garage[m].title))).join('')}
          </div>
          ${chip('Paint','finish')}
          <div class="rf-paint-stripe">
          ${Object.entries(finishes).map(([key,color])=>{
            const available=passport.canUse(key as Finish)
            const rule=key==='aurora'?t('Coast Watch')+' 3/3':key==='cobalt'?t('Road Cup')+' '+cobaltCost+' '+t('pts'):key==='flare'?flareCost+'★':rewards[key as Reward]+' '+t('stamps')
            const name=t(key)+(available?'':' · '+rule)
            return pick('finish',key,`<i style="--tint:${color}"></i>${available?'':`<small>${key==='aurora'?'3/3':key==='cobalt'?cobaltCost:key==='flare'?flareCost+'★':rewards[key as Reward]}</small>`}`,name,available?'':'disabled')
          }).join('')}
          </div>
          ${chip('Livery','wrap')}
          <div class="rf-works-grid rf-wraps">
            ${wraps.map(k=>pick('wrap',k,`<i></i><span>${shopLabel(t,k)}</span>`)).join('')}
          </div>
        </div>
        <div data-shelf="rims" hidden>
          ${chip('Wheel design','rim')}
          <div class="rf-works-grid rf-rim-kinds">
            ${rims.map(k=>pick('rim',k,`${rimFace(k)}<span>${shopLabel(t,k)}</span>`)).join('')}
          </div>
          ${chip('Alloy','alloy')}
          <div class="rf-paint-stripe">
            ${alloys.map(k=>pick('alloy',k,`<i style="--tint:#${(alloyColor[k]||0x798392).toString(16).padStart(6,'0')}"></i>`)).join('')}
          </div>
          ${chip('Steering angle','steer')}
          <div class="rf-work-range">${icon('steer',20)}
            <input type="range" min="-100" max="100" step="1" value="0" aria-label="${t('Steering angle')}">
            ${button('center','center','Straighten wheels')}
          </div>
        </div>
        <div data-shelf="rig" hidden>
          ${chip('Light set','room')}
          <div class="rf-works-grid rf-bulbs">
            ${['frost','amber','carbon'].map(k=>pick('room',k,`<i></i><span>${shopLabel(t,k)}</span>`)).join('')}
          </div>
          <div class="rf-bulb-controls">
            ${button('headlights','day','High beams',true)}
            ${button('brakes','brake','Brake lights',true)}
          </div>
          <p>${t('Preview lights only. Street lighting follows the time of day.')}</p>
        </div>
      </div>
      <div class="rf-build-specs">
        ${['Acceleration','Brakes','Grip','Agility'].map((s,i)=>`<div><span>${t(s)}</span><i data-performance="${i}"></i></div>`).join('')}
      </div>
      <footer>
        ${button('reset','reset','Factory trim')}
        ${button('drive','forward','Apply and drive',true)}
      </footer>
    </section>
    <div class="rf-works-wait"><i></i><span>${t('Setting the lights…')}</span></div>
  `
}
