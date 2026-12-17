import { Group,type Camera,type Scene } from 'three'
import type { LocalFrame } from '../../core/geo'
import { chart } from '../../map/harbour'
import { BayBasin } from '../bayBasin'
import type { LightingPreset,WeatherKind } from '../atmosphere'
import type { WaterFinish } from '../water'
import { gardens } from './garden'
import { marina } from './flotilla'
import { raceFurniture } from './course'
import { cityFabric } from './blocks'
import { atmospheres } from '../atmosphere'
import { Paddock } from './paddock'
import inventory from '../../data/atlas/harbour/jardins.bin?url'
import moorings from '../../data/atlas/harbour/berths.bin?url'
import blocks from '../../data/atlas/harbour/blocks.bin?url'
import inlet from '../../data/atlas/harbour/inlet.webp?url'
import coast from '../../data/atlas/harbour/coast.bin?url'

export class Harbour {
  readonly root=new Group()
  basin?:BayBasin
  get revision(){return 1+this.root.children.length+Number(!!this.basin?.loaded)}
  get ready(){return !!this.basin?.loaded && !!this.works && !!this.releaseCity && !!this.releaseMarina && !!this.prune}
  prepareView(camera:Camera){
    this.works?.crowd.prepareView(camera)
    this.works?.prepareView(camera)
  }
  private night={value:0}
  private clock={value:0}
  private closed=false
  private shop=new Paddock()
  private releaseCity?:()=>void
  private prune?:()=>void
  private releaseMarina?:()=>void
  private works?:ReturnType<typeof raceFurniture>
  constructor(scene:Scene,frame:LocalFrame,water?:WaterFinish) {
    this.root.name='Monte Carlo · Port Hercule'
    this.rebase(frame)
    scene.add(this.root)
    // Keep partial coverage useful when any of the optional surveys
    // is unavailable. The independent course already has its road index.
    const tasks=[
      this.shop.build('stands').then(g=>{
        if(!this.closed)this.works=raceFurniture(this.root,this.night,this.clock,g)
      }),
      this.shop.build('blocks',blocks).then(g=>{
        if(!this.closed)this.releaseCity=cityFabric(this.root,this.night,g.meshes)
      }),
      this.shop.build('coast',coast).then(g=>{
        if(!this.closed&&water)this.basin=new BayBasin(this.root,water,{mesh:g.meshes[0],field:inlet})
      }),
      this.shop.build('marina',moorings).then(g=>{
        if(!this.closed)this.releaseMarina=marina(this.root,this.night,this.clock,g.meshes[0])
      }),
      this.shop.build('trees',inventory).then(g=>{
        if(!this.closed)this.prune=gardens(this.root,this.night,this.clock,g.meshes[0])
      }),
    ]
    void Promise.allSettled(tasks).then(()=>this.shop.dispose())
  }
  rebase(frame:LocalFrame) {
    const p=chart(frame)
    this.root.position.set(p.x,0,p.z)
    this.root.scale.set(p.scale,1,p.scale)
  }
  update(dt:number,x:number,z:number,preset:LightingPreset,weather:WeatherKind,high:boolean,lights:number){
    const position=this.root.position
    x=(x-position.x)/this.root.scale.x
    z=(z-position.z)/this.root.scale.z
    this.clock.value=(this.clock.value+dt)%4005
    this.night.value=atmospheres[preset].nightFactor
    this.works?.update(high,lights)
    this.works?.crowd.update(preset,weather,high)
    this.basin?.update(preset,weather,Math.hypot(x,z))
  }
  dispose(){
    this.root.removeFromParent()
    this.closed=true
    this.shop.dispose()
    this.prune?.()
    this.releaseMarina?.()
    this.works?.dispose()
    this.releaseCity?.()
    this.basin?.dispose()
    this.root.clear()
  }
}
