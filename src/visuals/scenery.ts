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
  private port?:import('./harbour/town').Harbour
  private riviera?:typeof import('./harbour/town')
  private meeting=false
  private harbourLoad?:number
  private atlantic?:import('./atlantic/coast').AtlanticCoast
  private coastKit?:typeof import('./atlantic/coast')
  private coastPending=false
  private tokyo?:import('./daiba/bay').TokyoBay
  private tokyoKit?:typeof import('./daiba/bay')
  private tokyoPending=false
  private bay?:import('./baySpan').BaySpan
  private bayRecipe?:typeof import('./baySpan')
  private bayPending=false
  private skyline?:import('./horizon').Horizon
  private disposed=false
  private module?:typeof import('./exhibits')
  private loading=false
  private readonly quarter:Quarter
  constructor(private scene:Scene, private frame:LocalFrame,private stream:TileStream,
    private cloud?:import('./march').CloudShadow,private sun?:import('three').Vector3) {
    this.quarter=new Quarter(scene,frame,stream.sightline)
    this.rebase()
    void import('./horizon').then(({Horizon})=>{
      if (!this.disposed) this.skyline=new Horizon(this.scene,this.frame,this.stream.buildingAtlas,this.sun)
    },()=>{})
  }
  rebase() {
    this.port?.rebase(this.frame)
    this.tokyo?.rebase(this.frame)
    this.atlantic?.rebase(this.frame)
    this.bay?.rebase(this.frame)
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
  get coast(){return this.atlantic}
  get inlet(){return this.atlantic?.loaded??this.bay?.basin?.loaded??this.port?.basin?.loaded??this.tokyo?.basin?.loaded??false}
  get baseMap(){return this.inlet?(this.atlantic??this.bay??this.port??this.tokyo)!.root:this.quarter.baseMap}
  get baseMapRadius(){return this.inlet?12000:this.quarter.baseMapRadius}
  get auxiliary(){return this.quarter.auxiliary}
  get arrivalReady(){return (!this.stream.circuit&&!this.stream.atlantic) || !!this.atlantic?.ready || !!this.port?.ready || !!this.tokyo?.ready || (this.harbourLoad!==undefined&&performance.now()-this.harbourLoad>3650)}
  get revision(){return this.quarter.revision+(this.atlantic?.revision??this.port?.revision??this.tokyo?.revision??0)*1000000}
  get field(){return this.quarter.field}
  castShadows(field:import('./travellingShade').TravellingShade){this.quarter.castShadows(field)}
  prepareView(camera:Camera,shade?:import('./soilShade').SoilShade) {this.atlantic?.prepareView(camera);this.tokyo?.prepareView(camera);this.port?.prepareView(camera);this.skyline?.prepareView(camera);this.quarter.prepareView(camera,shade)}
  update(x:number,z:number,allow:boolean,preset:LightingPreset,weather:WeatherKind,city:string,revision:number,dt:number,high=true,lights=-1) {
    if (this.disposed) return 0
    this.quarter.update(x,z,allow,dt,atmospheres[preset].nightFactor,weather==='rain',high)
    const express=!!this.stream.circuit&&this.stream.circuit!=='monaco'
    this.skyline?.update(allow&&!express&&!this.stream.atlantic?city:'',x,z,preset,weather,high)
    let clarity=0
    if(allow&&city==='san-francisco'){
      if(!this.bayRecipe&&!this.bayPending){
        this.bayPending=true
        void import('./baySpan').then(mod=>{this.bayRecipe=mod},()=>{})
      }
      if(this.bayRecipe){
        this.bay??=new this.bayRecipe.BaySpan(this.scene,this.frame,this.stream.water)
        this.bay.basin?.update(preset,weather,Math.hypot(x-this.bay.root.position.x,z-this.bay.root.position.z))
        clarity=this.bay.update(dt,x,z,atmospheres[preset].nightFactor,high)
      }
    }else if(this.bay){
      this.bay.dispose()
      this.bay=undefined
    }
    if(allow&&this.stream.atlantic){
      if(!this.coastKit&&!this.coastPending){
        this.coastPending=true
        void import('./atlantic/coast').then(mod=>this.coastKit=mod,()=>{})
      }
      if(this.coastKit){
        this.atlantic??=new this.coastKit.AtlanticCoast(this.scene,this.frame,this.stream.water,this.cloud,this.sun)
        this.atlantic.update(x,z,preset,weather,dt,high)
        clarity=1
      }
    }else if(this.atlantic){
      this.atlantic.dispose()
      this.atlantic=undefined
    }
    if(this.stream.circuit||this.stream.atlantic)this.harbourLoad??=performance.now()
    else this.harbourLoad=undefined
    if(allow&&express){
      if(!this.tokyoKit&&!this.tokyoPending){
        this.tokyoPending=true
        void import('./daiba/bay').then(mod=>this.tokyoKit=mod,()=>{})
      }
      if(this.tokyoKit){
        this.tokyo??=new this.tokyoKit.TokyoBay(this.scene,this.frame,this.stream.water)
        this.tokyo.update(x,z,preset,weather,dt,high,lights)
        clarity=1
      }
    }else if(this.tokyo){
      this.tokyo.dispose()
      this.tokyo=undefined
    }
    if(allow&&this.stream.circuit==='monaco'){
      if(!this.riviera&&!this.meeting){
        this.meeting=true
        void import('./harbour/town').then(mod=>this.riviera=mod,()=>{})
      }
      if(this.riviera){
        this.port??=new this.riviera.Harbour(this.scene,this.frame,this.stream.water)
        this.port.update(dt,x,z,preset,weather,high,lights)
        clarity=1
      }
    }else if(this.port){
      this.port.dispose()
      this.port=undefined
    }
    const point=allow&&!express ? this.anchors.find(a=>
      (a.x-x)**2+(a.z-z)**2<(a.site.radius+(this.current?.site===a.site?100:0))**2
    ) : undefined
    const marin=point?.site.id==='gate'?this.stream.grade?.marin:undefined
    if (this.current?.site!==point?.site||this.current?.marin!==marin) {
      this.current?.dispose()
      this.current=undefined
      if (!point) return 0
      if (!this.module) return 0
      this.current=new this.module.Exhibit(point.site,!!this.stream.grade?.relief?.volcano,marin)
      this.place()
      this.scene.add(this.current.root)
      if (this.current.relief) this.scene.add(this.current.relief.mesh)
    }
    if (!point||!this.current) return clarity
    this.current.riverside(this.scene,this.stream,this.frame,revision)
    const range=Math.hypot(x-point.x,z-point.z)
    this.current.update(preset,weather,dt,high,range)
    return Math.max(clarity,point.site.clarity*Math.min(1,Math.max(0,(point.site.radius-range)/370)))
  }
  dispose() {
    this.disposed=true
    this.atlantic?.dispose()
    this.atlantic=undefined
    this.port?.dispose()
    this.port=undefined
    this.bay?.dispose()
    this.bay=undefined
    this.tokyo?.dispose()
    this.tokyo=undefined
    this.quarter.dispose()
    this.current?.dispose()
    this.current=undefined
    this.skyline?.dispose()
    this.skyline=undefined
  }
}
