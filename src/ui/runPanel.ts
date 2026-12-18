import { choices,lapReadout,stint,type Laps } from '../game/laps'
import type { Division } from '../game/cup'
import { allowance } from '../game/regularity'
import { bindProfile,climbLabel,profileMarkup } from './profile'
import { roadReading } from '../game/roadbook'
import { passDiagram } from './passDiagram'
import { passTime,passBands } from '../game/passBands'
import { heatSeconds, levels } from '../game/drift'
import type { Activity, Board, Trip } from '../game/itinerary'
import { arrival, gates } from '../game/itinerary'
import type { Point } from '../game/roadGraph'
import type { CityRuns } from '../game/runs'
import type { Guide, Session } from '../game/session'
import { bindDrivingDialog } from './drivingDialog'
import { distanceLabel } from './atlas'
import type { AtlasPaint } from './atlasPaint'
import { drawRoute } from './routePaint'
import { icon } from './icons'
import './runPanel.css'
import { cupDetails,groupName } from './cupPanel'

type Mode=Activity|'cup'|'drift'|'rally'|'passes'
const names={sprint:'Time trial',cup:'Cup',rally:'Rally',delivery:'Delivery',explore:'Explore',drift:'Drift',passes:'Overtake'}
const symbols={sprint:'flag',cup:'cup',rally:'watch',delivery:'package',explore:'compass',drift:'steer',passes:'road'} as const
const actionIcon={left:'turnLeft',right:'turnRight',straight:'straight',return:'uturn',arrive:'flag',stop:'brake'} as const
const instruction={left:'Turn left',right:'Turn right',straight:'Continue',return:'Turn around',arrive:'Checkpoint',stop:'Stop here'}
const racers={best:'Personal best',gold:'Gold pace',off:'Off'}
const delta=(n:number)=>(n>0?'+':n<0?'−':'±')+Math.abs(n).toFixed(2)+' s'
const activityHint={
  sprint:'Pass every gate in order. The timer starts when you move.',
  delivery:'Stop for one second at each marker. Smooth driving protects your cargo.',
  explore:'Follow the route to a nearby place. Set a pin on the city map to choose your own.',
}
export const runsMarkup=`
  <button type="button" data-action="drives" class="rf-run-key" aria-label="City drives (J)" title="City drives (J)" aria-keyshortcuts="J" aria-haspopup="dialog">
    <span class="rf-run-turn">${icon('flag',18)}</span>
    <span class="rf-run-copy"><b>City drives</b><span hidden></span></span>
    <kbd>J</kbd><span class="rf-run-time" hidden></span>
    <span class="rf-run-fill" hidden></span>
  </button>
  <div class="rf-start-lights" role="status" hidden><i></i><i></i><i></i><b></b></div>
  <dialog class="rf-runs" aria-labelledby="rf-runs-title">
    <header class="rf-panel-title">${icon('flag',19)}<h2 id="rf-runs-title">City drives</h2>
      <button aria-label="Close" data-action="close-drives">${icon('close',17)}</button>
    </header>
    <div class="rf-run-body">
      <div class="rf-run-select">
        <nav aria-label="City drives">${(Object.keys(names) as Mode[]).map(k=>
          `<button data-trip="${k}" type="button" aria-pressed="false">${icon(symbols[k],16)}<span>${names[k]}</span></button>`).join('')}</nav>
        <div class="rf-itinerary">
          <div class="rf-lap-select" role="group" aria-label="Lap distance" hidden>
            <span>Lap distance</span>
            ${choices.map(n=>`<button type="button" data-laps="${n}" aria-pressed="false"></button>`).join('')}
          </div>
          <p role="status"></p>
          <div class="rf-run-list"></div>
        </div>
      </div>
      <div class="rf-course">
        <canvas aria-label="Route preview"></canvas>
        <span class="rf-run-total"></span>
        <div class="rf-run-info"></div>
        ${profileMarkup}
      </div>
    </div>
    <footer>
      <button type="button" data-action="other-trip">${icon('sync',16)}<span>Change route</span></button>
      <button type="button" data-action="retry-trip" hidden>${icon('uturn',15)}<span>Retry</span></button>
      <button type="button" data-action="cruise" hidden title="Scenic cruise · steer or brake to take over">${icon('steer',16)}<span>Cruise</span></button>
      <button type="button" data-action="start-trip" class="rf-go"><span>Start drive</span>${icon('forward',17)}</button>
    </footer>
  </dialog>`

export function clockFace(seconds:number) {
  const cs=Math.max(0,Math.round(seconds*100))
  return `${Math.floor(cs/6000)}:${String(Math.floor(cs/100)%60).padStart(2,'0')}.${String(cs%100).padStart(2,'0')}`
}
interface Locale { chinese:boolean; t:(s:string)=>string }
const content=(el:HTMLElement,value:string)=>{ if (el.textContent!==value) el.textContent=value }
const attr=(el:HTMLElement,key:string,value:string)=>{ if (el.getAttribute(key)!==value) el.setAttribute(key,value) }

/** All external map strings go through textContent. Inline icons come only
 * from the static SVG dictionary. The same route preview works without GL. */
export function bindRuns(root:HTMLElement,runs:CityRuns,paint:AtlasPaint,signal:AbortSignal,
  language:Locale,togglePause:()=>void,pin:()=>Point|undefined) {
  const {t}=language
  const select=<T extends HTMLElement=HTMLElement>(s:string)=>root.querySelector<T>(s)!
  const button=(a:string)=>select<HTMLButtonElement>(`[data-action="${a}"]`)
  const open=button('drives'), title=select('.rf-run-copy b'), subtitle=select('.rf-run-copy span')
  const turn=select('.rf-run-turn'), key=select('.rf-run-key kbd'), timer=select('.rf-run-time')
  let division:Division='club'
  let laps:Laps=1
  const lengthRow=select('.rf-lap-select')
  const lengthKeys=Array.from(lengthRow.querySelectorAll('button'))
  lengthKeys.forEach((el,i)=>el.addEventListener('click',()=>{
    laps=choices[i]
    render()
  },{signal}))
  const lights=select('.rf-start-lights'), countdown=select('.rf-start-lights b')
  const bar=select('.rf-run-fill')
  const modal=select<HTMLDialogElement>('.rf-runs')
  const chart=select<HTMLCanvasElement>('.rf-course canvas')
  const list=select('.rf-run-list'), hint=select('.rf-itinerary p'), info=select('.rf-run-info')
  const tabs=Array.from(modal.querySelectorAll<HTMLButtonElement>('[data-trip]'))
  const retry=button('retry-trip'), other=button('other-trip'), go=button('start-trip'), total=select('.rf-run-total')
  let rows:Trip[]=[], board:Board|undefined, stage:Mode='sprint'
  let waitingForRoads=0
  let request=0,index=0,offset=0,loading=false,street=''
  let glyph='flag', lastDraw=-Infinity
  let selected:Trip|undefined
  const label=(p:{name?:string;nameEn?:string})=>!language.chinese && p.nameEn ? p.nameEn : t(p.name || 'Street stop')
  const score=(trip:Trip,n:number)=>trip.regularity||trip.mode==='delivery'?Math.round(n)+' / 1000':clockFace(n)
  const show=bindDrivingDialog(modal,signal,togglePause,()=>{
    request++
    waitingForRoads=0
    section.reset();chart.width=chart.height=0;board=undefined;selected=undefined;rows=[]
  })
  const section=bindProfile(root,signal,paintCourse,t)
  function paintCourse() {
    if (!modal.open || !chart.clientWidth) return
    if(stage==='passes'){passDiagram(chart,runs.passing);return}
    if(stage==='drift'){
      const start=runs.position
      if(!start)return
      const scale=Math.max(.4,Math.min(chart.clientHeight,chart.clientWidth)/273)
      paint.draw(chart,{x:start.x,z:start.z,scale,bearing:0},start,
        {preset:'night',finish:'ember',boundaries:false},true)
      return
    }
    if (!selected) return
    const w=chart.clientWidth,h=chart.clientHeight,inset=section.inset
    const all=selected.legs.flatMap(l=>l.route.path)
    const loX=Math.min(...all.map(p=>p.x)),hiX=Math.max(...all.map(p=>p.x))
    const loZ=Math.min(...all.map(p=>p.z)),hiZ=Math.max(...all.map(p=>p.z))
    const scale=Math.max(.006,Math.min((w-56)/Math.max(96,hiX-loX),Math.max(28,h-inset-76)/Math.max(96,hiZ-loZ),1.38))
    const x=(loX+hiX)*.5,z=(loZ+hiZ)*.5+(inset*.5-7)/scale
    const start=all[0]
    paint.draw(chart,{x,z,scale,bearing:0},{x:start.x,z:start.z,heading:0},
      {preset:'night',finish:'ember',boundaries:false},true)
    const g=chart.getContext('2d')!
    g.save()
    g.translate(w*.5,h*.5);g.scale(scale,scale);g.translate(-x,-z)
    selected.legs.forEach((l,i)=>drawRoute(g,l.route,scale,i?'#ff984f':'#5df1cd',0,1.15))
    const mark=(p:Point,fill:string,r:number,text?:string)=>{
      g.save();g.translate(p.x,p.z);g.scale(1/scale,1/scale)
      g.beginPath();g.arc(0,0,r,0,Math.PI*2)
      g.fillStyle=fill;g.fill();g.lineWidth=1.65;g.strokeStyle='#fff';g.stroke()
      if (text) {
        g.fillStyle='#10253a';g.font='bold 10.5px Inter, sans-serif'
        g.textAlign='center';g.textBaseline='middle';g.fillText(text,0,.5)
      }
      g.restore()
    }
    const pin=section.pin()
    mark(start,pin?'#243546':'#f97130',6)
    const points=selected.mode==='sprint'?gates(selected.legs[0].route):selected.legs.map(l=>arrival(l.route))
    points.forEach((p,i)=>{
      const last=i+1===points.length
      const small=points.length>8&&!last
      mark(p,last?'#ffad70':'#71f0cf',small?2.55:9.5,small?undefined:last&&points.length>8?'⚑':String(i+1))
    })
    if(pin){
      g.beginPath();g.arc(pin.x,pin.z,13/scale,0,Math.PI*2)
      g.fillStyle='#ff883f66';g.fill()
      mark(pin,'#ff732b',6.6)
    }
    g.restore()
  }
  const observer=new ResizeObserver(paintCourse)
  observer.observe(chart)
  signal.addEventListener('abort',()=>{request++;observer.disconnect();chart.width=chart.height=0},{once:true})

  function row(tag:string,name:string,distance:string,action?:()=>void,pressed=false) {
    const el=document.createElement(action?'button':'div')
    const no=document.createElement('span'), line=document.createElement('strong'), value=document.createElement('small')
    no.textContent=tag;line.textContent=name;value.textContent=distance
    el.append(no,line,value)
    if (action) {
      el.setAttribute('aria-pressed',String(pressed))
      el.addEventListener('click',action)
    }
    list.append(el)
  }

  function renderPassing(){
    const heat=runs.passing,express=runs.express
    list.replaceChildren()
    selected=undefined
    go.disabled=!express||!runs.position||!!runs.position.recovering
    retry.hidden=!heat||heat.ended==='changed'
    other.disabled=false
    chart.hidden=total.hidden=info.hidden=!runs.position
    content(other.querySelector('span')!,t(heat&&!heat.ended?'End drive':'Free drive'))
    content(go.querySelector('span')!,t(heat?heat.ended?'More drives':'Resume':'Start drive'))
    content(hint,t(!express?loading?'Plotting a route…':'Traffic is unavailable on this road.':
      heat?.ended==='changed'?'The street network changed. Choose a fresh route.':
      heat?.ended?heat.improved?'New personal best':'Drive complete':
      'Pass cleanly for 90 seconds. Alternate sides for a bonus. Contact, reversing or a reset breaks your streak.'))
    if(heat){
      row('✦',t('Round score'),String(heat.bank))
      row('⇧',t('Clean passes'),String(heat.passes))
      row('×',t('Best streak'),String(heat.bestChain))
      row('−',t('Interruptions'),String(heat.contacts))
    }else{
      row('⇧',t('Clean pass'),'100–200 '+t('pts'))
      row('⇄',t('Switch bonus'),'+35 '+t('pts'))
      row('◆',t('Gold'),String(passBands.Gold))
      row('◇',t('Silver')+' / '+t('Bronze'),passBands.Silver+' / '+passBands.Bronze)
    }
    if(express?.record)row('★',t('Personal best'),String(express.record))
    total.textContent=t('Overtake')+'  ·  '+clockFace(passTime-(heat?.elapsed??0)).slice(0,4)
    info.textContent=heat?.elapsed?t('Your line')+'   ·   '+t(heat.grade??'Clean passes')+'   /   '+heat.passes:
      t('Switch bonus')+'   +35 '+t('pts')
    paintCourse()
  }
  function renderDrift() {
    const drift=runs.drift, heat=drift.round
    const done=heat?.ended==='done'
    list.replaceChildren()
    selected=undefined
    go.disabled=!runs.position
    retry.hidden=!heat || heat.ended==='changed'
    other.disabled=false
    chart.hidden=total.hidden=info.hidden=!runs.position
    content(other.querySelector('span')!,t(heat && !heat.ended?'End drive':'Free drive'))
    content(go.querySelector('span')!,t(heat?heat.ended?'More drives':'Resume':'Start drive'))
    content(hint,t(heat?.ended==='changed'?'The street network changed. Choose a fresh route.':
      done?heat.improved?'New personal best':'Drive complete':
      'Steer and tap the handbrake. Link slides within 1.8 s. A wall breaks the chain.'))
    const pts=(n:number)=>Math.round(n).toLocaleString(language.chinese?'zh-CN':'en-US')
    if(heat) {
      row('✦',done?t(heat.grade!):t('Banked'),pts(heat.bank))
      row('×',t('Chains'),String(heat.chains))
      row('↝',t('Longest slide'),distanceLabel(heat.longest))
      row('★',t('Best chain'),pts(heat.top))
    } else {
      row('◆',t('Gold'),pts(levels.Gold))
      row('◇',t('Silver'),pts(levels.Silver))
      row('◇',t('Bronze'),pts(levels.Bronze))
      row('★',t('Best chain'),pts(drift.best))
    }
    if(drift.record)row('★',t('Personal best'),pts(drift.record))
    total.textContent=t('Drift')+'  ·  '+clockFace(heatSeconds-(heat?.elapsed??0)).slice(0,4)
    info.textContent=t('Free route')+'   /   '+t('Gold')+'  '+pts(levels.Gold)
    paintCourse()
  }
  function render() {
    if (!modal.open) return
    const live=runs.active
    const active=live && !live.stopped
    const cruise=button('cruise')
    cruise.hidden=true
    retry.hidden=!runs.retriable
    if (live) stage=live.trip.cup?'cup':live.trip.regularity?'rally':live.trip.mode
    if (runs.drift.round)stage='drift'
    if(runs.passing)stage='passes'
    const passing=!!runs.circuit&&runs.circuit!=='monaco'
    if(!passing&&stage==='passes')stage='sprint'
    const lock=!!live || !!runs.drift.round || !!runs.passing
    const circuit=!!runs.circuit
    modal.classList.toggle('rf-circuit-day',circuit)
    content(select('#rf-runs-title'),t(circuit?'Circuit day':'City drives'))
    if(circuit&&(stage==='delivery'||stage==='explore'))stage='sprint'
    lengthRow.hidden=!circuit||lock||stage==='drift'||stage==='passes'
    if(!lengthRow.hidden){
      content(lengthRow.querySelector('span')!,t('Lap distance'))
      lengthKeys.forEach((el,i)=>{
        attr(el,'aria-pressed',String(laps===choices[i]))
        content(el,choices[i]+' '+t(choices[i]===1?'Lap':'Laps'))
      })
    }
    modal.classList.toggle('rf-run-result',lock)
    for (const tab of tabs) {
      tab.hidden=tab.dataset.trip==='passes'?!passing:circuit&&(tab.dataset.trip==='delivery'||tab.dataset.trip==='explore')
      tab.disabled=lock && tab.dataset.trip!==stage
      tab.setAttribute('aria-pressed',String(tab.dataset.trip===stage))
    }
    if (stage==='passes'){section.reset();renderPassing();return}
    if (stage==='drift'){section.reset();renderDrift();return}
    list.replaceChildren()
    rows=board && stage==='explore' ? [...(board.pin?[board.pin]:[]),...board.sights] : []
    const offered=stage==='explore'?rows[index]:board?.[stage==='rally'||stage==='cup'?'sprint':stage]
    selected=live?.trip??(stage==='cup'&&offered?{...offered,cup:division}:stage==='rally' && offered?{...offered,regularity:true}:offered)
    if(!live&&selected?.legs[0].route.lap)selected=stint(selected,laps)
    section.reset(selected,paint.grade,live?.guide?.cursor)
    go.disabled=!selected && !live
    const more=stage==='explore'
    content(go.querySelector('span')!,t(live?(active?'Resume':'More drives'):stage==='cup'?'Join grid':'Start drive'))
    content(other.querySelector('span')!,t(live?(active?'End drive':'Free drive'):more?'Refresh':'Change route'))
    if(circuit&&!live){
      content(other.querySelector('span')!,t('Free drive'))
      if(stage==='sprint')content(go.querySelector('span')!,t('Start at the grid'))
    }
    other.disabled=loading && !live
    chart.hidden=!selected
    info.hidden=!selected
    total.hidden=!selected
    if (!selected) {
      content(hint,t(loading?'Finding connected streets…':'No route nearby. Drive to a connected road and try again.'))
      return
    }
    const trip=selected
    cruise.hidden=!!live||!runs.canCruise(trip)
    total.textContent=distanceLabel(trip.length)+'  ·  '+t(trip.cup?'Road Cup':trip.regularity?names.rally:names[trip.mode])
    const preview=runs.preview(trip)
    const best=preview?.best
    const summary=trip.regularity?t('Target time')+'  '+clockFace(preview?.target||0):trip.mode==='sprint'?
      t('Gold')+'  '+clockFace(preview?.target || 0)+'   ·   '+gates(trip.legs[0].route).length+' '+t('gates') :
      trip.mode==='delivery'?t('Keep cargo intact'):label(trip.legs[0])
    info.textContent=summary+(best?'    /    '+t('Best')+'  '+score(trip,best):'')
    const lapSummary=()=>{
      const sheet=live&&lapReadout(live)
      if(!sheet)return
      if(sheet.best)row('★',t('Best lap'),clockFace(sheet.best))
      sheet.times.forEach((time,i)=>row(String(i+1),t('Lap')+' '+(i+1),clockFace(time)))
    }
    if (trip.cup&&!live?.ended){
      const race=runs.race
      content(hint,race?.finished?clockFace(race.clock)+'   ·   P'+race.place+' / 4   ·   '+t(live!.result!.grade):
        t('Non-contact race. Follow the gates and use the slipstream to accelerate.'))
      info.textContent=groupName(trip.cup,t)+'   ·   '+gates(trip.legs[0].route).length+' '+t('gates')
      cupDetails(list,runs,trip.cup,t,clockFace,d=>{division=d;render()})
      lapSummary()
      paintCourse()
      return
    }
    if (live?.touring){
      content(hint,t(live.result?'Cruise complete':'Steer, brake or accelerate to take over. No scores on a cruise.'))
      const a=trip.legs[0]
      row('◆',label(a),distanceLabel(a.route.length))
      content(info,t('Scenic cruise'))
      paintCourse()
      return
    }
    if (live) {
      const result=live.result
      content(hint,t(result?'Drive complete':live.ended?'Route expired':'In progress'))
      if (live.ended) content(info,t(live.ended==='newSource'?'The street network changed. Choose a fresh route.':'Unable to reconnect to the route.'))
      if (result) {
        content(info,t(result.improved?'New personal best':'Drive complete')+'   ·   '+score(trip,result.value))
        row('✓',t(result.grade),clockFace(result.seconds))
      }
      lapSummary()
      if (trip.mode==='delivery') row('%',t('Cargo condition'),Math.round(live.condition)+'%')
      if (trip.mode==='sprint' && runs.rival)row('◆',t('Ghost'),t(racers[runs.rival.type]))
      live.checks.forEach((gate,i)=>{
        const controls=trip.legs[0].route.controls
        const name=controls ? t(controls[i]?.label??'Finish line') :
          trip.mode==='sprint'?t('Checkpoint')+' '+(i+1):label(trip.legs[i])
        const diff=runs.split(i)
        const target=live.schedule?.splits[i]
        row(String(i+1),name,live.splits[i]?clockFace(live.splits[i])+(diff!==undefined?'  '+delta(diff):''):
          target!==undefined?clockFace(target):distanceLabel(gate.s))
      })
    } else if (trip.regularity && preview?.schedule) {
      content(hint,t('Hit each gate within ±0.6 s. Follow the suggested speed. Both early and late arrivals lose points.'))
      const route=trip.legs[0].route
      gates(route).forEach((p,i)=>{
        const marker=route.controls?.[i]?.label
        row(String(i+1),marker?t(marker):distanceLabel(p.s),clockFace(preview.schedule!.splits[i]))
      })
      if(best)row('★',t('Best'),score(trip,best))
    } else if (more) {
      content(hint,t(pin()&&!board?.pin?'The pin is outside the reachable streets.':activityHint.explore))
      rows.forEach((trip,i)=>row(trip===board?.pin?'◆':String(i+1),label(trip.legs[0]),distanceLabel(trip.length),()=>{
        index=i;render()
        const target=list.children[i] as HTMLElement
        target?.focus({preventScroll:true})
      },i===index))
    } else {
      content(hint,t(trip.note??activityHint[trip.mode]))
      const a=trip.legs[0]
      if (trip.mode==='sprint') {
        const ghost=!!preview?.ghost
        const choice=runs.racing(ghost)
        row('◆',t('Ghost'),t(racers[choice])+'  ↻',()=>{
          runs.cycle(ghost)
          render()
          list.querySelector('button')?.focus({preventScroll:true})
        },choice!=='off')
        list.querySelector('button')!.dataset.action='ghost'
        row('●',circuit?t('Starting grid'):street||t('Current position'),'0 m')
      }
      trip.legs.forEach((leg,i)=>row(trip.mode==='delivery'?String(i+1):'◆',label(leg),distanceLabel(leg.route.length)))
      if (trip.mode==='sprint') row('◷',t('Gold target'),clockFace(preview?.target || 0))
      else if (trip.mode==='delivery') row('◷',t('Delivery target'),clockFace(preview?.target || 0))
      if (a.route.length>0 && best) row('★',t('Best'),score(trip,best))
    }
    paintCourse()
  }
  function load() {
    request++
    board=undefined;index=0;loading=true
    render()
    // A travel-book jump can replace the entire network while the panel
    // is opening. Pausing the car still allows tile attachment and the
    // arrival snap. Wait for that real state, not the old departure.
    if(!runs.readyToPlan){
      waitingForRoads=performance.now()+(runs.position&&!runs.circuit?1100:7500)
      return
    }
    void planTrips()
  }
  async function planTrips(){
    waitingForRoads=0
    const token=request
    const data=await runs.offers(pin(),offset)
    if (request!==token || !modal.open) return
    loading=false;board=data
    if (!runs.circuit && data && !data.sprint && (stage==='sprint'||stage==='rally'||stage==='cup')) stage=data.delivery?'delivery':'explore'
    render()
  }
  for (const tab of tabs) tab.addEventListener('click',()=>{
    stage=tab.dataset.trip as Mode;index=0;list.scrollTop=0;render()
  },{signal})
  other.addEventListener('click',()=>{
    if (runs.active || stage==='drift'||runs.circuit) {runs.cancel();modal.close();return}
    offset++;void load()
  },{signal})
  button('cruise').addEventListener('click',()=>{
    if(selected&&!runs.active && runs.start(selected,true))modal.close()
  },{signal})
  retry.addEventListener('click',()=>{
    if(stage==='passes'?runs.startPassing():stage==='drift'?runs.startDrift():runs.retry()){modal.close();return}
    retry.hidden=true
    content(hint,t('The start is outside the current street network.'))
  },{signal})
  go.addEventListener('click',()=>{
    if (stage==='passes'){
      if(runs.passing?.ended){runs.cancel();stage='sprint';void load();return}
      if(runs.passing||runs.startPassing())modal.close()
      else content(hint,t('Traffic is unavailable on this road.'))
      return
    }
    if (stage==='drift'){
      if(runs.drift.round?.ended){runs.cancel();stage='sprint';void load();return}
      if(runs.drift.round || runs.startDrift())modal.close()
      return
    }
    if (runs.active?.stopped) { runs.cancel();offset++;void load();return }
    if (!runs.active && selected && !runs.start(selected)) {void load();return}
    modal.close()
  },{signal})
  button('close-drives').addEventListener('click',()=>modal.close(),{signal})
  modal.addEventListener('click',e=>{ if (e.target===modal) modal.close() },{signal})
  function iconFor(name:keyof typeof actionIcon|'drift'|'passes'|undefined,done=false) {
    const next=done?'check':name==='passes'?'road':name==='drift'?'steer':name?actionIcon[name]:'flag'
    if (next!==glyph) {turn.innerHTML=icon(next,18);glyph=next}
  }
  function showPassing(){
    const h=runs.passing!
    key.hidden=true
    subtitle.hidden=timer.hidden=false
    bar.hidden=!!h.ended
    const lost=h.flash>0&&h.last<0
    const done=h.ended==='done'
    subtitle.dataset.delta=lost?'late':h.flash>0?'early':''
    const change=lost?t('Chain lost'):h.flash>0?'+'+h.last+'  ·  '+t('Overtake'):t('Overtake')
    content(title,t(h.ended==='changed'?'Route expired':done?h.improved?'New personal best':'Drive complete':
      !h.elapsed?'Accelerate to start':change)+(h.elapsed&&!h.ended&&h.chain?'   ×'+h.chain:''))
    content(subtitle,done?t(h.grade??'Finish')+'  ·  '+t('Clean passes')+' '+h.passes:
      h.bank+' '+t('pts')+'  ·  '+t('Clean passes')+' '+h.passes)
    content(timer,h.ended?String(h.bank):clockFace(passTime-h.elapsed).slice(0,4))
    bar.style.transform=`scaleX(${(1-h.elapsed/passTime).toFixed(3)})`
    iconFor('passes',!!h.ended)
  }
  function showDrift(){
    const d=runs.drift,r=d.round
    const linked=d.chain>=12
    key.hidden=true
    timer.hidden=false
    subtitle.hidden=false
    bar.hidden=(!r&&!linked)||!!r?.ended
    const value=linked?Math.round(d.chain):d.last
    const lost=!linked && d.message==='Chain lost' && d.flash>0
    const phrase=linked?t('Drift')+'  ×'+d.multiple.toFixed(1):t(d.message)
    subtitle.dataset.delta=lost?'late':d.lit?'early':''
    if (r) {
      content(title,r.ended==='changed'?t('Route expired'):r.ended?t(r.improved?'New personal best':'Drive complete'):
        !r.elapsed?t('Accelerate to start'):d.lit?phrase+'   '+value:t('Drift')+'   '+t('Free route'))
      content(subtitle,r.ended?t(r.grade==='Finish'?'Round score':r.grade??'More drives'):t('Banked')+'   '+r.bank+(linked?'   ·   '+Math.round(Math.abs(d.angle))+'°':''))
      content(timer,r.ended?String(r.bank):clockFace(heatSeconds-r.elapsed).slice(0,4))
    } else {
      content(title,phrase)
      content(subtitle,linked?Math.round(d.distance)+' m  ·  '+Math.round(Math.abs(d.angle))+'°':t('Best chain')+'  '+d.best)
      content(timer,String(value))
    }
    bar.style.transform=`scaleX(${(linked?d.meter:r?1-r.elapsed/heatSeconds:0).toFixed(3)})`
    iconFor('drift',!!r?.ended)
  }
  function updateRun(s:Session,g:Guide) {
    const chart=s.trip.mode==='sprint'&&!g.lost?section.get(g.route,paint.grade):undefined
    const data=chart&&roadReading(chart,g.cursor),note=data?.next
    const meters=note?Math.max(0,note.entry-g.cursor):Infinity
    const show=!!note && meters<=Math.max(90,Math.abs(runs.position?.speed??0)*5.6)
      && g.direction!=='return' && g.cursor<g.route.length-12
    const call=note&&show?(note.rating?t(note.side==='left'?'Left bend':'Right bend')+' '+note.rating:
      t(note.side==='left'?'Hairpin left':'Hairpin right'))+(meters>=6?' · '+distanceLabel(meters):''):''
    const laps=lapReadout(s)
    const stintLabel=laps?t('Lap')+' '+laps.num+'/'+laps.count+' · S'+laps.sector:''
    if(s.touring){
      content(title,call||t('Scenic cruise'))
      content(timer,distanceLabel(Math.max(0,g.route.length-g.cursor)))
      content(subtitle,stintLabel|| (data && g.cursor>35?climbLabel(data.height,data.slope):t('Steer or brake to take over')))
      subtitle.dataset.delta=''
      bar.style.transform=`scaleX(${Math.min(1,g.cursor/g.route.length).toFixed(3)})`
      iconFor(show?note?.side:'drift')
      return
    }
    const delivery=s.trip.mode==='delivery'
    const progress=stintLabel||(s.stage+1)+'/'+s.checks.length
    const controls=s.leg.route.controls
    const detail=stintLabel?stintLabel+' · '+t(controls?.[s.stage]?.label??'Finish line'):controls?t(controls[s.stage]?.label??'Finish line')+' · '+progress:s.trip.mode==='sprint'?t('Gate')+' '+progress:
      (delivery ? t(s.stage===0?'Collect':'Deliver')+' · ' : '')+label(s.leg)
    content(title,!s.started?t('Accelerate to start'):s.hold>0?t('Stay stopped'):g.lost?t('Recalculating…'):
      (call||t(instruction[g.direction])+' · '+distanceLabel(g.distance)))
    const road=!controls&&g.street.name&&['left','right'].includes(g.direction)?' · '+label(g.street):''
    const diff=runs.split(s.stage-1)
    const split=diff!==undefined && s.elapsed-s.splits[s.stage-1]<4.7
    if(runs.race){
      const c=runs.race
      if(c.locked)content(title,t('Road Cup')+' · '+groupName(c.division,t))
      const gap=(c.gap<0?'−':'+')+distanceLabel(Math.abs(c.gap))
      content(subtitle,c.locked?t('Grid')+' · '+progress:c.drafting?t('Slipstream')+'  '+gap:
        split?t('Split')+' '+delta(diff!):gap+'  ·  '+progress+road)
      subtitle.dataset.delta=c.drafting||c.place===1?'early':''
      content(timer,'P'+c.place+' / 4')
      const cursor=s.redirect?s.progress:g.cursor/s.leg.route.length
      bar.style.transform=`scaleX(${Math.min(1,cursor).toFixed(3)})`
      iconFor(s.started?show?note?.side:g.direction:undefined)
      return
    }
    if(s.schedule){
      const target=s.schedule.splits[s.stage]
      const lead=s.schedule.read(s.redirect?s.goal.s-(s.redirect.length-g.cursor):g.cursor,s.elapsed)
      const d=split?diff!:lead.diff
      const onTime=Math.abs(d)<=allowance
      const pace=onTime?t('On time'):(d<0?t('Early'):t('Late'))+' '+Math.abs(d).toFixed(1)+' s'
      content(subtitle,g.lost?progress:split?t('Gate')+' '+s.stage+' · '+pace:
        s.started?lead.kmh+' km/h · '+pace:t('Regularity rally')+' · '+progress)
      subtitle.dataset.delta=onTime?'early':'late'
      const left=target-s.elapsed
      content(timer,(left>=0?'':'−')+clockFace(Math.abs(left)).slice(0,-1))
      const low=s.stage?s.schedule.splits[s.stage-1]:0
      bar.style.transform=`scaleX(${Math.max(0,Math.min(1,(s.elapsed-low)/(target-low))).toFixed(3)})`
      iconFor(s.started?show?note?.side:g.direction:undefined)
      return
    }
    subtitle.dataset.delta=!split?'':diff>0?'late':'early'
    const race=!s.started && runs.rival?t(racers[runs.rival.type])+' · ':''
    content(subtitle,split?t('Split')+'  '+delta(diff)+'   ·   '+detail:race+detail+road)
    content(timer,delivery && s.stage===1 ? Math.round(s.condition)+'%' :
      s.trip.mode==='explore'?distanceLabel(Math.max(0,g.goal.s-g.cursor)):clockFace(s.elapsed))
    bar.style.transform=`scaleX(${(s.hold>0?s.hold:s.progress).toFixed(3)})`
    iconFor(s.started?show?note?.side:g.direction:undefined)
  }
  return {
    get open() {return modal.open},
    selectCup(){stage='cup'},
    toggle(paused:boolean) {
      if (modal.open) { modal.close();return }
      show(paused)
      if (runs.active || runs.drift.round || runs.passing) { loading=false;render();return }
      offset=0
      if (pin()) stage='explore'
      void load()
    },
    street(name?:string,nameEn?:string) {street=language.chinese?name||'':nameEn||name||''},
    update(time:number) {
      if (time-lastDraw<65) return
      lastDraw=time
      if(waitingForRoads && modal.open && (runs.readyToPlan||performance.now()>=waitingForRoads)) void planTrips()
      const s=runs.active
      const race=runs.race
      open.classList.toggle('is-cup',!!race&&!s?.ended)
      lights.hidden=!race||!!s?.stopped||race.clock>.88
      if(race&&!lights.hidden){
        attr(lights,'data-step',String(race.countdown))
        content(countdown,race.countdown?String(race.countdown):t('Go!'))
      }
      const sliding=!s && !!(runs.drift.round || runs.drift.lit)
      open.classList.toggle('is-guiding',!!s || sliding || !!runs.passing)
      open.classList.toggle('is-cruising',!!s?.touring)
      key.hidden=!!s; timer.hidden=!s;bar.hidden=!s||s.stopped
      subtitle.hidden=!s&&!street
      if (!s||s.stopped)subtitle.dataset.delta=''
      if(runs.passing)showPassing()
      else if(sliding)showDrift()
      else if (!s) {
        content(title,t(runs.circuit?'Circuit day':'City drives'));content(subtitle,street);iconFor(undefined)
      } else if(s.result && race){
        content(title,t(race.place===1?'Winner':'Race results')+' · '+clockFace(s.result.seconds))
        content(subtitle,race.award?.unlocked?t('Unlocked')+' · '+t('cobalt'):
          race.award?'+'+race.award.gain+' '+t('pts')+' · '+t('Road Cup')+' '+race.award.total:t('Practice only'))
        content(timer,'P'+race.place+' / 4')
        iconFor(undefined,true)
      } else if (s.result || s.ended) {
        content(title,t(s.touring&&s.result?'Cruise complete':s.result?s.result.improved?'New personal best':'Drive complete':'Route expired'))
        content(subtitle,t(s.result?.grade || 'More drives'))
        content(timer,s.touring?'':s.result?score(s.trip,s.result.value):'')
        iconFor(undefined,true)
      } else updateRun(s,s.guide)
      attr(open,'aria-label',[t('City drives (J)'),title.textContent,subtitle.textContent].filter(Boolean).join(' · '))
    },
  }
}
