import { Vector3 } from 'three'
import type { CoastWatch } from '../game/coastWatch'
import { IslandWalk,lookouts } from '../game/islandWalk'
import type { AnalogDrive,PadCommand } from '../vehicle/gamepad'
import { icon } from './icons'
import './walk.css'

const eye=`<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
  <path d="M4.5 8.6 6 4h3l.8 3h4.4l.8-3h3l1.5 4.6M2 14l2.5-5.4 4.9 1.1 1.4 5.9m11.2-1.6-2.5-5.4-4.9 1.1-1.4 5.9M10.3 13h3.4"/>
  <circle cx="6.3" cy="15.9" r="4.4"/><circle cx="17.7" cy="15.9" r="4.4"/></svg>`
const hiker=`<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
  <circle cx="14" cy="4" r="1.6"/><path d="m5 21 5-6 2-7-5 1-2 4m7-5 3 4 4 1m-9 1 5 2 1 5M20 9l-2 12"/></svg>`
const blocked=['KeyB','KeyC','KeyJ','KeyG','KeyL','KeyI','KeyV','KeyR','KeyQ','KeyH','Slash']
const walking=['KeyW','KeyS','KeyA','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight']
const put=(element:HTMLElement,v:string)=>{if(element.textContent!==v)element.textContent=v}

interface Link {
  book:CoastWatch
  silent:()=>boolean
  toggleAudio:()=>void
  enabled:()=>boolean
  enter:()=>boolean
  leave:()=>void
  picture:()=>void
  lighting:()=>void
}

export function bindWalk(root:HTMLElement,link:Link){
  const control=new AbortController(),signal=control.signal
  const zh=()=>document.documentElement.lang.startsWith('zh')
  const say=(en:string,cn:string)=>zh()?cn:en
  const opener=document.createElement('button')
  opener.className='rf-walk-open'
  opener.type='button'
  opener.dataset.action='walk'
  opener.setAttribute('aria-keyshortcuts','F')
  opener.innerHTML=hiker+'<span></span><kbd>F</kbd>'
  opener.hidden=true
  root.append(opener)
  const panel=document.createElement('section')
  panel.className='rf-walk'
  panel.hidden=true
  root.append(panel)
  const held=new Set<string>()
  let walker:IslandWalk|undefined
  let drag:{x:number; y:number; id:number}|undefined
  let ok=false,seen=-1,ticker=0
  const point=new Vector3()
  function clear(){
    drag=undefined
    held.clear()
  }
  const button=(key:string,content:string,label:string,shortcut='')=>`<button type="button" data-trail="${key}" title="${label}" aria-label="${label}" ${shortcut?`aria-keyshortcuts="${shortcut}"`:''}>${content}</button>`
  function setup() {
    panel.setAttribute('aria-label',say('Eldhusøya walk','埃尔胡斯岛步道'))
    panel.innerHTML=`<div class="rf-walk-view" aria-hidden="true">
      <div class="rf-binoculars"></div>
      <div class="rf-find">${icon('center',19)}<i></i></div>
      <div class="rf-scope"><i></i><svg width="76" height="76" viewBox="0 0 76 76"><circle cx="38" cy="38" r="34" pathLength="1"/></svg></div>
    </div>
    <header><div class="rf-watch">
      <div><strong>ELDHUSØYA</strong><span data-walk="metres"></span></div>
      <div class="rf-watch-tape"><i></i>${lookouts.map(l=>`<b style="left:${l.s/7}%"></b>`).join('')}</div>
      <div><span>${say('COAST WATCH','海岸观察')}</span><span data-walk="count"></span></div>
    </div>
    <div class="rf-walk-tools">
      ${button('light',icon('day',18),say('Time of day','时段'),'T')}
      ${button('audio',icon('mute',18),say('Sound','声音'),'M')}
      ${button('shoot',icon('camera',19),say('Take a photo','摄影模式'),'K')}
      ${button('leave',icon('car',19)+'<span>'+say('Return','上车')+'</span>',say('Return to the car','回到车上'),'F')}
    </div></header>
    <output aria-live="polite" class="rf-field">
      <b></b><span></span>
    </output>
    <div class="rf-hike-pad">
      <div class="rf-step">
        ${button('back',icon('down',22),say('Walk back','向后走'),'S')}
        ${button('forward',icon('up',22),say('Walk','向前走'),'W')}
        ${button('boost',icon('boost',20),say('Run','快跑'),'Shift')}
      </div>
      <div class="rf-hike-keys"><kbd>W S</kbd>${say('Walk','步行')}<kbd>Shift</kbd>${say('Run','快跑')}<kbd>A D</kbd>${say('Look','环视')}</div>
      <div class="rf-hike-tools">
        ${button('auto',hiker+'<span></span><kbd>E</kbd>',say('Auto walk','自动步行'),'E')}
        ${button('scope',eye+'<span>'+say('Binoculars','望远镜')+'</span><kbd>Space</kbd>',say('Binoculars','望远镜'),'Space')}
      </div>
    </div>`
  }
  function ref<T extends HTMLElement=HTMLElement>(selector:string){return panel.querySelector<T>(selector)!}
  function instrument(){
    const output=ref('output'),scope=ref('.rf-scope'),target=ref('.rf-find')
    const ring=panel.querySelector('circle[pathLength]')!
    const progress=ref('.rf-watch-tape i'),flags=[...panel.querySelectorAll('.rf-watch-tape b')]
    const counter=ref('[data-walk=count]'),distance=ref('[data-walk=metres]')
    const head=ref('output b'),text=ref('output span')
    const travel=ref('[data-trail=auto]'),toggle=ref('[data-trail=scope]')
    const status=ref('[data-trail=auto] span'),speaker=ref('[data-trail=audio]')
    return (w:IslandWalk,dt:number)=>{
      const on=!link.silent()
      if(speaker.getAttribute('aria-pressed')!==String(on)){
        speaker.innerHTML=icon(on?'speaker':'mute',18)
        speaker.setAttribute('aria-pressed',String(on))
      }
      const count=w.book.count,focus=w.at,here=focus>=0,next=w.next
      const recorded=here&&w.book.seen(focus)
      const showTarget=here&&!recorded
      const index=here?focus:next.index
      const name=zh()?lookouts[index].zh:lookouts[index].en
      const d=Math.round(w.distance)
      put(distance,d+' / '+Math.round(w.path.length)+' m')
      put(counter,count+' / 3')
      progress.style.width=(100*w.distance/w.path.length)+'%'
      flags.forEach((node,i)=>node.classList.toggle('visited',w.book.seen(i)))
      travel.setAttribute('aria-pressed',String(w.auto))
      toggle.setAttribute('aria-pressed',String(w.scope))
      put(status,w.auto?say('Stop','停下'):say('Auto walk','自动步行'))
      panel.classList.toggle('using-scope',w.scope)
      target.hidden=!showTarget
      scope.hidden=!w.scope
      output.classList.toggle('won',w.book.complete)
      ticker=Math.max(0,ticker-dt)
      if(ticker>0&&seen>=0){
        put(head,w.book.complete?say('Aurora paint unlocked','已解锁 · 极光青车漆'):say('Sight confirmed','已记录'))
        put(text,lookouts[seen].title+'   ·   '+count+' / 3')
      }else if(showTarget){
        put(head,name+'  ·  '+Math.round(w.range)+' m')
        const lock=w.scope&&Math.hypot(w.yawError,w.pitchError)<.057
        put(text,!w.scope?say('Open binoculars to identify','打开望远镜，寻找目标'):lock?
          say('Hold steady','停下并保持对准'):say('Drag to centre the ring','拖动视野，将标记移到正中'))
        const f=Math.min(innerHeight*4,innerHeight*.5/Math.tan(w.eye.fov*Math.PI/360))
        const x=f*Math.tan(Math.max(-1.42,Math.min(1.42,w.yawError)))
        const y=-f*Math.tan(Math.max(-1.24,Math.min(1.24,w.pitchError)))
        const rx=innerWidth*(w.scope?.32:.418),ry=innerHeight*.234
        target.style.transform=`translate(${Math.max(-rx,Math.min(rx,x))}px,${Math.max(-ry,Math.min(ry,y))}px)`
        put(ref('.rf-find i'),Math.abs(x)>rx?(x>0?'›':'‹'):Math.abs(y)>ry?(y>0?'⌄':'⌃'):'')
        target.classList.toggle('locked',lock)
      }else if(w.book.complete){
        put(head,say('All three sights logged','三处观察点已集齐'))
        put(text,say('Aurora available in the garage','可在车库选用「极光青」'))
      }else{
        put(head,w.auto?say('Walking to ','正在前往 · ')+name:(recorded?say('Logged. Next · ','已记录，下一站 · '):say('Next · ','下一站 · '))+
          (zh()?lookouts[next.index].zh:lookouts[next.index].en))
        put(text,Math.round(next.distance)+' m  ·  '+(w.auto?say('Stops at the viewpoint','到达观察点后自动停下'):say('Drag to look around','拖动可环视')))
      }
      ring.setAttribute('stroke-dasharray',w.dwell+' 1')
    }
  }

  let paint:ReturnType<typeof instrument>|undefined
  function enter(){
    if(walker||!ok||!link.enabled()||!link.enter())return
    walker=new IslandWalk(link.book)
    clear()
    setup()
    seen=-1;ticker=0
    paint=instrument()
    paint(walker,0)
    opener.hidden=true
    panel.hidden=false
    root.classList.add('rf-hiking')
    ref('button[data-trail=auto]').focus({preventScroll:true})
  }
  function leave(){
    if(!walker)return
    walker=undefined
    paint=undefined
    clear()
    panel.hidden=true
    panel.replaceChildren()
    root.classList.remove('rf-hiking','rf-clean')
    link.leave()
  }
  opener.addEventListener('click',enter,{signal})
  panel.addEventListener('click',e=>{
    if(!walker||!link.enabled())return
    const item=(e.target as Element).closest<HTMLElement>('[data-trail]')
    switch(item?.dataset.trail){
      case 'auto':walker.toggleAuto();break
      case 'scope':walker.binoculars();break
      case 'leave':leave();break
      case 'light':link.lighting();break
      case 'audio':link.toggleAudio();break
      case 'shoot':clear();link.picture();break
    }
  },{signal})
  // Capture before the driving input listeners. Never steal keystrokes
  // in a dialog or while editing coordinates and API keys.
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey||e.defaultPrevented||!link.enabled())return
    if((e.target as Element|null)?.closest?.('input,select,textarea,[contenteditable]'))return
    if(!walker){
      if(ok&&e.code==='KeyF'&&!e.repeat){e.preventDefault();enter()}
      return
    }
    if(e.code==='KeyK'){clear();return}
    const close=e.code==='KeyF'||e.code==='Escape'
    if(!close&&!walking.includes(e.code)&&!['Space','KeyE'].includes(e.code)&&!blocked.includes(e.code))return
    e.preventDefault();e.stopImmediatePropagation()
    if(e.repeat)return
    if(close)leave()
    else if(e.code==='Space')walker.binoculars()
    else if(e.code==='KeyE')walker.toggleAuto()
    else if(e.code==='KeyR')walker.centre()
    else if(walking.includes(e.code))held.add(e.code)
  },{signal,capture:true})
  window.addEventListener('keyup',e=>held.delete(e.code),{signal})
  const release=()=>{clear();if(walker)walker.auto=false}
  window.addEventListener('blur',release,{signal})
  document.addEventListener('visibilitychange',release,{signal})
  const steps=new Map<number,string>()
  panel.addEventListener('pointerdown',e=>{
    if(e.button!==0||!walker||!link.enabled())return
    const key=(e.target as Element).closest<HTMLElement>('[data-trail]')?.dataset.trail
    const code=key==='back'?'KeyS':key==='forward'?'KeyW':key==='boost'?'ShiftLeft':undefined
    if(code){
      held.add(code)
      steps.set(e.pointerId,code)
    }else if(key||drag)return
    else drag={id:e.pointerId,x:e.clientX,y:e.clientY}
    panel.setPointerCapture(e.pointerId)
    e.preventDefault()
  },{signal})
  panel.addEventListener('pointermove',e=>{
    if(!walker||!drag||drag.id!==e.pointerId)return
    const scale=(walker.scope?.548:1.817)/Math.min(867,innerWidth)
    walker.turnBy((drag.x-e.clientX)*scale,(e.clientY-drag.y)*scale)
    drag.x=e.clientX;drag.y=e.clientY
  },{signal})
  function end(e:PointerEvent){
    if(drag?.id===e.pointerId)drag=undefined
    const code=steps.get(e.pointerId)
    if(code){held.delete(code);steps.delete(e.pointerId)}
  }
  for(const key of ['pointerup','pointercancel','lostpointercapture'] as const)panel.addEventListener(key,end,{signal})
  const down=(a:string,b:string)=>Number(held.has(a)||held.has(b))
  return {
    get active(){return walker},
    point,leave,enter,
    pad(input:PadCommand){
      if(!walker)return
      if(input==='camera')walker.binoculars()
      if(input==='pause'||input==='walk')leave()
      if(input==='recenter')walker.centre()
      if(input==='shiftUp')walker.toggleAuto()
    },
    offer(visible:boolean){
      ok=visible
      opener.hidden=!visible||!!walker
      if(visible)put(opener.querySelector('span')!,say('Island walk','环岛步行'))
    },
    update(dt:number,time:number,axis?:AnalogDrive){
      if(!walker)return
      const steer=down('KeyD','ArrowRight')-down('KeyA','ArrowLeft')
      const pedal=Number(held.has('KeyW'))-Number(held.has('KeyS'))
      const award=walker.update(dt,time,pedal||axis?.pedal||0,!!down('ShiftLeft','ShiftRight')||!!axis?.boost,
        steer||axis?.pan||axis?.steering||0,Number(held.has('ArrowUp'))-Number(held.has('ArrowDown'))||axis?.tilt||0)
      if(award!==undefined){ticker=4.7;seen=award}
      paint?.(walker,dt)
    },
    dispose(){clear();steps.clear();control.abort();root.classList.remove('rf-hiking');opener.remove();panel.remove()},
  }
}
