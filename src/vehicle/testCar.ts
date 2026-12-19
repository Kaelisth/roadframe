import {
  CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, Vector3,
} from 'three'
import { elevated, type Crossing } from '../map/eastRiver'
import type { Grade } from '../map/grade'
import { setIncline } from './attitude'
import type { Decoration } from './options'
import { airResistance, garage, shaftLoad, type VehicleModel } from './garage'
import { roadSurfaceY } from '../map/roadSurface'
import { Coupe, WHEEL_RADIUS, type Finish } from './coupe'
import { Gearbox } from './gearbox'
import type { AnalogDrive } from './gamepad'
import type { RoadConstraint } from './roadConstraint'

/** Half the widest body element, including the mirrors (in ground metres). */
export const CAR_HALF_WIDTH = 1.12
// A legal step must not skip the mouth of a lane, even at 412 km/h.
const MAX_TRAVEL=.30
const SHADOW_LIFT = 0.012 // clears the lane markings at surface + 0.008 m

export type DriveAction = 'forward' | 'backward' | 'left' | 'right' | 'boost' | 'handbrake'

const keyActions: Record<string, DriveAction> = {
  ArrowUp: 'forward', KeyW: 'forward', ArrowDown: 'backward', KeyS: 'backward',
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ShiftLeft: 'boost', ShiftRight: 'boost', Space: 'handbrake',
}

function contact(canvas:HTMLCanvasElement,open:boolean) {
  canvas.width = 128
  canvas.height = 216
  const ctx = canvas.getContext('2d')!
  const image = ctx.createImageData(canvas.width, canvas.height)
  for (let row=0; row<canvas.height; row++) {
    for (let col=0; col<canvas.width; col++) {
      const x = Math.abs((col/canvas.width-.5)*3.5), z = Math.abs((row/canvas.height-.5)*6.2)
      const d = Math.hypot(Math.max(0,x-.62),Math.max(0,z-1.66))
      const contact = Math.exp(-((x-.87)**2/.035+(z-1.34)**2/.105))
      let alpha=.84*Math.exp(-((d/.52)**2)) + .62*contact
      if(open){
        const depth=(row/canvas.height-.5)*6.2
        const strip=(width:number,offset:number,end:number,falloff:number)=>{
          const a=Math.max(0,x-width),b=Math.max(0,Math.abs(depth-offset)-end)
          return Math.exp(-(a*a+b*b)/(falloff*falloff))
        }
        alpha=Math.max(.86*strip(.742,.14,.774,.258),.61*strip(.262,0,1.865,.213),
          .617*strip(.893,-2.05,.131,.206),.45*strip(.534,1.64,.5,.348))
          +Math.exp(-((x-.847)**2/.036+(z-1.373)**2/.079))
      }
      image.data[4*(row*canvas.width+col)+3] = 255*alpha
    }
  }
  ctx.putImageData(image,0,0)
}

function makeShadow() {
  const canvas=document.createElement('canvas')
  contact(canvas,false)
  const geometry = new PlaneGeometry(3.5,6.2).rotateX(-Math.PI/2)
  const shadow = new Mesh(geometry, new MeshBasicMaterial({
    map: new CanvasTexture(canvas), transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }))
  shadow.position.set(0, SHADOW_LIFT, 0)
  return shadow
}

const approach = (value: number, target: number, limit: number) =>
  value + Math.max(-limit, Math.min(limit, target - value))

export class TestCar {
  readonly mesh = new Group()
  readonly gearbox=new Gearbox()
  private profile:typeof garage[VehicleModel]=garage.gt
  private readonly coupe = new Coupe()
  readonly body = this.coupe.body
  private readonly wheels = this.coupe.wheels
  private readonly shadow = makeShadow()
  private readonly keys = new Set<string>()
  private readonly touch = new Set<DriveAction>()
  private analog?: AnalogDrive
  private steerInput = 0
  private wheelAngle = 0
  private serviceBrakeActive = false
  private brakeHold = 0
  get steering(): number { return this.steerInput }
  get serviceBrake(): boolean { return this.serviceBrakeActive }
  get handbrake(): boolean { return this.held('handbrake') || !!this.analog?.handbrake }
  get braking(): boolean { return this.serviceBrake || this.handbrake }
  get throttle(): number {
    return this.serviceBrake ? 0 : Math.abs(this.pedal)
  }
  private get pedal() {
    const forward = this.held('forward'), reverse = this.held('backward')
    return forward || reverse ? Number(forward) - Number(reverse) : this.analog?.pedal ?? 0
  }
  private rollRate = 0
  private pitchRate = 0
  /** Clockwise from north. World velocity stays in east/south ground metres per second. */
  heading = -Math.PI / 2
  vx = 0
  vz = 0
  drafting=false
  speed = 0

  constructor() {
    this.mesh.add(this.shadow, this.wheels, this.body)
    this.reset()
    window.addEventListener('keydown',this.keyDown)
    window.addEventListener('keyup',this.keyUp)
    window.addEventListener('blur',this.clearInput)
    document.addEventListener('visibilitychange',this.onVisibility)
  }
  get position(): Vector3 { return this.mesh.position }

  get wingAngle(){return this.coupe.foil.position.y}
  get reflections() { return this.coupe.strip }

  configure(model:VehicleModel,side:1|-1,trim?:Decoration) {
    if((this.profile===garage.f6)!==(model==='f6')){
      const texture=this.shadow.material.map!
      contact(texture.image as HTMLCanvasElement,model==='f6')
      texture.needsUpdate=true
    }
    this.profile=garage[model]
    this.gearbox.configure(model)
    this.coupe.configure(model,side,trim)
  }
  setFinish(finish: Finish) { this.coupe.setFinish(finish) }

  setNightFactor(value: number) { this.coupe.setNightFactor(value) }

  setOnboard(inside:boolean) {
    // Open cars retain the working suspension and wing mirrors.
    const open=this.profile===garage.f6
    this.coupe.seat.value=inside&&open
    this.setExteriorVisible(!inside||open)
  }

  setExteriorVisible(visible: boolean) {
    // Keep the light & target in the sprung body while the driver's eye is inside it.
    this.mesh.traverse(part => { if (part instanceof Mesh) part.visible = visible })
  }

  getTailLightSpan(left: Vector3, right: Vector3) { this.coupe.getTailLightSpan(left, right) }

  setInput(action: DriveAction, pressed: boolean) {
    if (pressed) this.touch.add(action)
    else this.touch.delete(action)
  }

  get manualInput(){return this.keys.size>0 || this.touch.size>0}

  setAnalog(input?: AnalogDrive) { this.analog = input }

  readonly clearInput = () => {
    this.analog = undefined
    this.keys.clear()
    this.touch.clear()
    this.brakeHold = 0
    this.serviceBrakeActive = false
    this.coupe.setBraking(false)
  }
  private readonly onVisibility = () => {
    if (document.hidden) this.clearInput()
  }
  private readonly keyDown = (event: KeyboardEvent) => {
    const field = event.target instanceof HTMLElement && (event.target.isContentEditable ||
      ['INPUT','TEXTAREA','SELECT'].includes(event.target.tagName))
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('dialog[open]')) return
    if (event.code === 'Space' && target?.closest('button, a') && this.speed === 0 &&
      !this.held('forward') && !this.held('backward')) return
    if (field || event.ctrlKey || event.altKey || event.metaKey || !(event.code in keyActions)) return
    event.preventDefault()
    this.keys.add(event.code)
  }
  private readonly keyUp = (event: KeyboardEvent) => {
    this.keys.delete(event.code)
  }
  private held(action: DriveAction): boolean {
    if (this.touch.has(action)) return true
    for (const key of this.keys) if (keyActions[key] === action) return true
    return false
  }

  private ground=0
  private platform=0
  update(dt: number, roads?: Pick<RoadConstraint, 'step'> & Partial<Pick<RoadConstraint,'road'>>, grade?: Grade) {
    // Suspension is integrated in road coordinates. At 120 km/h the lift
    // of a steep street can exceed 30 cm within a single displayed frame.
    this.position.y-=this.ground+this.platform
    const {profile}=this
    const elapsed = Math.max(0, Math.min(dt, 0.05))
    const top=this.gearbox.top
    const boost=this.held('boost') || !!this.analog?.boost
    // Conservative velocity estimate includes this frame's tractive force.
    const travel=Math.min(top,Math.hypot(this.vx,this.vz)+elapsed*profile.acceleration*1.65)*elapsed
    const steps = Math.max(1,Math.ceil(elapsed*120),Math.ceil(travel/MAX_TRAVEL))
    const h = elapsed / steps
    const throttle = this.pedal
    const left = this.held('left'), right = this.held('right')
    const turn = left || right ? Number(right) - Number(left) : this.analog?.steering ?? 0
    const handbrake = this.handbrake

    for (let i = 0; i < steps; i++) {
      const oldX = this.vx, oldZ = this.vz
      const along = oldX * Math.sin(this.heading) - oldZ * Math.cos(this.heading)
      const magnitude = Math.abs(along)
      const fast=Math.max(0,(magnitude-30)/50)
      this.steerInput+=(turn-this.steerInput)*(1-Math.exp(-12*h/(1+.57*fast)))
      // A bicycle-like steering response: yaw reverses in reverse, vanishes at
      // rest and converges to a smaller value as cornering speed increases.
      const yaw = this.steering * (along / (3.5 + magnitude)) *
        (handbrake ? 3.1 : profile.yaw) / (1 + magnitude * 0.033 + 3.48*fast*fast)
      this.heading = (this.heading + yaw * h) % (2 * Math.PI)

      const sin = Math.sin(this.heading), cos = Math.cos(this.heading)
      let longitudinal = oldX * sin - oldZ * cos
      const lateral = (oldX * cos + oldZ * sin) * Math.exp(-(handbrake ? profile.drift : profile.grip) * h)
      // The brake and reverse share one control. A brief neutral detent
      // lets the driver stop without rolling backwards on the next substep.
      if(throttle>=0)this.brakeHold=0
      else if(longitudinal>.03)this.brakeHold=.55
      else this.brakeHold=Math.max(0,this.brakeHold-h)
      this.serviceBrakeActive = longitudinal * throttle < -1e-7 || this.brakeHold>0
      const aeroBrake=profile===garage.vx?this.coupe.foil.update(h,longitudinal,this.serviceBrakeActive):0
      const manual=this.gearbox.manual
      if(manual)this.gearbox.update(longitudinal,this.serviceBrakeActive?0:Math.abs(throttle),h)
      const ratio2=(longitudinal/top)**2
      if (throttle>0 && !this.serviceBrakeActive) {
        // Traction-limited launch, then approximately constant shaft power.
        // Both pedal maps reach the same last-gear red line. Releasing the
        // overtake control can no longer act like a brake at highway speed.
        const overtake=boost&&!this.gearbox.assisted?1.13+.19*ratio2:1
        const launch=shaftLoad(longitudinal,top)
        const drive=manual?this.gearbox.multiplier:1
        const acceleration=profile.acceleration*(this.drafting?1.14:1)*overtake*launch*drive
        const drag=(manual?.25:0)+airResistance(profile.acceleration,ratio2)
        const cap=manual?Math.min(top,this.gearbox.limit):top
        // A cut interrupts torque but never removes braking or snaps the
        // car down to a lower gearbox's limiter during a running change.
        const coast=Math.max(0,longitudinal-drag*h)
        longitudinal=coast>cap?coast:Math.min(cap,Math.max(0,longitudinal+(acceleration*throttle-drag)*h))
      } else if (throttle) {
        const brake=profile.brakes*(1+.24*ratio2)+aeroBrake
        const rate=this.serviceBrakeActive?brake:profile.acceleration
        longitudinal=approach(longitudinal,this.serviceBrakeActive?0:-8,rate*Math.abs(throttle)*h)
      } else {
        const roll=(manual?this.gearbox.coast:1.05)+.003*longitudinal**2/(1+(longitudinal/32)**2)
        longitudinal=approach(longitudinal,0,roll*h)
      }
      if (handbrake) longitudinal = approach(longitudinal, 0, (throttle ? 6 : 12) * h)

      this.vx = longitudinal * sin + lateral * cos
      this.vz = -longitudinal * cos + lateral * sin
      const speed = Math.hypot(this.vx, this.vz)
      if (speed > top) {
        this.vx *= top / speed
        this.vz *= top / speed
      }

      let deck = roadSurfaceY('minor', 0)
      if (roads) {
        const step = roads.step({
          x: this.position.x, z: this.position.z, heading: this.heading, vx: this.vx, vz: this.vz, steering: turn || this.steering, steerTarget: turn,
        }, h)
        this.position.x = step.x
        this.position.z = step.z
        this.heading = step.heading
        this.vx = step.vx
        this.vz = step.vz
        if(step.braking)this.serviceBrakeActive=true
        deck = step.surfaceY
      } else {
        this.position.x += this.vx * h
        this.position.z += this.vz * h
      }

      const direction = this.vx * Math.sin(this.heading) - this.vz * Math.cos(this.heading)
      this.speed = Math.hypot(this.vx, this.vz) * (direction < 0 ? -1 : 1)
      if (h > 0) {
        this.wheelAngle = (this.wheelAngle - this.speed * h / WHEEL_RADIUS) % (2 * Math.PI)
        const ax = (this.vx - oldX) / h, az = (this.vz - oldZ) / h
        const sideAccel = ax * cos + az * sin
        const forwardAccel = ax * sin - az * cos
        const targetRoll = Math.max(-0.075, Math.min(0.075, sideAccel * 0.0035*profile.roll))
        const targetPitch = Math.max(-0.050, Math.min(0.050, forwardAccel * 0.003*profile.roll))
        this.rollRate += (100 * (targetRoll - this.body.rotation.z) - 17 * this.rollRate) * h
        this.pitchRate += (100 * (targetPitch - this.body.rotation.x) - 17 * this.pitchRate) * h
        this.body.rotation.z += this.rollRate * h
        this.body.rotation.x += this.pitchRate * h
        // A surveyed absolute bridge cancels layer bias in its profile.
        // Filtering just the bias would add a false bump at each portal.
        if(roads?.road?.crossing?.gate||roads?.road?.crossing?.bay||roads?.road?.crossing?.shuto)this.position.y=deck
        else this.position.y += (deck - this.position.y) * (1 - Math.exp(-18 * h))
      }
      // Wheels and shadow use the sampled surface exactly; only the body springs.
      this.wheels.position.y = deck - this.position.y
      this.shadow.position.y = deck + SHADOW_LIFT - this.position.y
    }
    if(!this.gearbox.manual)this.gearbox.update(this.speed,this.throttle,elapsed)
    this.coupe.animateWheels(this.steering, this.wheelAngle)
    this.coupe.setBraking(this.braking)
    this.ground=grade?.elevation(this.position.x,this.position.z)??0
    const axis=roads?.road?.crossing
    this.platform=elevated(axis,this.position.x,this.position.z)
    this.position.y+=this.ground+this.platform
    setIncline(this.mesh.rotation,grade,this.position.x,this.position.z,-this.heading,axis)
  }

  // Preserve the small layer clearance independently of terrain and bridges.
  get deck(){return this.position.y-this.ground-this.platform}
  get roadHeight(){return this.position.y-this.ground}
  restart(position:{x:number;z:number;heading:number},deck:number,grade?:Grade,axis?:Crossing) {
    this.reset(position.heading)
    const {x,z}=position
    this.ground=grade?.elevation(x,z)??0
    this.platform=elevated(axis,x,z)
    this.position.set(x,this.ground+deck+this.platform,z)
    setIncline(this.mesh.rotation,grade,x,z,-this.heading,axis)
  }
  reset(heading=-Math.PI/2) {
    this.clearInput()
    this.heading = heading
    this.drafting=false
    this.speed = this.vx = this.vz = 0
    this.gearbox.reset()
    this.reflections.reset()
    this.coupe.foil.reset()
    this.steerInput = this.rollRate = this.pitchRate = this.wheelAngle = 0
    this.coupe.animateWheels(0,0)
    this.platform=0
    this.position.set(0, roadSurfaceY('minor', 0), 0)
    this.wheels.position.y = 0
    this.shadow.position.y = SHADOW_LIFT
    this.body.rotation.set(0, 0, 0)
    this.ground=0
    this.mesh.rotation.set(0,-this.heading,0,'YXZ')
  }
  dispose() {
    this.clearInput()
    window.removeEventListener('keydown',this.keyDown)
    window.removeEventListener('keyup',this.keyUp)
    window.removeEventListener('blur',this.clearInput)
    document.removeEventListener('visibilitychange',this.onVisibility)
    this.mesh.removeFromParent()
    this.coupe.dispose()
    this.shadow.geometry.dispose()
    this.shadow.material.map?.dispose()
    this.shadow.material.dispose()
  }
}
