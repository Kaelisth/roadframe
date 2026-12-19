import { Group, type Scene } from 'three'
import { flotilla } from './flotilla'
import { Banks } from './banks'
import type { TileStream } from '../map/stream'
import { goldenGate, brooklynBridge, lakeBridge, pontIena } from './bridges'
import { eiffelTower, tokyoTower } from './towers'
import { Structure } from './structure'
import { iena } from '../map/sights'
import { atmospheres } from './atmosphere'
import { LocalFrame } from '../core/geo'
import type { MarinProfile } from '../map/marin'
import { Highlands } from './highlands'
import type { Sight } from '../map/sights'
import type { LightingPreset, WeatherKind } from './atmosphere'

export class Exhibit {
  readonly root=new Group()
  relief?:Highlands
  private banks?:Banks
  private boats?:ReturnType<typeof flotilla>
  private parts:ReturnType<Structure['join']>
  constructor(readonly site:Sight,survey=false,readonly marin?:MarinProfile) {
    this.root.name=site.name
    this.root.rotation.y=site.yaw
    const m=new Structure()
    if (site.id==='gate') goldenGate(m,marin)
    if (site.id==='brooklyn') brooklynBridge(m)
    if (site.id==='fuji') lakeBridge(m)
    if (site.id==='tokyo-tower') tokyoTower(m)
    if (site.id==='eiffel') {
      eiffelTower(m)
      const p=new LocalFrame(site.lon,site.lat).toLocal(iena.lon,iena.lat)
      const c=Math.cos(site.yaw),s=Math.sin(site.yaw)
      m.offset(p.x*c-p.z*s,p.x*s+p.z*c)
      pontIena(m)
      m.offset(0,0)
    }
    this.parts=m.join(this.root)
    if ((site.id==='fuji'&&!survey)||site.id==='gate') this.relief=new Highlands(site.id,!!marin)
  }
  rebase(frame:LocalFrame) {
    this.banks?.invalidate()
    this.relief?.rebase(frame)
  }
  riverside(scene:Scene,stream:TileStream,frame:LocalFrame,revision:number) {
    if (this.site.id==='fuji'&&stream.grade?.relief?.volcano) {
      this.boats?.dispose()
      this.boats=undefined
      this.banks?.dispose()
      this.banks=undefined
      this.relief?.dispose()
      this.relief=undefined
      return
    }
    this.boats??=flotilla(this.root,this.site.id)
    // The East River uses a tree census and lidar crowns, not a
    // generated tree belt running across the bare piers.
    if (this.site.id==='tokyo-tower'||this.site.id==='gate'||this.site.id==='brooklyn') return
    this.banks??=new Banks(scene)
    this.banks.refresh(stream.activeTiles(),frame,revision,this.site.id)
  }
  update(preset:LightingPreset,weather:WeatherKind,dt=0,high=true,range=0) {
    if(this.site.id==='brooklyn')this.parts.reduced(range>1180,!high||range>766)
    this.boats?.update(dt,atmospheres[preset].nightFactor)
    this.relief?.light(preset,weather)
    this.parts.light(atmospheres[preset].nightFactor)
  }
  dispose() {
    this.boats?.dispose()
    this.banks?.dispose()
    this.parts.dispose()
    this.relief?.dispose()
    this.root.removeFromParent()
  }
}
