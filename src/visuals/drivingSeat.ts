import type { PerspectiveCamera,Scene } from 'three'
import type { LightingPreset } from './atmosphere'
import type { VehicleModel } from '../vehicle/garage'

export interface DrivingSeat {
  session?:import('../game/session').Session
  body?:import('three').Group
  onboard?:import('./cabin/tripmaster').Onboard
  tach?:import('../vehicle/gearbox').TachReading
  dt:number;model:VehicleModel;side:1|-1
  wingAngle?:number
  steering:number;speed:number;throttle:number;braking:boolean
  cruise:boolean;preset:LightingPreset;wipe:number
}

type Seat=typeof import('./cabin/binnacle')
export class InteriorView {
  private module?:Seat
  private pending=false
  private disposed=false
  private rig?:ReturnType<Seat['binnacle']>
  constructor(private readonly scene:Scene){}
  get auxiliary(){return this.rig?.render}
  update(camera:PerspectiveCamera,drive?:DrivingSeat){
    if(this.disposed)return false
    if(!drive || this.rig && (drive.model!==this.rig.model||drive.side!==this.rig.side)){
      this.rig?.dispose()
      this.rig=undefined
    }
    if(!drive)return false
    if(!this.module) {
      if(!this.pending){
        this.pending=true
        void import('./cabin/binnacle').then(mod=>{if(!this.disposed)this.module=mod},()=>{})
      }
      return false
    }
    this.rig??=this.module.binnacle(this.scene,drive.model,drive.side)
    this.rig.update(camera,drive)
    return true
  }
  dispose(){
    this.disposed=true
    this.rig?.dispose()
    this.rig=this.module=undefined
  }
}
