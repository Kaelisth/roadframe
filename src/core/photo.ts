import { flightLimits,type Axis,type Flight } from './drone'
import { Vector3, type PerspectiveCamera } from 'three'

const rad=Math.PI/180
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n))
const wrap=(n:number)=>Math.atan2(Math.sin(n*rad),Math.cos(n*rad))/rad

/** Place the view in car-relative polar coordinates. Elevation rotates
 * around the car. Framing moves the optical axis without dollying, so a
 * bridge or a tower can stay in frame with the car in the lower third. */
export const skyLimits={
  azimuth:[0,360,.5],altitude:[2,85,.25],clouds:[0,100,1],haze:[70,180,1],hours:[-12,12,.1],
} as const
export const lensLimits={
  fov:[18,92,1],
  distance:[3.4,36,.1],
  rise:[-24,39,.5],
  shift:[-34,34,.5],
  roll:[-18,18,.5],
  ev:[-2,2,.1],
  aperture:[0,100,1],
  ...skyLimits,
} as const
export type LensKey=keyof typeof lensLimits

export class PhotoLens {
  yaw=0
  elevation=12
  distance=7.7
  fov=55
  rise=5
  shift=0
  roll=0
  ev=0
  aperture=0
  azimuth=0
  altitude=40
  clouds=100
  haze=100
  hours=0
  lightVersion=0
  private aim=0
  private incline=40
  showCar=true
  private readonly at=new Vector3()
  private readonly direction=new Vector3()
  focus=7.7
  readonly projectionFov:number
  private readonly onFoot?:Vector3
  flight?:Flight
  private previous?:{fov:number;roll:number;aperture:number}

  fly(pilot?:Flight){
    this.flight?.stop()
    if(this.previous)Object.assign(this,this.previous)
    this.previous=undefined
    this.flight=pilot
    if(!pilot)return
    this.previous={fov:this.fov,roll:this.roll,aperture:this.aperture}
    this.fov=pilot.reset(0)
    this.roll=this.aperture=0
  }

  value(k:LensKey){
    return this.flight && k in flightLimits ? this.flight.dial(k as Axis) : this[k]
  }
  limits(k:LensKey){
    return this.flight && k in flightLimits ? flightLimits[k as Axis] : lensLimits[k]
  }

  constructor(camera:PerspectiveCamera,car:Vector3,heading:number,onFoot=false) {
    this.projectionFov=camera.fov
    // Centre the photo controls on a virtual point six metres along
    // the sight line. The lens opens at exactly the current eye.
    if(onFoot){
      this.fov=camera.fov
      this.yaw=heading/rad
      this.elevation=0
      this.distance=6
      this.rise=Math.asin(camera.getWorldDirection(this.direction).y)/rad
      this.onFoot=new Vector3(Math.sin(heading)*6,-.8,-Math.cos(heading)*6)
      return
    }
    const v=this.at.copy(camera.position).sub(car)
    v.y-=.8
    const dist=v.length()
    if (dist<3.4 || dist>36) {
      this.yaw=heading/rad+16
      if (camera.aspect<1) this.distance=9.6
      return
    }
    // Start from exactly the current chase framing, including the scene
    // composition at an official scenic departure and an existing orbit.
    this.distance=dist
    this.fov=camera.fov
    this.yaw=Math.atan2(-v.x,v.z)/rad
    this.elevation=Math.asin(v.y/dist)/rad
    const f=camera.getWorldDirection(this.direction)
    this.shift=wrap(Math.atan2(f.x,-f.z)/rad-this.yaw)
    this.rise=Math.asin(f.y)/rad+this.elevation
  }
  set(k:LensKey,v:number) {
    if(this.flight && k in flightLimits)return this.flight.set(k as Axis,v)
    const [min,max]=lensLimits[k]
    if(!Number.isFinite(v))return
    const value=clamp(v,min,max)
    if(value!==this[k]&&k in skyLimits)this.lightVersion++
    this[k]=value
  }
  /** Angles are absolute compass bearings. Keep the exact, unrounded
   * preset so the car, its reflection and the skyline agree on entry. */
  setSource(axis:Vector3) {
    this.aim=this.azimuth=(360+Math.atan2(axis.x,-axis.z)/rad)%360
    this.incline=this.altitude=Math.atan2(axis.y,Math.hypot(axis.x,axis.z))/rad
    this.lightVersion++
  }
  resetSky(){
    this.azimuth=this.aim
    this.altitude=this.incline
    this.clouds=this.haze=100
    this.hours=0
    this.lightVersion++
  }
  /** Intersect a ray through the top right thirds marker with the
   * celestial sphere. Respect lens shift, roll and a portrait crop. */
  placeLight(aspect:number){
    const h=Math.tan(this.fov*rad*.5)/3,r=this.roll*rad
    const x=h*(aspect*Math.cos(r)-Math.sin(r))
    const y=h*(aspect*Math.sin(r)+Math.cos(r))
    const pitch=()=>{
      const a=this.elevation*rad
      return Math.atan2(Math.max(-.46,this.distance*Math.sin(a)),this.distance*Math.cos(a))
    }
    // A chase frame can put the upper gridline below the horizon.
    // In that case pitch up just far enough for the complete disc to
    // rise above the mist. For a steep top-down view lower the boom too.
    const minPitch=Math.asin(Math.min(.96,Math.sin(4.5*rad)*Math.hypot(x,y,1)/Math.hypot(y,1)))-Math.atan(y)
    if(this.flight){
      const tilt=Math.max(minPitch,this.flight.inclination)
      this.flight.set('rise',tilt/rad)
      this.placeDisc(this.flight.angle,tilt,x,y)
      return
    }
    if(this.rise*rad-pitch()<minPitch){
      let boom=Math.min(79,lensLimits.rise[1]-minPitch/rad)
      if(this.showCar){
        // Keep room for the back bumper, even with a narrow chase lens.
        // Limit the boom angle rather than zooming out of a chosen lens.
        const down=this.fov*rad*.435-minPitch
        const space=.85*Math.cos(down)+2.55*Math.sin(down)
        boom=Math.min(boom,(down-Math.asin(clamp(space/this.distance,-1,1)))/rad)
      }
      this.elevation=clamp(Math.min(this.elevation,boom),-3,79)
      this.set('rise',(minPitch+pitch())/rad)
    }
    const tilt=clamp(this.rise*rad-pitch(),-1.55,1.55)
    this.placeDisc((this.yaw+this.shift)*rad,tilt,x,y)
  }
  private placeDisc(angle:number,tilt:number,x:number,y:number){
    const flat=Math.cos(tilt)-y*Math.sin(tilt)
    const up=Math.sin(tilt)+y*Math.cos(tilt)
    this.set('azimuth',(((angle+Math.atan2(x,flat))/rad)%360+360)%360)
    this.set('altitude',Math.atan2(up,Math.hypot(x,flat))/rad)
  }
  orbit(horizontal:number,vertical:number) {
    if(this.flight)return this.flight.turn(horizontal,vertical)
    this.yaw=wrap(this.yaw+horizontal)
    this.elevation=clamp(this.elevation+vertical,-3,79)
  }
  private groundCamera(camera:PerspectiveCamera,car:Vector3) {
    const t=this.yaw*rad
    const p=this.elevation*rad
    const xz=this.distance*Math.cos(p)
    const y=Math.max(.34,.8+this.distance*Math.sin(p))
    camera.position.set(car.x-xz*Math.sin(t),car.y+y,car.z+xz*Math.cos(t))
    if(this.onFoot)camera.position.add(this.onFoot)
    const a=t+this.shift*rad
    const b=clamp(this.rise*rad-Math.atan2(y-.8,xz),-1.55,1.55)
    const d=this.direction.set(Math.sin(a)*Math.cos(b),Math.sin(b),-Math.cos(a)*Math.cos(b))
    this.at.copy(car)
    if(this.onFoot)this.at.add(this.onFoot)
    this.at.y+=.8
    this.focus=Math.max(.75,this.at.sub(camera.position).dot(d))
    camera.lookAt(this.at.copy(camera.position).add(d))
  }
  compose(camera:PerspectiveCamera,car:Vector3) {
    if(this.flight)this.focus=this.flight.compose(camera,car)
    else this.groundCamera(camera,car)
    if(this.roll) camera.rotateZ(this.roll*rad)
    if (camera.fov!==this.fov) {
      camera.fov=this.fov
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
  }
}

/** Highest Y among the four corner rays before normalization. Account
 * for banked framing and very wide crops; no probe readback is needed. */
export function skyInPrint(camera:PerspectiveCamera){
  const m=camera.matrixWorld.elements
  const half=Math.tan(camera.fov*rad*.5)/camera.zoom
  return -m[9]+half*(Math.abs(m[5])+camera.aspect*Math.abs(m[1]))>-.035
}

/** Supersample the actual drawing buffer only for the shutter frame.
 * Retain the composition and stay within the driving renderer's pixel
 * budget, including the WebGL texture/renderbuffer limits on mobile. */
export function photoRatio(width:number,height:number,high:boolean,maxDimension:number) {
  const long=Math.max(width,height,1)
  const pixels=high?4_194_304:2_073_600
  return Math.min((high?2560:1920)/long,Math.sqrt(pixels/Math.max(1,width*height)),maxDimension/long)
}
