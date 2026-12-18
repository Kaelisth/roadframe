import { Group,Vector3,type Scene,type Camera } from 'three'
import type { LocalFrame } from '../../core/geo'
import { coastChart } from '../../map/fv64'
import { AssemblyLine } from '../assembly'
import { CloudShadow } from '../march'
import { make,type Survey } from './survey'
import { lightField,skerries,type Lighting } from './skerries'
import { fittings } from './fabrication'
import { norseWater } from './norwegianSea'
import type { WeatherKind,LightingPreset } from '../atmosphere'
import type { WaterFinish } from '../water'
import WorkerFactory from '../../workers/coastalWorker.ts?worker&inline'
import margins from '../../data/norway/paving.bin?url'
import villages from '../../data/norway/cottages.bin?url'
import { rookery } from './fulmars'
import { cutter } from './trawler'
import { parked } from './parked'
import { heath,heathRows } from './heath'
import { SoilShade } from '../soilShade'
import { readPacked } from '../../map/archive'
import vegetation from '../../data/norway/heath.bin?url'
import islands from '../../data/norway/hustadvika.bin?url'

export class AtlanticCoast {
  readonly root=new Group()
  private shop=new AssemblyLine<Survey>(()=>new WorkerFactory(),make)
  private land?:ReturnType<typeof skerries>
  private tide?:ReturnType<typeof norseWater>
  private spans?:ReturnType<typeof fittings>
  private birds=rookery(this.root)
  private craft:ReturnType<typeof cutter>
  private cars?:ReturnType<typeof parked>
  private forest?:ReturnType<typeof heath>
  private controller=new AbortController()
  private shade=new SoilShade()
  private light:Lighting
  private dead=false
  seconds=0
  get revision(){return 1+this.root.children.length}
  get loaded(){return !!this.land}
  get ready(){return this.loaded&&!!this.spans}
  constructor(scene:Scene,frame:LocalFrame,water?:WaterFinish,shadow=new CloudShadow(),sun=new Vector3(1,1,0).normalize()){
    this.root.name='Atlanterhavsvegen · FV64'
    this.light=lightField(shadow,sun,this.shade)
    this.craft=cutter(this.root,this.light)
    this.cars=parked(this.root,this.light)
    this.rebase(frame)
    scene.add(this.root)
    const decks=this.shop.build('steel').then(g=>{if(!this.dead)this.spans=fittings(this.root,this.light,g)})
    const installs=[
      decks,
      Promise.all([decks,this.shop.build('paving',margins)]).then(([,g])=>{
        if(!this.dead)this.spans?.pavement(g)
      }),
      readPacked(vegetation,this.controller.signal).then(bytes=>{
        if(!this.dead)this.forest=heath(this.root,this.light,heathRows(bytes))
      }),
      Promise.all([decks,this.shop.build('village',villages)]).then(([,g])=>{
        if(!this.dead)this.spans?.village(g)
      }),
      this.shop.build('islands',islands).then(({meshes,shore})=>{
        if(this.dead||!water||!shore)return
        this.land=skerries(this.root,meshes[0],this.light)
        this.tide=norseWater(this.root,shore,water,this.light)
      }),
    ]
    void Promise.allSettled(installs).then(()=>this.shop.dispose())
  }
  rebase(frame:LocalFrame){
    const p=coastChart(frame)
    this.root.position.set(p.x,0,p.z)
    this.root.scale.set(p.scale,1,p.scale)
  }
  prepareView(camera:Camera){
    this.spans?.prepareView(camera)
    this.cars?.prepareView(camera,this.light.uniforms.high.value)
    if(!this.forest)return
    const high=this.light.uniforms.high.value
    this.forest.prepareView(camera,high)
    if(high&&camera.layers.isEnabled(0))this.shade.receive(camera,this.root)
  }
  update(x:number,z:number,preset:LightingPreset,weather:WeatherKind,dt:number,high:boolean){
    const p=this.root.position,scale=this.root.scale.x
    this.seconds+=dt
    this.light.update(preset,weather,high)
    this.craft.advance(this.seconds)
    this.birds.step(this.seconds,(x-p.x)/scale,(z-p.z)/scale,high,this.light.uniforms.night.value)
    this.land?.update(high)
    this.forest?.step(dt)
    if(high)this.shade.setSun(this.light.uniforms.sun.value,preset+weather,preset==='night'?0:weather==='clear'?1:.46)
    else if(this.shade.map.value)this.shade.release()
    this.spans?.update(high)
    this.tide?.update((x-p.x)/scale,(z-p.z)/scale,high)
  }
  dispose(){
    this.dead=true
    this.controller.abort()
    this.shade.release()
    this.forest?.dispose()
    this.cars?.dispose()
    this.birds.dispose()
    this.craft.dispose()
    this.shop.dispose()
    this.land?.dispose()
    this.spans?.dispose()
    this.tide?.dispose()
    this.root.removeFromParent()
  }
}
