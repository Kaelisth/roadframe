import { Group,type Scene,type Camera } from 'three'
import type { LocalFrame } from '../../core/geo'
import { datum } from '../../map/daiba'
import { AssemblyLine } from '../assembly'
import { make,type Survey } from './build'
import { BayBasin } from '../bayBasin'
import { Skyline } from './glazing'
import { shorelineTrees } from './gardens'
import { shipping } from './shipping'
import { Yurikamome } from './yurikamome'
import { deckModel } from './fabrication'
import { spanModel } from './suspension'
import { atmospheres,type LightingPreset,type WeatherKind } from '../atmosphere'
import type { WaterFinish } from '../water'
import WorkerFactory from '../../workers/daibaWorker.ts?worker&inline'
import parkway from '../../data/atlas/daiba/parkway.bin?url'
import streets from '../../data/atlas/daiba/streets.bin?url'
import skyline from '../../data/atlas/daiba/towers.bin?url'
import inlet from '../../data/atlas/daiba/inlet.webp?url'
import basin from '../../data/atlas/daiba/water.bin?url'

export class TokyoBay {
  readonly root=new Group()
  private city=new Skyline()
  private clock={value:0}
  private night={value:0}
  private grove?:ReturnType<typeof shorelineTrees>
  private high=true
  private boats=shipping(this.root,this.night)
  private trains=new Yurikamome(this.root,this.night)
  private decks?:ReturnType<typeof deckModel>
  private span=spanModel(this.root,this.clock)
  private shop=new AssemblyLine<Survey>(()=>new WorkerFactory(),make)
  private disposed=false
  basin?:BayBasin
  get revision(){return 1+this.root.children.length+Number(!!this.basin?.loaded)}
  get ready(){return !!this.basin?.loaded&&this.city.blocks.length===2&&!!this.decks}
  constructor(scene:Scene,frame:LocalFrame,water?:WaterFinish) {
    this.root.name='Tokyo Bay · Route 11'
    this.rebase(frame)
    scene.add(this.root)
    const installs=[
      this.shop.build('decks',parkway).catch(()=>this.shop.build('decks')).then(g=>{
        if(this.disposed)return
        this.decks=deckModel(this.root,this.night,g)
        if(g.trees?.length)this.grove=shorelineTrees(this.root,g.trees,this.night,this.clock)
      }),
      this.shop.build('basin',basin).then(g=>{
        if(!this.disposed&&water)this.basin=new BayBasin(this.root,water,{mesh:g.meshes[0],field:inlet,tokyo:true})
      }),
      this.shop.build('towers',skyline).then(g=>{
        if(!this.disposed)this.city.add(this.root,g.meshes[0],false)
      }),
      this.shop.build('streets',streets).then(g=>{
        if(!this.disposed)this.city.add(this.root,g.meshes[0],true)
      }),
    ]
    void Promise.allSettled(installs).then(()=>this.shop.dispose())
  }
  prepareView(camera:Camera){
    this.grove?.prepareView(camera,this.high)
    this.decks?.prepareView(camera)
    this.trains.prepareView(camera)
    this.boats.prepareView(camera)
    this.span.prepareView(camera)
  }
  rebase(frame:LocalFrame){
    const p=datum(frame)
    this.root.position.set(p.x,0,p.z)
    this.root.scale.set(p.scale,1,p.scale)
  }
  update(x:number,z:number,preset:LightingPreset,weather:WeatherKind,dt:number,high:boolean,lights=-1){
    const p=this.root.position
    this.clock.value=(this.clock.value+dt)%896
    this.high=high
    this.night.value=atmospheres[preset].nightFactor
    this.decks?.update(high,lights)
    this.trains.update(dt,high)
    this.boats.update(dt,high)
    this.span.update(this.night.value,high)
    this.city.update(preset,weather)
    this.basin?.update(preset,weather,Math.hypot(x-p.x,z-p.z))
  }
  dispose(){
    this.disposed=true
    this.shop.dispose()
    this.basin?.dispose()
    this.city.dispose()
    this.grove?.dispose()
    this.boats.dispose()
    this.trains.dispose()
    this.decks?.dispose()
    this.span.dispose()
    this.root.removeFromParent()
    this.root.clear()
  }
}
