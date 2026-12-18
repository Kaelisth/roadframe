import { driverEye } from '../vehicle/singleSeater'
import { exposure } from '../map/bayBridge'
import { elevated, type Crossing } from '../map/eastRiver'
import { PerspectiveCamera, Vector3 } from 'three'

export type CameraMode = 'chase' | 'cockpit' | 'tiltshift'

/** Compose each scenic departure for its actual bearing and elevation. At
 * walking speed the same camera eases back into the normal driving rig. */
const viewpoints:Record<string,{fov:number;eye:number;side:number;lead:number;rise:number;back:number}>={
  shuto:{fov:54,eye:1.843,side:-1.44,lead:1.24,rise:.42,back:7.98},
  meiji:{fov:57,eye:1.874,side:1.632,lead:1.5,rise:.87,back:7.63},
  paris:{fov:64,eye:1.61,side:0,lead:0,rise:1.65,back:6.93},
  'bay-bridge':{fov:51,eye:2.43,side:2.26,lead:.5,rise:.64,back:8.06},
  rainbow:{fov:49,eye:1.816,side:-1.839,lead:.92,rise:.34,back:7.385},
  shibaura:{fov:55,eye:2.351,side:1.548,lead:.794,rise:.174,back:7.355},
  monaco:{fov:54,eye:1.739,side:-2.21,lead:1.52,rise:-.514,back:6.674},
  skyway:{fov:48,eye:2.26,side:-2.21,lead:.58,rise:.53,back:8.66},
  eastbound:{fov:56,eye:1.64,side:1.53,lead:1.04,rise:.09,back:7.86},
  embarcadero:{fov:52,eye:1.85,side:-2.34,lead:.9,rise:.78,back:8.11},
  hyde:{fov:53,eye:2.35,side:1.6,lead:.75,rise:-.33,back:7.71},
  'nob-hill':{fov:52,eye:2.48,side:-2.24,lead:.86,rise:-.79,back:7.42},
  'rocky-creek':{fov:53,eye:3.46,side:-3.59,lead:.65,rise:-1.48,back:6.94},
  belvedere:{fov:35.7,eye:2.04,side:-1.61,lead:.58,rise:.94,back:11.44},
  tenjo:{fov:55,eye:2.83,side:1.71,lead:.71,rise:.16,back:8.32},
  gletsch:{fov:53.2,eye:2.56,side:-1.57,lead:.68,rise:.23,back:8.41},
  furka:{fov:45,eye:2.34,side:1.45,lead:.9,rise:.03,back:8.88},
  monument:{fov:18,eye:2.7,side:-.57,lead:1.13,rise:.03,back:23.68},
  bixby:{fov:55,eye:3.28,side:-4.91,lead:.64,rise:-1.38,back:6.13},
  iroha:{fov:57,eye:2.17,side:1.53,lead:.8,rise:-.58,back:6.97},
  gate:{fov:62,eye:1.77,side:-1.48,lead:.87,rise:.57,back:6.77},
  'manhattan-bridge':{fov:56,eye:1.98,side:1.42,lead:.72,rise:-.21,back:7.39},
  brooklyn:{fov:60,eye:1.76,side:-1.57,lead:.84,rise:.21,back:6.52},
  fuji:{fov:49,eye:2.36,side:2.46,lead:.52,rise:-.56,back:7.35},
  eiffel:{fov:82,eye:1.22,side:-1.9,lead:.69,rise:2.17,back:6.36},
  'tokyo-tower':{fov:82,eye:1.27,side:-1.17,lead:.81,rise:2.08,back:6.39},
}

/** All persistent tracking coordinates use the same local metre frame as the car. */
export class CameraRig {
  private readonly aim = new Vector3()
  private readonly target = new Vector3()
  private readonly eye = new Vector3()
  private mode: CameraMode = 'chase'
  private initialized = false
  private closeFraming = 0
  private yaw = 0
  private shoulder = 1
  private parked = true
  private azimuth = 0
  private elevation = 0
  private spin = 0
  private pitch = 0
  private inspecting = 0
  private viewpoint?:typeof viewpoints[string]
  private origin={x:0,z:0}
  private scenic=0
  private launchAngle=0
  private departed=false
  arrive(id:string) {
    this.launchAngle=0
    this.departed=false
    this.viewpoint=viewpoints[id]
    this.origin={x:0,z:0}
  }

  private readonly normalNear:number
  constructor(private readonly camera: PerspectiveCamera) {this.normalNear=camera.near}

  private open=false
  setOpenWheel(value:boolean){
    if(this.open!==value&&this.mode==='cockpit')this.initialized=false
    this.open=value
  }

  get canOrbit() { return this.mode === 'chase' && this.parked }

  orbit(yaw: number, pitch: number) {
    if (!this.canOrbit) return
    this.azimuth += yaw
    this.elevation = Math.max(-.19, Math.min(.97, this.elevation + pitch))
  }

  resetOrbit() {
    // Return by the shortest arc even after several turns with the pointer.
    this.spin = Math.atan2(Math.sin(this.spin), Math.cos(this.spin))
    this.azimuth = this.elevation = 0
  }

  setMode(mode: CameraMode) {
    if (mode !== this.mode) {
      this.mode = mode
      this.initialized = false
    }
  }

  grade?:import('../map/grade').Grade
  crossing?:Crossing
  follow(car: Vector3, heading: number, dt: number, snap = false, speed = 0, driveSide: 1 | -1 = 1, roadWidth = 8) {
    const reset = snap || !this.initialized
    // Damp the angular bearing, not the absolute world position. Even when a
    // real road is 70 m away from its placeholder, the car stays in frame.
    const error = Math.atan2(Math.sin(heading-this.yaw),Math.cos(heading-this.yaw))
    this.yaw = reset || this.mode !== 'chase' ? heading : this.yaw + error*(1-Math.exp(-8.7*dt))
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw)
    this.parked = Math.abs(speed) < .9
    if (reset) {
      this.spin = this.pitch = this.inspecting = 0
      this.resetOrbit()
    } else if (!this.canOrbit) this.resetOrbit()
    const speedRatio = Math.min(1, Math.abs(speed) / (120 / 3.6))
    const excess=Math.min(1,Math.max(0,(Math.abs(speed)*3.6-120)/212))
    const highSpeed=excess*excess*(3-2*excess)
    const {compact}=this.grade?.lap?.exposure(car)??exposure(this.crossing,car)
    let targetFov: number
    switch (this.mode) {
      case 'chase': {
        const driving = Math.min(1, Math.abs(speed) / 8)
        this.closeFraming = reset ? driving : this.closeFraming + (driving - this.closeFraming) * (1 - Math.exp(-1.3 * dt))
        // A low rear three-quarter portrait at rest eases into a centred chase.
        // Back out on tall screens to retain the mirrors and peripheral traffic.
        const portrait = Math.max(0, 1 - this.camera.aspect)
        const preset=this.viewpoint
        const distance=Math.hypot(car.x-this.origin.x,car.z-this.origin.z)
        const etoile=preset===viewpoints.paris
        // On the Étoile the direction of travel is tangential. Look across
        // the carriageway on arrival, then ease into the normal rear view.
        if(etoile && !this.departed && distance>52 && distance<81) {
          const angle=Math.atan2(this.origin.x+3-car.x,car.z-this.origin.z-2)-this.yaw+.266*Math.max(0,1-1.72*portrait)
          this.launchAngle=Math.atan2(Math.sin(angle),Math.cos(angle))
        }
        if (Math.abs(speed)>1.75) this.departed=true
        const linger=etoile ? Math.max(0,!this.departed && distance>52 && distance<81?1-Math.abs(speed)*.42:0)
          : preset?Math.min(1,Math.max(0,(62-distance)/32))*Math.max(0,1-Math.abs(speed)*.275):0
        this.scenic=reset?linger:this.scenic+(linger-this.scenic)*(1-Math.exp(-3.3*dt))
        const blend=(base:number,next=base)=>base+(next-base)*this.scenic*(1-this.inspecting)
        const back = blend(6.35,preset?.back) + 1.4 * this.closeFraming + 2.7 * portrait
          + Math.min(4, 10 * Math.max(0, .45 - this.camera.aspect))
        const space = Math.min(1,Math.max(.03,(roadWidth-4.2)/3.6))
        this.shoulder = reset ? space : this.shoulder + (space-this.shoulder)*(1-Math.exp(-5*dt))
        // The peak lies 24° to the left of the Kawaguchi carriageway.
        // Retain that bearing when the screen narrows. Moving to the extra
        // shoulder also leaves both mirrors and the opposite lane in shot.
        const tall=Math.min(1,portrait*2)
        const tower=preset===viewpoints['tokyo-tower'] || preset===viewpoints.eiffel
        const stillSide=preset===viewpoints.fuji ? (back+.52)*(.311+.063*tall)
          : preset && preset.side*(1-portrait*.93)+(preset===viewpoints['tokyo-tower']?.93*tall:0)
        const side = blend((-1.95 + 1.83 * this.closeFraming) * Math.max(.07, 1 - 1.64 * portrait) * this.shoulder,stillSide)
        const height = blend(2.23 + .94 * this.closeFraming,preset?.eye) + .34 * portrait
        const orbitWeight = 1 - Math.exp(-(this.parked ? 23 : 5.5)*dt)
        this.spin += (this.azimuth-this.spin) * orbitWeight
        this.pitch += (this.elevation-this.pitch) * orbitWeight
        const focus = Math.min(1, Math.hypot(this.spin, this.pitch)*2.7)
        this.inspecting += (focus-this.inspecting)*orbitWeight
        const lead = blend(1.3 + 2.6 * this.closeFraming,preset?.lead)*(1-this.inspecting)
        const aimHeight = blend(1.34 - .49 * this.closeFraming + .28 * portrait,
          preset && height+(preset.rise+(tower?.35*tall:0))*(back+lead)/(preset.back+preset.lead))
        this.target.set(car.x + s * lead, car.y + aimHeight - .50*this.inspecting, car.z - c * lead)
        const angle=this.yaw+this.spin+this.launchAngle*this.scenic
        const sin = Math.sin(angle), cos = Math.cos(angle)
        // Keep the whole car in shot when a portrait display sees the long side.
        const orbitRadius = back * Math.cos(this.pitch) + Math.abs(Math.sin(angle-this.yaw))*portrait*(etoile?3.7:7.3)
        this.eye.set(car.x - sin * orbitRadius + cos * side, car.y + height + back*Math.sin(this.pitch),
          car.z + cos * orbitRadius + sin * side)
        if(compact){
          this.eye.y=Math.min(this.eye.y,car.y+4.15+(1-compact)*8)
        }
        if(compact&&this.crossing?.bay&&this.crossing.transverse!==undefined){
          // The Bay Bridge has its own surveyed transverse chart.
          const axis=this.crossing,e=axis.east,n=axis.south
          const across=(car.x-this.eye.x)*n+(this.eye.z-car.z)*e
          const station=axis.offset+car.x*e+car.z*n
          const wall=axis.transverse!-car.x*n+car.z*e-(2.974+.000343*station)
          if(station<3100){
            const delta=wall+across-Math.max(-9.06,Math.min(9.06,wall+across))
            this.eye.x+=n*delta*compact
            this.eye.z-=e*delta*compact
          }
        }
        targetFov = blend(56 + 9 * speedRatio + 5*highSpeed,preset && preset.fov+(tower?4:preset===viewpoints.fuji?7:preset===viewpoints.monument?9:0)*tall)
        break
      }
      case 'cockpit': {
        if(this.open){
          const [,lift,back]=driverEye
          const narrow=Math.max(0,Math.min(1,(1.235-this.camera.aspect)*1.4))
          this.eye.set(car.x-s*back,car.y+lift,car.z+c*back)
          this.target.set(this.eye.x+20*s,this.eye.y-1.484,this.eye.z-20*c)
          targetFov=71+3*speedRatio+narrow*12+3*highSpeed
          break
        }
        const seat = .36 * driveSide
        this.eye.set(car.x + c * seat, car.y + 1.11, car.z + s * seat)
        this.target.set(this.eye.x + 20 * s, this.eye.y - .40, this.eye.z - 20 * c)
        targetFov = 70 + 5 * speedRatio + 3*highSpeed
        break
      }
      case 'tiltshift': {
        // Fixed compass bearing makes successive turns readable in the miniature.
        const look=this.grade?.lap?.overlook(car)
        const x=look?.dx??-49,z=look?.dz??65,y=look?.h??89,lead=look?.lead??3
        this.eye.set(car.x + x, car.y + y, car.z + z)
        this.target.set(car.x + lead*s, car.y + 1.3, car.z - lead*c)
        if(compact){
          // A miniature from directly overhead would show only the upper
          // carriageway or the hill. Drop behind the car before the portal.
          const bend=Math.min(1,Math.abs(this.crossing?.viaduct?.bend??0)*19)
          const back=14.63-6.75*bend*bend*(3-2*bend)
          const dx=-s*back,dz=c*back
          this.eye.x+=(dx-x)*compact
          this.eye.z+=(dz-z)*compact
          this.eye.y-=(y-4.17)*compact
        }
        targetFov = 29+6*compact
        break
      }
    }
    // The SF and Tokyo crossings have unrelated local coordinate
    // systems. The latter encodes progress in fractions of a chord.
    const ribbon=this.crossing
    if(ribbon?.viaduct&&ribbon.transverse!==undefined&&(this.mode==='chase'||this.mode==='tiltshift'&&compact>.94)){
      const {east:e,south:n,transverse:v}=ribbon
      const k=1/Math.hypot(e,n)
      const across=(v+this.eye.z*e-this.eye.x*n)*k
      const u=((this.eye.x-car.x)*e+(this.eye.z-car.z)*n)*k
      const centre=Math.max(-5,Math.min(5,(ribbon.viaduct.bend??0)*u*u*.5))
      const half=Math.max(1.44,roadWidth*.5-.64),error=across-centre
      const blend=this.mode==='chase'?Math.max(0,1-this.inspecting*(1-compact)):Math.min(1,(compact-.94)/.06)
      const excess=(error-Math.max(-half,Math.min(half,error)))*k*blend
      this.eye.x+=n*excess
      this.eye.z-=e*excess
    }
    const lap=this.grade?.lap
    if(lap&&this.mode!=='cockpit'&&(this.mode==='chase'||compact>.972))lap.confine(this.eye)
    if(!this.crossing&&this.grade && (this.mode!=='tiltshift'||(lap&&compact>.972))) {
      const surface=this.grade.elevation(car.x,car.z)
      if(this.mode==='cockpit'){
        this.target.y+=20*this.grade.rise(car.x,car.z,s,-c,7.5)
      }else{
        this.eye.y+=this.grade.elevation(this.eye.x,this.eye.z)-surface
        this.target.y+=this.grade.elevation(this.target.x,this.target.z)-surface
      }
    }
    if(this.crossing&&(this.mode!=='tiltshift'||compact>0)){
      const axis=this.crossing
      const h=(x:number,z:number)=>elevated(axis,x,z)+(this.grade?.elevation(x,z)??0)
      const datum=h(car.x,car.z)
      if(this.mode==='cockpit'){
        this.target.y+=20*(h(car.x+s*3,car.z-c*3)-h(car.x-s*3,car.z+c*3))/6
      }else{
        const f=this.mode==='tiltshift'?compact:1
        this.eye.y+=(h(this.eye.x,this.eye.z)-datum)*f
        this.target.y+=(h(this.target.x,this.target.z)-datum)*f
      }
    }
    const fov = reset ? targetFov : this.camera.fov + (targetFov - this.camera.fov) * (1 - Math.exp(-3.2 * dt))
    // The side sections of the halo continue behind the driver's ears.
    // Keep the cut beyond the horizontal field even on an ultrawide.
    const near=this.open&&this.mode==='cockpit'
      ?Math.min(this.normalNear,.151,.271/this.camera.aspect):this.normalNear
    if (Math.abs(fov - this.camera.fov) > .0001 || this.camera.near!==near) {
      this.camera.near=near
      this.camera.fov = fov
      this.camera.updateProjectionMatrix()
    }
    this.camera.position.copy(this.eye)
    this.aim.copy(this.target)
    this.camera.lookAt(this.aim)
    this.initialized = true
  }

  shift(dx: number, dz: number) {
    this.origin.x+=dx
    this.origin.z+=dz
    for (const point of [this.camera.position, this.aim, this.target, this.eye]) {
      point.x += dx
      point.z += dz
    }
  }
}
