import type { VehicleModel } from './garage'

const upshifts = [8.5, 15, 22, 29]
const ratios = [3.35, 2.25, 1.65, 1.30, 1.04]

/** Shaft speed in RPM. Different downshift points keep the engine from hunting on a threshold. */
export function engineNote(speed: number, throttle: number, previousGear: number) {
  const v = Math.abs(speed)
  let gear = previousGear
  while (gear < upshifts.length && v > upshifts[gear]) gear++
  while (gear && v < upshifts[gear - 1] - 1.8) gear--
  if (speed < -.1) gear = 0
  const rpm = 810 + v * ratios[gear] * 91 + throttle * (125 + 740 * Math.exp(-v / 4))
  return { gear, rpm: Math.min(6100, rpm) }
}

/** Rolling speed in km/h at the tachometer's red line. Every ratio is
 * referenced to the same collision and rolling radius as the exterior. */
const transmissions={
  f6:     {line:9200,cut:.085,ratios:[44,64,82,102,124]},
  r4:     {line:6550,cut:.117,ratios:[31,51,74,98,122]},
  gt:     {line:6500,cut:.143,ratios:[37,59,82,105,127]},
  apex:   {line:6900,cut:.096,ratios:[42,62,81,102,124]},
  spyder: {line:6600,cut:.161,ratios:[34,56,80,104,132]},
  s72:    {line:6020,cut:.236,ratios:[35,57,83,107,130]},
}
export type ShiftStatus='off'|'stopped'|'redline'|'limit'|'busy'|'shifted'
export interface TachReading {
  /** Zero-based forward ratio, independent of the reverse indicator. */
  gear:number
  rpm:number
  line?:number
  manual:boolean
  light:boolean
  coupling:number
}

export function gearText(speed:number,throttle:number,note:Pick<TachReading,'gear'> & {manual?:boolean}){
  if(speed<-.1)return 'R'
  if(note.manual)return 'M'+String(note.gear+1)
  return Math.abs(speed)<.1&&!throttle?'N':String(note.gear+1)
}

/** Sequential five-speed with automatic launch clutch. One authoritative
 * rotating shaft drives sound, the HUD and both kinds of cabin. */
export class Gearbox {
  private model: keyof typeof transmissions='gt'
  private cut=0
  private fraction=0
  private wasAutomatic=true
  private coupledRPM=810
  readonly reading:TachReading={gear:0,rpm:810,manual:false,light:false,coupling:1}
  selected=false
  assisted=false
  get manual(){return this.selected&&!this.assisted}

  configure(model:VehicleModel) {
    this.model=model
    this.reading.line=transmissions[model].line
    this.wasAutomatic=true
  }
  reset() {
    this.cut=0
    this.coupledRPM=this.model==='f6'?1740:810
    this.fraction=0
    this.wasAutomatic=true
    Object.assign(this.reading,{gear:0,rpm:this.coupledRPM,light:false,manual:this.manual,coupling:1})
  }
  setManual(selected:boolean,speed:number) {
    this.selected=selected
    this.wasAutomatic=true
    this.update(speed,0,0)
  }
  shift(direction:1|-1,speed:number):ShiftStatus {
    if(!this.manual)return 'off'
    if(speed<.72)return 'stopped'
    if(this.cut>0)return 'busy'
    const {ratios,cut}=transmissions[this.model]
    const index=this.reading.gear+direction
    if(index<0 || index>=ratios.length)return 'limit'
    if(speed*3.6>ratios[index]*.993)return 'redline'
    this.cut=cut
    this.reading.gear=index
    this.reading.light=false
    this.reading.coupling=0
    return 'shifted'
  }
  get limit(){return transmissions[this.model].ratios[this.reading.gear]/3.6}
  get multiplier(){
    // Short gears offer more tractive effort. A tall gear at low speed
    // labours, without stalling if the player forgets to downshift.
    const t=Math.min(1,this.fraction)
    const curve=.48+.60*Math.sin(Math.PI*Math.min(.95,t*.79))
    return this.reading.coupling*curve*(1.105-this.reading.gear*.084)
  }
  get coast(){return .98+1.78*this.fraction*this.fraction*this.reading.coupling}
  update(speed:number,load:number,dt:number) {
    const n=this.reading
    n.manual=this.manual
    if(this.model==='f6' && (!n.manual||speed<-.1)){
      // Rev from the same measured wheel speed as the sequential shifter.
      // Separate downshift thresholds keep an automatic lift from hunting.
      const {line,cut,ratios}=transmissions.f6
      const start=n.gear,v=Math.max(0,speed)*3.6
      while(n.gear<4&&v>ratios[n.gear]*.953)n.gear++
      while(n.gear>0&&v<ratios[n.gear-1]*.813)n.gear--
      if(v<3)this.cut=0
      else if(n.gear!==start)this.cut=cut
      this.cut=Math.max(0,this.cut-dt)
      const rate=Math.abs(speed)*3.6/ratios[n.gear]
      const idle=1740+load*2090*Math.max(0,1-Math.abs(speed)/5.3)
      const rpm=Math.min(line,Math.max(idle,rate*line))
      this.coupledRPM+=(rpm-this.coupledRPM)*(1-Math.exp(-dt*(this.cut?24:39)))
      n.rpm=this.coupledRPM
      n.coupling=Math.max(0,1-this.cut/cut*1.44)
      n.light=false;this.wasAutomatic=true
      return
    }
    if(!n.manual || speed<-.1){
      const note=engineNote(speed,load,n.gear)
      n.gear=note.gear
      this.coupledRPM=n.rpm=note.rpm
      n.light=false;n.coupling=1;this.cut=0;this.wasAutomatic=true
      return
    }
    const {line,cut,ratios}=transmissions[this.model]
    if(this.wasAutomatic){
      n.gear=0
      while(n.gear<4 && speed*3.6>ratios[n.gear]*.89)n.gear++
      this.wasAutomatic=false
    }
    if(speed<.72){n.gear=0;this.cut=0}
    this.fraction=Math.max(0,speed/this.limit)
    this.cut=Math.max(0,this.cut-dt)
    const bite=Math.max(0,1-this.cut/cut*2)
    n.coupling=bite*bite*(3-2*bite)
    const idle=this.model==='f6'?1740+load*2090*Math.max(0,1-speed/5.3):860+load*1200*Math.max(0,1-speed/5.3)
    // Release the clutch on a lift, then blip to the new shaft speed.
    const actual=Math.min(line,Math.max(idle,this.fraction*line))
    this.coupledRPM+=(actual-this.coupledRPM)*(1-Math.exp(-dt*(this.cut>0?23:37)))
    n.rpm=this.coupledRPM
    n.light=this.fraction>=.898 && !this.cut && n.gear<4
  }
}
