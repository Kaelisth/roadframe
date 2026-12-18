import { LaunchTimer, supportsSplit, type Split } from '../game/launchTimer'
import { garage, type VehicleModel } from '../vehicle/garage'
import { icon } from './icons'
import './launchPanel.css'

const fields:Record<Split,string>={
  to100:'0–100',to200:'0–200',to300:'0–300',to400:'0–400',sprint:'0–400–0',quarter:'¼ mi',kilometre:'1 km',brake:'100–0',peak:'V max',
}
const splits=Object.keys(fields) as Split[]

export function timingDock(){
  return `<section class="rf-launch-dock rf-panel-section">
    <button type="button" data-action="launch" aria-keyshortcuts="U" aria-pressed="false">
      ${icon('watch',17)}<span data-chrono="toggle"></span><kbd>U</kbd>
    </button>
    <div class="rf-launch-log" hidden>
      <div class="rf-launch-row"><span data-chrono="car"></span><span data-chrono="pass"></span><span data-chrono="best"></span></div>
      ${splits.map(k=>`<div class="rf-launch-row" data-reading="${k}">
        <span>${fields[k]}</span><b>—</b><span>—</span></div>`).join('')}
      <small data-chrono="note"></small>
      <button type="button" data-clock-action="return" hidden>
        ${icon('reset',16)}<span data-chrono="return"></span>
      </button>
    </div>
  </section>`
}

export function timingBar(){
  return `<aside class="rf-launch" hidden>
    <div class="rf-launch-head">
      <button type="button" class="rf-launch-summary" data-clock-action="detail">
        ${icon('watch',18)}
        <span><span data-chrono="prompt" role="status"></span><small data-chrono="line"></small></span>
        <b><span data-chrono="seconds"></span><i> s</i></b>
      </button>
      <button type="button" data-clock-action="retry" hidden>${icon('reset',17)}</button>
      <button type="button" data-clock-action="close">${icon('close',16)}</button>
    </div>
    <div class="rf-launch-scale" aria-hidden="true"><span></span></div>
    <div class="rf-launch-times">${splits.map(k=>`<div data-split="${k}">
      <small>${fields[k]}</small><b>—</b></div>`).join('')}
    </div>
  </aside>`
}

/** The compact instrument is opt-in. H opens the full result beside
 * vehicle telemetry. Only changed text nodes are repainted while driving. */
export function bindLaunch(root:HTMLElement,events:AbortSignal,language:{readonly chinese:boolean},
  model:()=>VehicleModel,available:()=>boolean,showDetail:(open:boolean)=>void,notify:(text:string)=>void,backToStart:()=>void){
  const timer=new LaunchTimer()
  const get=(selector:string)=>root.querySelector<HTMLElement>(selector)!
  const bar=get('.rf-launch')
  const dock=get('.rf-launch-log')
  const toggle=get('[data-action=launch]')
  const fill=get('.rf-launch-scale span')
  const back=get('[data-clock-action=return]')
  const detail=get('[data-clock-action=detail]'),retry=get('[data-clock-action=retry]'),close=get('[data-clock-action=close]')
  const labels=Object.fromEntries(Array.from(root.querySelectorAll<HTMLElement>('[data-chrono]'),e=>[e.dataset.chrono!,e]))
  const rows=splits.map(k=>({k,row:get(`[data-reading=${k}]`),cell:get(`[data-split=${k}]`)}))
  const put=(el:Element,value:string)=>{if(el.textContent!==value)el.textContent=value}
  const say=(en:string,zh:string)=>language.chinese?zh:en
  const name=(el:Element,label:string)=>{
    el.setAttribute('title',label)
    el.setAttribute('aria-label',label)
  }
  const format=(k:Split,v:number|undefined,unit=true)=>{
    if(v===undefined)return '—'
    if(k==='peak')return Math.round(v)+(unit?' km/h':'')
    if(k==='brake')return v.toFixed(1)+(unit?' m':'')
    return v.toFixed(unit?3:2)+(unit?' s':'')
  }
  let last=-Infinity,stamp=''
  function update(now=0,force=false){
    const challenge=timer.challenge
    const tag=timer.phase+timer.model+language.chinese+timer.braking+challenge
    const change=tag!==stamp||force
    if(!change&&(!timer.recording||now>=last&&now-last<32))return
    stamp=tag;last=now
    if(change){
      const active=timer.active
      const title=say('Launch timer','直线计时')
      root.classList.toggle('rf-timing',active)
      bar.hidden=dock.hidden=!active
      name(bar,title)
      put(labels.toggle,active?say('Close timer','关闭计时'):title)
      toggle.setAttribute('aria-pressed',String(active))
      name(detail,say('Show splits and personal bests (H)','查看分段与个人纪录（H）'))
      name(retry,say('Arm again here','在此重新计时'))
      name(close,say('Close timer (U)','关闭计时（U）'))
      retry.hidden=timer.phase!=='invalid'&&timer.phase!=='done'&&timer.phase!=='runout'
      back.hidden=retry.hidden
      put(labels.return,say('Retry from departure point','回到出发点再跑一次'))
      bar.dataset.phase=timer.phase
      put(labels.car,garage[timer.model].name)
      put(labels.pass,say('This run','本次'))
      put(labels.best,say('Best','最佳'))
      put(labels.note,challenge!=='off'?say('Keep accelerating beyond 1 km. At 400 km/h, brake and hold to a stop. Release or edge contact cancels the combined time.',
        '过一公里继续加速。达到 400 km/h 后持续刹车至停稳。中途松刹车或触碰路缘会取消全程计时。'):say('Standing start. Keep straight. Brake continuously from above 100 km/h to a stop.',
        '静止起步，保持直线。超过 100 km/h 后持续踩刹车至停车，可测制动距离。'))
      let prompt=''
      switch(timer.phase){
        case 'waiting':prompt=say('Stop to arm','停车准备');break
        case 'armed':prompt=say('Ready · accelerate','就绪 · 加速起步');break
        case 'timing':prompt=say('Standing kilometre','直线一公里');break
        case 'runout':prompt=say('Finished · brake','冲线 · 可测制动');break
        case 'done':prompt=say('View results','查看成绩');break
        case 'invalid':prompt=({
          turn:say('Turn detected','偏离直线'),
          boundary:say('Edge contact','触碰路缘'),
          motion:say('Run interrupted','计时中断'),
          short:say('Stopped early','提前停车'),
          reverse:say('Reverse detected','倒车中断'),
        })[timer.reason];break
      }
      if(timer.braking)prompt=say('Braking · hold','制动中 · 保持')
      if(timer.recording){
        if(challenge==='go'&&!timer.braking)prompt=say('Reach 400 km/h','目标 400 km/h')
        if(challenge==='brake')prompt=say('Brake now','现在刹车')
        if(challenge==='stop')prompt=say('Hold the brake','保持制动')
        if(challenge==='missed')prompt=say('Brake released','制动中断')
      }
      if(challenge==='complete')prompt='0–400–0'
      bar.dataset.challenge=timer.recording?challenge:'idle'
      put(labels.prompt,prompt)
    }
    if(!timer.active)return
    const result=timer.phase==='runout'||timer.phase==='done'
    const previous=timer.previous,read=timer.current
    const showStop=!!read.brake||timer.braking
    const raceClock=(challenge==='go'||challenge==='brake'||challenge==='stop')&&timer.recording
    put(labels.seconds,(read.sprint??(raceClock?timer.sprintClock:timer.elapsed)).toFixed(2))
    const runner=garage[timer.model].name
    const caption=challenge==='complete'||raceClock&&timer.phase==='runout'?
      Math.round(timer.fullDistance).toLocaleString('en-US')+' m':
      result&&read.brake?say('100–0 in ','百公里制动 ')+format('brake',read.brake):
      result&&timer.trap?`¼ mi · ${Math.round(timer.trap)} km/h`:
      `${Math.floor(timer.distance).toLocaleString('en-US')} / 1,000 m`
    put(labels.line,runner+'  ·  '+caption)
    fill.style.transform=`scaleX(${timer.distance/1000})`
    for(const {k,row,cell} of rows){
      if(change){
        row.hidden=!supportsSplit(timer.model,k)
        // Five compact slots even on mobile. All splits remain in H.
        cell.hidden=row.hidden||k==='peak'||k==='sprint'||k==='brake'&&!showStop||
          k==='quarter'&&(showStop||challenge!=='off')||k==='to100'&&showStop&&challenge!=='off'
      }
      const data=read[k],old=previous[k]
      const better=result&&data!==undefined&&(old===undefined||(k==='peak'?data>old:data<old))
      cell.classList.toggle('is-best',better)
      row.classList.toggle('is-best',better)
      put(cell.lastElementChild!,format(k,data,false))
      put(row.children[1],format(k,data))
      put(row.children[2],format(k,better?data:old))
    }
  }
  const switchTimer=()=>{
    if(!timer.active&&!available()){
      notify(say('Finish the current drive first','请先结束当前任务'))
      return
    }
    if(timer.active)timer.close()
    else timer.open(model())
    showDetail(false)
    update(0,true)
  }
  toggle.addEventListener('click',switchTimer,{signal:events})
  detail.addEventListener('click',()=>showDetail(true),{signal:events})
  close.addEventListener('click',switchTimer,{signal:events})
  const arm=()=>{timer.open(model());update(0,true)}
  retry.addEventListener('click',arm,{signal:events})
  back.addEventListener('click',()=>{
    if(!available()||!timer.active||back.hidden)return
    showDetail(false)
    backToStart()
    arm()
  },{signal:events})
  update(0,true)
  return {timer,toggle:switchTimer,update}
}
