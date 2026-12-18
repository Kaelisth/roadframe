import { CanvasTexture, Mesh, SRGBColorSpace, type Scene, type Vector3 } from 'three'
import { opponents, type Race, type Competitor } from '../game/race'
import { readPacked } from '../map/archive'
import type { Grade } from '../map/grade'
import type { TravellingShade } from '../visuals/travellingShade'
import { gridFinish,unpackGrid } from './gridModels'
import { setIncline } from './attitude'
import formulaUrl from '../data/formula.bin?url'
import gridUrl from '../data/grid.bin?url'

function plaques(){
  const board=document.createElement('canvas')
  board.width=256
  board.height=576
  const g=board.getContext('2d')!
  g.textAlign='center'
  for(const pilot of opponents){
    g.fillStyle='#060e1a'
    g.fillRect(8,6,240,180)
    g.fillStyle=pilot.tint
    g.fillRect(11,9,234,37)
    g.fillStyle='#101723'
    g.font='900 23px sans-serif'
    g.fillText('RF    /    '+pilot.name.toUpperCase(),128,36)
    g.fillStyle='#faf8ee'
    g.font='italic 900 153px sans-serif'
    g.fillText(String(pilot.number).padStart(2,'0'),119,166,205)
    g.translate(0,192)
  }
  const texture=new CanvasTexture(board)
  texture.colorSpace=SRGBColorSpace
  texture.anisotropy=4
  return texture
}

const sat=(n:number)=>Math.max(0,Math.min(1,n))
function fleet(scene:Scene,open:boolean,bytes?:ArrayBuffer){
  const panels=unpackGrid(bytes,open)
  const plates=plaques()
  const grid=opponents.map((_,id)=>{
    // Each draw can select a separate index range of the same BufferGeometry.
    const geometry=panels[open?0:id]
    const trim=gridFinish(id as Competitor,plates,!!bytes,open)
    const mesh=new Mesh(geometry,trim.material)
    mesh.name='Road Cup · '+opponents[id].name
    mesh.receiveShadow=true
    const full=geometry.userData.full
    if(full)mesh.onBeforeRender=(renderer,_,camera)=>{
      const reduced=!camera.layers.isEnabled(0) || camera.position.distanceTo(mesh.position)>
        Math.abs(camera.projectionMatrix.elements[5])*(renderer.domElement.height<620?18:28)
      if(reduced)geometry.setDrawRange(full,geometry.index!.count-full)
      else geometry.setDrawRange(0,full)
    }
    mesh.layers.enable(1)
    mesh.visible=false
    scene.add(mesh)
    return {mesh,...trim}
  })
  return {grid,plates,panels}
}

/** Created on the first event only. Closing an event aborts an in-flight
 * packet and releases all three GPU meshes, also on restarts and teleports. */
export class RaceCars {
  private open=false
  private load?:AbortController
  private parts?:ReturnType<typeof fleet>
  constructor(private scene:Scene){}
  private async request(signal:AbortSignal){
    const bytes=await readPacked(this.open?formulaUrl:gridUrl,signal,3_500_000).catch(()=>undefined)
    if(signal.aborted)return
    try {this.parts=fleet(this.scene,this.open,bytes)}
    catch { this.parts=fleet(this.scene,this.open) }
  }
  update(race:Race|undefined,player:Vector3,eye:Vector3,night:number,grade?:Grade,open=false){
    if(open!==this.open){this.dispose();this.open=open}
    if(!race){if(this.load)this.dispose();return}
    if(!this.load){
      this.load=new AbortController()
      void this.request(this.load.signal).catch(()=>{ /* The route and radar stay playable. */ })
    }
    if(!this.parts)return
    for(const c of race.cars){
      const {mesh,light,motion}=this.parts.grid[c.id]
      const height=c.y+(c.absolute?0:grade?.elevation(c.x,c.z)??0)
      const x=c.x-player.x,z=c.z-player.z,dx=eye.x-player.x,dz=eye.z-player.z
      // Fade only if a car cuts through the player or fills the chase
      // camera. Adjacent side-by-side racing should stay fully opaque.
      const alpha=sat((240-Math.hypot(x,z))/70)
      const t=sat((x*dx+z*dz)/Math.max(.1,dx*dx+dz*dz))
      const ddx=x-t*dx,ddz=z-t*dz
      const a=Math.cos(c.heading),b=Math.sin(c.heading)
      const clear=Math.hypot((ddx*a+ddz*b)/1.87,(ddx*b-ddz*a)/3.1,
        (height-player.y-(eye.y-player.y)*t)/1.45)
      const cover=sat((clear-.48)/.55)
      const retire=c.finish===undefined?1:sat(1-(race.clock-c.finish)*1.52)
      light.set(night,+c.braking,alpha*cover*retire,light.w)
      mesh.visible=light.z>.015
      if(!mesh.visible)continue
      mesh.position.set(c.x,height,c.z)
      setIncline(mesh.rotation,c.absolute?undefined:grade,c.x,c.z,-c.heading)
      if(c.y>1 || Math.abs(c.pitch)>.015)mesh.rotation.x+=c.pitch
      motion.set(c.spin,c.steer-.86*c.roll,c.roll,c.braking?-.024:.003)
    }
  }
  castShadows(shade:TravellingShade){
    if(!this.parts)return
    for(const {mesh,light} of this.parts.grid)if(mesh.visible){
      shade.vehicle(mesh.position.x,mesh.position.z,-mesh.rotation.y,light.z,this.open?'f6':undefined)
    }
  }
  dispose(){
    this.load?.abort()
    this.load=undefined
    if(!this.parts)return
    for(const {mesh} of this.parts.grid){
      mesh.removeFromParent()
      mesh.material.dispose()
    }
    for(const panel of this.parts.panels)panel.dispose()
    this.parts.plates.dispose()
    this.parts=undefined
  }
}
