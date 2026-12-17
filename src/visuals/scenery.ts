import type { TileStream } from '../map/stream'
import type { Scene, Camera } from 'three'
import { promenade } from '../map/eastRiver'
import { Quarter } from './quarter'
import { atmospheres } from './atmosphere'
import { WORLD_SIZE, type LocalFrame } from '../core/geo'
import { sights, type Sight } from '../map/sights'
import type { WeatherKind, LightingPreset } from './atmosphere'
import type { Exhibit } from './exhibits'

/** Hold no GPU resources for distant sights. Even the terrain grids and
 * construction recipes load on demand and can fail independently of the city. */
export class Scenery {
  private anchors:{site:Sight;x:number;z:number;scale:number}[]=[]
  private current?:Exhibit
  private skyline?:import('./horizon').Horizon
  private disposed=false
  private module?:typeof import('./exhibits')
  private loading=false
  private readonly quarter:Quarter
  constructor(private scene:Scene, private frame:LocalFrame,private stream:TileStream) {
    this.quarter=new Quarter(scene,frame)
    this.rebase()
    void import('./horizon').then(({Horizon})=>{
      if (!this.disposed) this.skyline=new Horizon(this.scene,this.frame,this.stream.buildingAtlas)
    },()=>{})
  }
  rebase() {
    this.skyline?.rebase()
    this.quarter.rebase()
    this.anchors=sights.map(site=>({
      site,...this.frame.toLocal(site.lon,site.lat),
      scale:this.frame.tileSize(0)/(WORLD_SIZE*Math.cos(site.lat*Math.PI/180)),
    }))
    if (this.anchors.some(a=>Math.hypot(a.x,a.z)<a.site.radius+2000)&&!this.loading&&!this.module) {
      this.loading=true
      void import('./exhibits').then(mod=>{ this.module=mod },()=>{}).finally(()=>{this.loading=false})
    }
    this.place()
  }
  private place() {
    const anchor=this.anchors.find(a=>a.site===this.current?.site)
    if (!anchor || !this.current) return
    this.current.root.position.set(anchor.x,anchor.site.id==='brooklyn'?promenade:0,anchor.z)
    this.current.root.scale.set(anchor.scale,1,anchor.scale)
    this.current.rebase(this.frame)
  }
  get baseMap(){return this.quarter.baseMap}
  get baseMapRadius(){return this.quarter.baseMapRadius}
  get auxiliary(){return this.quarter.auxiliary}
  get revision(){return this.quarter.revision}
  get field(){return this.quarter.field}
  castShadows(field:import('./travellingShade').TravellingShade){this.quarter.castShadows(field)}
  prepareView(camera:Camera,shade?:import('./soilShade').SoilShade) {this.skyline?.prepareView(camera);this.quarter.prepareView(camera,shade)}
  update(x:number,z:number,allow:boolean,preset:LightingPreset,weather:WeatherKind,city:string,revision:number,dt:number,high=true) {
    if (this.disposed) return 0
    this.quarter.update(x,z,allow,dt,atmospheres[preset].nightFactor,weather==='rain',high)
    this.skyline?.update(allow?city:'',x,z,preset,weather)
    const point=allow ? this.anchors.find(a=>
      (a.x-x)**2+(a.z-z)**2<(a.site.radius+(this.current?.site===a.site?100:0))**2
    ) : undefined
    if (this.current?.site!==point?.site) {
      this.current?.dispose()
      this.current=undefined
      if (!point) return 0
      if (!this.module) return 0
      this.current=new this.module.Exhibit(point.site,!!this.stream.grade?.relief?.volcano)
      this.place()
      this.scene.add(this.current.root)
      if (this.current.relief) this.scene.add(this.current.relief.mesh)
    }
    if (!point||!this.current) return 0
    this.current.riverside(this.scene,this.stream,this.frame,revision)
    const range=Math.hypot(x-point.x,z-point.z)
    this.current.update(preset,weather,dt,high,range)
    return point.site.clarity*Math.min(1,Math.max(0,(point.site.radius-range)/370))
  }
  dispose() {
    this.disposed=true
    this.quarter.dispose()
    this.current?.dispose()
    this.current=undefined
    this.skyline?.dispose()
    this.skyline=undefined
  }
}
