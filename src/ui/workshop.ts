import { Vector2,type WebGLRenderer } from 'three'
import { garage,models,type VehicleModel } from '../vehicle/garage'
import type { Finish } from '../vehicle/coupe'
import { type Build,type Alloy,type Rim,type Wrap, original,selection } from '../vehicle/options'
import type { Display,viewer } from '../garage/viewer'
import type { Room } from '../garage/hall'
import type { Focus } from '../garage/orbit'
import type { DriveSettingsActions, DriveSettingsState } from './driveSettings'
import { shopControls,shopLabel } from './workshopControls'
import { bindDrivingDialog } from './drivingDialog'
import './workshop.css'

export interface ShopActions {
  renderer?:WebGLRenderer
  output?:import('three/addons/postprocessing/OutputPass.js').OutputPass
  onBuild(spec:Build):void
  onPause():void
}

const hint='Drag to rotate. Pinch or scroll to zoom.'

export function bindWorkshop(root:HTMLElement,actions:ShopActions & DriveSettingsActions,
  signal:AbortSignal,t:(s:string)=>string,notify:(s:string)=>void) {
  const dialog=document.createElement('dialog')
  dialog.className='rf-showroom'
  dialog.setAttribute('aria-labelledby','rf-works-title')
  root.append(dialog)
  let bay:ReturnType<typeof viewer>|undefined,area:HTMLElement
  let events:AbortController|undefined,dirty=true
  let message=0
  const equipped=new Map<VehicleModel,Pick<Build,'wrap'|'rim'|'alloy'>>()
  const current=(model:VehicleModel)=>equipped.get(model)??selection(model)
  const renderer=actions.renderer
  const select=<T extends HTMLElement=HTMLElement>(key:string)=>dialog.querySelector<T>(key)!
  const done=()=>{
    events?.abort()
    events=undefined
    bay?.dispose()
    bay=undefined
    dialog.replaceChildren()
    root.classList.remove('rf-fitting')
    clearTimeout(message)
  }
  const show=bindDrivingDialog(dialog,signal,actions.onPause,done)
  signal.addEventListener('abort',()=>{done();dialog.remove()},{once:true})
  const fail=()=>{
    if(!dialog.open)return
    dialog.close()
    notify('Workshop unavailable')
  }
  function start(state:DriveSettingsState,paused:boolean) {
    if(dialog.open||!renderer||signal.aborted)return
    const abort=events=new AbortController(),opt={signal:abort.signal}
    dialog.innerHTML=shopControls(t,actions.passport)
    dialog.classList.add('rf-waiting')
    root.classList.add('rf-fitting')
    show(paused)
    dirty=true
    let page='shell'
    area=select('.rf-turntable')
    const rack=select('.rf-drawers'),slider=select<HTMLInputElement>('[type=range]')
    const hintNode=select('[data-read=hint]')
    const buttons=Array.from(dialog.querySelectorAll<HTMLButtonElement>('button'))
    const sheets=Array.from(dialog.querySelectorAll<HTMLElement>('[data-shelf]'))
    const field=(id:string,text:string)=>{select('[data-read="'+id+'"]').textContent=text}
    const prompt=(key:string)=>{
      clearTimeout(message)
      hintNode.textContent=t(key)
      if(key!==hint)message=window.setTimeout(()=>prompt(hint),2300)
    }
    prompt(hint)
    const build:Display={model:state.model,finish:state.finish,...current(state.model),
      headlights:false,brakes:false,steering:0,room:'frost'}
    const trial=new Map<VehicleModel,Build>()
    function update(){
      const v=garage[build.model]
      field('model',v.name)
      field('edition',t(v.title)+' · '+v.ratios.at(-1)+' km/h')
      field('steer',Math.round(build.steering*.46*180/Math.PI)+'°')
      for(const k of ['finish','wrap','rim','alloy','room'] as const){
        field(k,shopLabel(t,build[k]))
      }
      slider.value=String(Math.round(build.steering*100))
      for(const el of sheets)el.hidden=el.dataset.shelf!==page
      for(const b of buttons){
        const {option,pick,bay:name}=b.dataset
        if(pick) {
          const id=pick==='page'?page:pick==='angle'?bay?.orbit.focus:build[pick as keyof Display]
          b.setAttribute('aria-pressed',String(id===option))
        } else if(name==='headlights'||name==='brakes'||name==='spin'){
          if(name==='brakes'){
            const label=t(build.model==='vx'?'Air brake':'Brake lights')
            b.title=label
            b.setAttribute('aria-label',label)
            b.querySelector('span')!.textContent=label
          }
          b.setAttribute('aria-pressed',String(name==='spin'?!!bay?.orbit.revolving:build[name]))
        }
      }
      const params=[v.acceleration/13,v.brakes/20,v.grip/20,v.yaw/2.48]
      params.forEach((n,i)=>select('[data-performance="'+i+'"]').style.setProperty('--p',100*n+'%'))
      dialog.dataset.tone=build.room
      dialog.style.setProperty('--car',select('[data-option="'+build.finish+'"] i').style.getPropertyValue('--tint'))
    }
    const display=()=>{bay?.expose(build);update()}
    const choose=(name:VehicleModel)=>{
      const {model,finish,wrap,rim,alloy}=build
      trial.set(model,{model,finish,wrap,rim,alloy})
      const alt=trial.get(name)
      if(alt)Object.assign(build,alt)
      else Object.assign(build,current(name),{model:name})
      bay?.orbit.reset()
    }
    const snapshot=()=>{
      if(!bay||!renderer)return
      const size=renderer.getSize(new Vector2()),ratio=renderer.getPixelRatio()
      const width=state.quality==='high'?1920:1344,height=width*9/16
      try {
        renderer.setDrawingBufferSize(width,height,1)
        bay.frame(0,{width,height,left:0,top:0,right:width,bottom:height},true)
        const link=document.createElement('a')
        link.download='Roadframe-'+build.model+'-'+build.finish+'.png'
        link.href=renderer.domElement.toDataURL('image/png')
        link.click()
        prompt('Photo ready')
      }catch{prompt('Photo unavailable')}
      finally{renderer.setDrawingBufferSize(size.x,size.y,ratio);dirty=true}
    }
    for(const button of buttons){
      button.addEventListener('click',()=>{
        const {pick,option,bay:name}=button.dataset
        if(name==='leave'){dialog.close();return}
        if(!bay)return
        const orbit=bay.orbit
        if(name==='drive'){
          const {wrap,rim,alloy}=build
          equipped.set(build.model,{wrap,rim,alloy})
          actions.onBuild(build)
          dialog.close()
          return
        }
        if(name==='expose'){snapshot();return}
        if(name==='reset'){
          Object.assign(build,original,{steering:0})
          orbit.reset()
        }
        if(name==='in'||name==='out')orbit.scale(name==='in'?1.26:1/1.26)
        if(name==='spin'){
          if(!orbit.revolving&&orbit.focus==='wheel')orbit.reset()
          orbit.revolving=!orbit.revolving
        }
        if(name==='center')build.steering=0
        if(name==='headlights'||name==='brakes')build[name]=!build[name]
        switch(pick){
          case 'page':
            page=option!
            rack.scrollTop=0
            if(page==='rims')orbit.change('wheel')
            else if(orbit.focus==='wheel')orbit.change('hero')
            break
          case 'angle':orbit.change(option as Focus);break
          case 'model':choose(option as VehicleModel);break
          case 'finish':if(actions.passport.canUse(option!))build.finish=option as Finish;break
          case 'rim':build.rim=option as Rim;break
          case 'alloy':build.alloy=option as Alloy;break
          case 'wrap':build.wrap=option as Wrap;break
          case 'room':
            build.room=option as Room
            build.headlights=option==='carbon'
            break
        }
        display()
      },opt)
    }
    slider.addEventListener('input',()=>{build.steering=slider.valueAsNumber/100;display()},opt)
    dialog.addEventListener('keydown',e=>{
      if(e.altKey||e.metaKey||e.ctrlKey||e.defaultPrevented)return
      if(e.code==='KeyI'){e.preventDefault();if(!e.repeat)dialog.close();return}
      if(!bay || e.target===slider)return
      const orbit=bay.orbit
      if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
        if(e.target===area)orbit.pan(e.code==='ArrowLeft'?.156:-.156,0)
        else choose(models[(models.indexOf(build.model)+(e.code==='ArrowRight'?1:models.length-1))%models.length])
      }else if(e.code==='ArrowUp'||e.code==='ArrowDown')orbit.pan(0,e.code==='ArrowUp'?.069:-.069)
      else if(e.code==='Equal'||e.code==='Minus')orbit.scale(e.code==='Equal'?1.152:1/1.152)
      else return
      display();e.preventDefault()
    },opt)

    const touches=new Map<number,{x:number;y:number}>()
    const span=()=>{
      const [a,b]=touches.values()
      return a&&b?Math.hypot(a.x-b.x,a.y-b.y):0
    }
    area.addEventListener('pointerdown',e=>{
      if(!bay||touches.size>=2||e.button!==0)return
      touches.set(e.pointerId,{x:e.clientX,y:e.clientY})
      area.setPointerCapture(e.pointerId)
      area.focus({preventScroll:true})
    },opt)
    area.addEventListener('pointermove',e=>{
      if(!bay)return
      const prev=touches.get(e.pointerId)
      if(!prev)return
      const dx=e.clientX-prev.x,dy=e.clientY-prev.y,prior=span()
      prev.x=e.clientX;prev.y=e.clientY
      if(prior>5 && span()>5)bay.orbit.scale(span()/prior)
      else if(touches.size===1){
        const scale=4.9/Math.max(285,Math.min(1150,area.clientWidth))
        bay.orbit.pan(-dx*scale,dy*scale*.68)
      }
      if(!dirty){update();dirty=true}
    },opt)
    for(const type of ['pointerup','pointercancel','lostpointercapture'] as const)
      area.addEventListener(type,e=>touches.delete(e.pointerId),opt)
    area.addEventListener('wheel',e=>{
      if(!bay)return
      e.preventDefault()
      bay.orbit.scale(Math.exp(-e.deltaY*(e.deltaMode===0?.0013:.04)))
      update()
    },{...opt,passive:false})
    update()
    // An offline lazy chunk must never trap a player behind the loading veil.
    const timeout=window.setTimeout(fail,12000)
    abort.signal.addEventListener('abort',()=>clearTimeout(timeout),{once:true})
    void import('../garage/viewer').then(mod=>{
      clearTimeout(timeout)
      if(abort.signal.aborted||!dialog.open)return
      bay=mod.viewer(renderer,state.quality==='high',state.city.driveSide,actions.output)
      display()
    }).catch(()=>{if(!abort.signal.aborted)fail()})
  }
  return {
    start,
    get open(){return dialog.open},
    close(){if(dialog.open)dialog.close()},
    frame(dt:number){
      if(!bay||!dialog.open)return false
      const {left,top,right,bottom}=area.getBoundingClientRect()
      try{
        bay.frame(dt,{left,top,right,bottom,width:innerWidth,height:innerHeight},dirty)
        dirty=false
        dialog.classList.remove('rf-waiting')
        return true
      }catch{fail();return false}
    },
  }
}
