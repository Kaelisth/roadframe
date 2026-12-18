import {icon} from './icons'
import { garage, models, topSpeed, type VehicleModel } from '../vehicle/garage'

const shape:Record<VehicleModel,string>={
  vx:'M2 29 8 23 32 17 52 8 67 7 85 14 104 17 109 22 104 30H2ZM88 16 90 9H107V13H95V18Z',
  f6:'M1 30 4 25 9 25 10 27 24 20 42 18 52 13 55 13 56 17 63 16 64 8 69 7 79 15 94 19 98 19V10H89V6H110V22H104L100 30Z',
  r4:'M5 30 6 19 26 16 43 5 78 5 98 15 105 17 105 30H5ZM81 4H105V7H98L96 15H93V8H81ZM13 21V16H3V21Z',
  gt:'M7 29 8 24Q10 20 36 16Q59 -1 86 13L104 16 105 26 95 29H7Z',
  apex:'M4 30 6 25 17 20 35 16Q61 -2 84 12L100 16 107 26 102 30H4ZM94 16 93 10H88V7H108V11H99V17Z',
  s72:'M5 28 5 18 31 16 47 6 72 6 91 15 105 16 106 26 102 30H6ZM98 14V11H107V14Z',
  spyder:'M7 28Q4 17 24 17L42 16 50 9 53 9 48 16H62L65 11H71L75 13Q95 10 104 20L106 26 96 30H10Z',
}

export function silhouette(id:VehicleModel) {
  return `<svg viewBox="0 0 112 38" fill="none" aria-hidden="true">
    <path d="${shape[id]}" fill="currentColor"/>
    ${id==='spyder'||id==='f6'?'':'<path fill="#1a293d" d="M43 16Q57 7 72 11L82 16Z"/><path stroke="currentColor" stroke-width="2" d="M65 9L67 17"/>'}
    <path stroke="#142030" stroke-width="1.6" d="M8 23L25 23M37 26H70L77 21M90 20H106"/>
    ${[25,86].map(x=>`<circle cx="${x}" cy="27" r="9.3" fill="#112031"/>
      <circle cx="${x}" cy="27" r="5.9" fill="none" stroke="currentColor" stroke-width="2.4"/>
      <circle cx="${x}" cy="27" r="2" fill="currentColor"/>`).join('')}
  </svg>`
}

export function modelBadge(id:VehicleModel){
  const vmax=topSpeed(id)
  const badge= id==='vx'?`<small>${vmax} <span>km/h</span></small>`:''
  return `${silhouette(id)}<span>${garage[id].name}</span>${badge}`
}

export function garageOptions() {
  return `<section class="rf-panel-section rf-garage">
    <div class="rf-panel-heading"><h3 id="rf-model-label">Garage</h3><span data-field="modelName">Grand tourer</span></div>
    <div class="rf-models" role="group" aria-labelledby="rf-model-label">
      ${models.map(id=>`<button type="button" data-model="${id}" title="${garage[id].title}" aria-pressed="${id==='gt'}">
        ${modelBadge(id)}
      </button>`).join('')}
    </div>
    <button type="button" class="rf-open-garage" data-action="workshop" aria-keyshortcuts="I" aria-haspopup="dialog">
      ${icon('car',16)}<span>3D workshop</span><kbd>I</kbd>${icon('right',15)}
    </button>
  </section>`
}
