import {
  Color, DirectionalLight, HalfFloatType, HemisphereLight, Scene,
  UnsignedByteType, WebGLRenderTarget, type WebGLRenderer,
} from 'three'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { Coupe } from '../vehicle/coupe'
import type { Build } from '../vehicle/options'
import { buildHall, rooms, type Room } from './hall'
import { turntable } from './floor'
import { Orbit, type Aperture } from './orbit'

export interface Display extends Build {
  room:Room
  headlights:boolean
  brakes:boolean
  steering:number
}

export function renderSize(w:number,h:number,dpr:number,high:boolean) {
  const limit=high?2_120_000:1_020_000
  const ratio=Math.min(dpr||1,high?2:1.25,Math.sqrt(limit/(w*h)),4096/Math.max(w,h))
  return {w:Math.max(2,Math.round(w*ratio)),h:Math.max(2,Math.round(h*ratio))}
}

/** Isolated light rig, common renderer. No second WebGL context, render
 * loop, world simulation or streaming window is opened for an inspection. */
export function viewer(renderer:WebGLRenderer,high:boolean,side:1|-1,shared?:OutputPass) {
  const hdr=renderer.extensions.has('EXT_color_buffer_float')||renderer.extensions.has('EXT_color_buffer_half_float')
  const scene=new Scene(),orbit=new Orbit()
  scene.name='Roadframe · vehicle studio'
  const rig=buildHall()
  const platform=turntable(hdr)
  const hero=new Coupe(true)
  const key=new DirectionalLight(),edge=new DirectionalLight(),bounce=new HemisphereLight()
  const image=new WebGLRenderTarget(2,2,{type:hdr?HalfFloatType:UnsignedByteType,
    samples:high?Math.min(4,renderer.capabilities.maxSamples):0})
  // Three's FullScreenQuad shares a single geometry between all passes.
  // Retiring a temporary output would also invalidate the city VAOs.
  const output=shared??new OutputPass()
  image.texture.name='Workshop · negative'
  scene.background=new Color(0x11171f)
  scene.add(rig.group,platform.floor,hero.body,hero.wheels,key,edge,bounce)
  key.position.set(-3.3,4.56,-1.4)
  edge.position.set(2.27,1.48,2.42)
  let last:Display|undefined
  let environment:WebGLRenderTarget|undefined
  let refresh=true,dirty=true,previousSize='',disposed=false
  function expose(s:Display) {
    if(s.room!==last?.room){
      refresh=true
      const f=rooms[s.room]
      rig.light(f)
      key.color.set(f.key)
      key.intensity=f.energy*2.27
      edge.color.set(f.edge)
      edge.intensity=f.energy*2.68
      bounce.color.set(f.sky)
      bounce.groundColor.set(f.deck)
      bounce.intensity=f.energy*(hdr?.814:1.28)
      scene.environmentIntensity=.783
    }
    hero.configure(s.model,side,s)
    hero.setFinish(s.finish)
    hero.setNightFactor(s.headlights?1:0)
    hero.setBraking(s.brakes)
    // In the parked exhibit the brake switch demonstrates the deployed air brake.
    if(s.model==='vx')hero.foil.position.set(s.brakes?.213:0,s.brakes?.787:0)
    hero.animateWheels(s.steering,0)
    platform.lights(rooms[s.room],s.brakes,s.headlights,s.model==='r4'?2.066:2.224,s.steering)
    last={...s}
    dirty=true
  }
  function frame(dt:number,box:Aperture,force=false) {
    if(!last || disposed || !box.width || !box.height)return false
    const moved=orbit.advance(dt)
    const stamp=[box.width,box.height,box.left,box.top,box.right,box.bottom,window.devicePixelRatio].join(':')
    if(!moved && !dirty && !force && stamp===previousSize)return false
    previousSize=stamp
    orbit.place(box,last.model)
    const {w,h}=renderSize(box.width,box.height,window.devicePixelRatio,high)
    image.setSize(w,h)
    const rt=renderer.getRenderTarget(),oldExposure=renderer.toneMappingExposure
    const shadow=renderer.shadowMap.enabled,auto=renderer.autoClear
    try{
      renderer.info.reset()
      renderer.shadowMap.enabled=false
      renderer.autoClear=true
      renderer.toneMappingExposure=rooms[last.room].exposure
      if(hdr && refresh){
        scene.environment=null
        environment?.dispose()
        environment=undefined
        platform.floor.visible=hero.body.visible=hero.wheels.visible=false
        environment=rig.prefilter(renderer,scene)
        scene.environment=environment.texture
        platform.floor.visible=hero.body.visible=hero.wheels.visible=true
      }
      refresh=false
      rig.group.visible=false
      platform.paint(renderer,scene,orbit.camera,w,h)
      rig.group.visible=true
      renderer.setRenderTarget(image)
      renderer.render(scene,orbit.camera)
      const screen=output.renderToScreen
      const source=output.material.uniforms.tDiffuse
      const prior=source.value
      output.renderToScreen=true
      try{output.render(renderer,image,image,dt,false)}
      finally{output.renderToScreen=screen;source.value=prior}
      dirty=false
      return true
    }finally{
      rig.group.visible=platform.floor.visible=hero.body.visible=hero.wheels.visible=true
      renderer.toneMappingExposure=oldExposure
      renderer.shadowMap.enabled=shadow
      renderer.autoClear=auto
      renderer.setRenderTarget(rt)
    }
  }
  function dispose(){
    if(disposed)return
    disposed=true
    scene.environment=null
    environment?.dispose()
    image.dispose()
    if(!shared)output.dispose()
    hero.dispose()
    rig.dispose()
    platform.dispose()
    scene.clear()
  }
  return {orbit,frame,expose,dispose}
}
