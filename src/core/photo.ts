import { Vector3, type PerspectiveCamera } from 'three'

const rad=Math.PI/180
const clamp=(n:number,min:number,max:number)=>Math.min(max,Math.max(min,n))
const wrap=(n:number)=>Math.atan2(Math.sin(n*rad),Math.cos(n*rad))/rad

/** Place the view in car-relative polar coordinates. Elevation rotates
 * around the car. Framing moves the optical axis without dollying, so a
 * bridge or a tower can stay in frame with the car in the lower third. */
export const lensLimits={
  fov:[18,92,1],
  distance:[3.4,36,.1],
  rise:[-24,39,.5],
  shift:[-34,34,.5],
  roll:[-18,18,.5],
  ev:[-2,2,.1],
  aperture:[0,100,1],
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
  showCar=true
  private readonly at=new Vector3()
  private readonly direction=new Vector3()
  focus=7.7
  readonly projectionFov:number

  constructor(camera:PerspectiveCamera,car:Vector3,heading:number) {
    this.projectionFov=camera.fov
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
    const [min,max]=lensLimits[k]
    if(Number.isFinite(v)) this[k]=clamp(v,min,max)
  }
  orbit(horizontal:number,vertical:number) {
    this.yaw=wrap(this.yaw+horizontal)
    this.elevation=clamp(this.elevation+vertical,-3,79)
  }
  compose(camera:PerspectiveCamera,car:Vector3) {
    const t=this.yaw*rad
    const p=this.elevation*rad
    const xz=this.distance*Math.cos(p)
    const y=Math.max(.34,.8+this.distance*Math.sin(p))
    camera.position.set(car.x-xz*Math.sin(t),car.y+y,car.z+xz*Math.cos(t))
    const a=t+this.shift*rad
    const b=clamp(this.rise*rad-Math.atan2(y-.8,xz),-1.55,1.55)
    const d=this.direction.set(Math.sin(a)*Math.cos(b),Math.sin(b),-Math.cos(a)*Math.cos(b))
    this.at.copy(car)
    this.at.y+=.8
    this.focus=Math.max(.75,this.at.sub(camera.position).dot(d))
    camera.lookAt(this.at.copy(camera.position).add(d))
    if(this.roll) camera.rotateZ(this.roll*rad)
    if (camera.fov!==this.fov) {
      camera.fov=this.fov
      camera.updateProjectionMatrix()
    }
    camera.updateMatrixWorld()
  }
}

/** Supersample the actual drawing buffer only for the shutter frame.
 * Retain the composition and stay within the driving renderer's pixel
 * budget, including the WebGL texture/renderbuffer limits on mobile. */
export function photoRatio(width:number,height:number,high:boolean,maxDimension:number) {
  const long=Math.max(width,height,1)
  const pixels=high?4_194_304:2_073_600
  return Math.min((high?2560:1920)/long,Math.sqrt(pixels/Math.max(1,width*height)),maxDimension/long)
}
