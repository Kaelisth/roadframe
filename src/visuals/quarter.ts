import type { Group, Scene, Camera } from 'three'
import { WORLD_SIZE, type LocalFrame } from '../core/geo'
import { precincts } from '../map/woodland'
import { SPAWN } from '../core/geo'
import { EXCURSIONS,ROAD_TRIPS } from '../core/cities'
import { sights } from '../map/sights'
import { midtown } from '../map/avenues'

interface Stage {
  shopfronts?:boolean
  baseMapRadius?:number
  auxiliary?:import('./secondary').AuxRender
  root:Group
  field?:import('./groundLight').LampField
  update(dt:number,night:number,rain:boolean,high:boolean,x:number,z:number):void
  castShadows?(field:import('./travellingShade').TravellingShade):void
  prepareView?(camera:Camera):void
  dispose():void
}
type Builder=()=>Stage
const places=[
  ...EXCURSIONS.filter(c=>c.id==='fuji').map(site=>({...site,range:2670,
    load:()=>import('./kawaguchi').then(m=>()=>m.kawaguchi(site)),
  })),
  ...ROAD_TRIPS.map(site=>({...site,range:site.id==='monument'?5450:site.id==='furka'?3590:2630,load:()=>import('./backcountry').then(m=>()=>m.backcountry(site))})),
  ...precincts.map(({id,site,radius})=>({
    ...site,range:id==='san-francisco'?1820:radius+(id==='eiffel'?510:282),
    load:()=>import('./boulevards').then(m=>()=>m.boulevards(id)),
  })),
  {...SPAWN,range:1020,load:()=>import('./hachikoShops').then(m=>m.hachikoShops)},
  {...sights[1],range:1890,load:()=>import('./harbour').then(m=>m.harbour)},
  {...midtown,range:1170,load:()=>import('./broadway').then(m=>m.broadway)},
]

/** One high-detail city precinct in memory. A dynamic import caches code
 * only, so a late response can never reattach a city that was left behind. */
export class Quarter {
  private readonly recipes=new Map<number,Builder|null>()
  private readonly anchors=places.map(site=>({...site,x:0,z:0,scale:1}))
  private stage?:Stage
  private current=-1
  revision=0
  constructor(private scene:Scene,private frame:LocalFrame,private sightline?:import('./sightline').Sightline){ this.rebase() }
  rebase() {
    for (const a of this.anchors) {
      const {x,z}=this.frame.toLocal(a.lon,a.lat)
      a.x=x;a.z=z
      a.scale=this.frame.tileSize(0)/(WORLD_SIZE*Math.cos(a.lat*Math.PI/180))
    }
    this.position()
  }
  private position() {
    if (!this.stage) return
    const a=this.anchors[this.current]
    this.stage.root.position.set(a.x,0,a.z)
    this.stage.root.scale.set(a.scale,1,a.scale)
  }
  update(x:number,z:number,allow:boolean,dt:number,night:number,rain:boolean,high:boolean) {
    let next=-1,best=1
    if(allow)for (const [i,a] of this.anchors.entries()){
      const relative=((a.x-x)**2+(a.z-z)**2)/(a.scale*a.range+(this.current===i?100:0))**2
      if(relative<best){next=i;best=relative}
    }
    if(next!==this.current) this.dispose()
    if (next<0) return
    if(!this.stage) {
      const make=this.recipes.get(next)
      if (make===null) return
      if (!make) {
        this.recipes.set(next,null)
        void this.anchors[next].load().then(recipe=>{this.recipes.set(next,recipe)},()=>{})
        return
      }
      this.current=next
      this.stage=make()
      if(this.stage.shopfronts)this.sightline?.shopfronts(this.stage.root)
      this.revision++
      this.position()
      this.scene.add(this.stage.root)
    }
    const a=this.anchors[next]
    this.stage.update(dt,night,rain,high,(x-a.x)/a.scale,(z-a.z)/a.scale)
  }
  get baseMap(){
    if(this.stage?.baseMapRadius)return this.stage.root
  }
  get baseMapRadius(){return this.stage?.baseMapRadius??0}
  get auxiliary(){return this.stage?.auxiliary}
  get field(){return this.stage?.field}
  castShadows(field:import('./travellingShade').TravellingShade){this.stage?.castShadows?.(field)}
  prepareView(camera:Camera,shade?:import('./soilShade').SoilShade) {
    this.stage?.prepareView?.(camera)
    shade?.receive(camera,this.stage?.root)
  }
  dispose() {
    if(this.stage)this.revision++
    this.stage?.dispose()
    this.stage=undefined
    this.current=-1
  }
}
