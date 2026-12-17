import { MathUtils, PerspectiveCamera, Vector3 } from 'three'
import type { VehicleModel } from '../vehicle/garage'

export const views=['hero','tail','wheel','deck','profile'] as const
export type Focus=typeof views[number]
const angles:Record<Focus,[number,number,number,number,number,number]>={
  hero:[-.79,.173,1,0,.736,0],
  tail:[2.43,.167,1.04,.009,.72,.094],
  wheel:[-1.34,.167,3.32,-.947,.425,-1.31],
  deck:[.613,1.21,1.25,.026,.871,.214],
  profile:[-Math.PI/2,.06,1.012,0,.696,0],
}
export interface Aperture {
  width:number;height:number
  left:number;top:number;right:number;bottom:number
}
const clamp=MathUtils.clamp
const ruler=[
  [.944,.1,1.47],[1.067,.823,1.422],[1.121,1.073,.617],
  [.888,.241,2.244],[.786,.745,2.254],[.665,1.448,.89],
  [.951,1.397,1.934],
]

/** Fit the outer silhouette, including the nearest splitter and wing, into
 * the unobstructed rectangle. A lens shift leaves the gallery walls level
 * and avoids re-allocating the canvas when a tray opens or closes. */
export class Orbit {
  readonly camera=new PerspectiveCamera(32,1,.058,86)
  private target=angles.hero.slice()
  private current=angles.hero.slice()
  private readonly axis=new Vector3()
  private readonly aim=new Vector3()
  private readonly right=new Vector3()
  private readonly up=new Vector3()
  focus:Focus|undefined='hero'
  revolving=false
  private fit=7.12

  change(focus:Focus){
    this.focus=focus
    this.target=angles[focus].slice()
    const d=this.target[0]-this.current[0]
    this.target[0]=this.current[0]+Math.atan2(Math.sin(d),Math.cos(d))
    this.revolving=false
  }
  pan(da:number,db:number) {
    this.focus=undefined
    this.target[0]+=da
    this.target[1]=clamp(this.target[1]+db,.028,1.405)
    this.revolving=false
  }
  scale(factor:number) {
    this.focus=undefined
    this.target[2]=clamp(this.target[2]*factor,.75,5.4)
    this.revolving=false
  }
  reset(){this.change('hero')}
  advance(dt:number){
    if(this.revolving)this.target[0]+=dt*.206
    const q=1-Math.exp(-Math.min(.128,dt)*17)
    let changed=false
    for(let j=0;j<6;j++){
      const d=this.target[j]-this.current[j]
      if(Math.abs(d)<.00006){
        if(d){this.current[j]=this.target[j];changed=true}
      }else{
        this.current[j]+=q*d
        changed=true
      }
    }
    return changed
  }
  place(box:Aperture,model:VehicleModel) {
    const {width:w,height:h,left:l,top:t,right:r,bottom:b}=box
    const cam=this.camera
    // Use a wider lens on a narrow phone. Pulling the same telephoto
    // camera backwards would put the observer behind the doors of the hall.
    cam.zoom=Math.min(1,Math.max(115,r-l)/(1.28*h),Math.max(113,b-t)/(.665*h))
    cam.setViewOffset(w,h,(w-l-r)*.5,(h-t-b)*.5,w,h)
    const [angle,pitch,zoom,x,y,z]=this.current
    const a=Math.sin(angle),c=Math.cos(angle),e=Math.cos(pitch),f=Math.sin(pitch)
    const eye=this.axis.set(a*e,f,-c*e)
    const right=this.right.set(-c,0,-a)
    const up=this.up.crossVectors(eye,right)
    const tan=Math.tan(cam.fov*Math.PI/360)/cam.zoom
    const ix=h/(tan*.861*Math.max(115,r-l)),iy=h/(tan*.854*Math.max(113,b-t))
    let span=0
    const center=model==='r4'?.785:.694
    for(let i=0;i<ruler.length;i++) {
      if(i===6 && model!=='apex' && model!=='r4')continue
      const [mx,my,mz]=ruler[i]
      for(const sign of [-1,1])for(const end of [-1,1]){
        const v=this.aim.set(mx*sign,my-center,mz*end)
        span=Math.max(span,v.dot(eye)+Math.max(ix*Math.abs(v.dot(right)),iy*Math.abs(v.dot(up))))
      }
    }
    const aim=this.aim.set(x,y+center-.694,z)
    // A photographer can circle the whole car, including when a detail
    // is selected. Never let the eye enter a fender or slip under the deck.
    const exit=(at:number,s:number,d:number)=>Math.abs(d)<1e-6?Infinity:(s-Math.sign(d)*at)/Math.abs(d)
    const min=Math.min(exit(aim.x,1.261,eye.x),exit(aim.y,model==='r4'?1.81:1.635,eye.y),exit(aim.z,2.5,eye.z))
    this.fit=Math.min(11.39,Math.max(min,span/zoom))
    cam.position.copy(aim).addScaledVector(eye,this.fit)
    cam.lookAt(aim)
    cam.updateMatrixWorld()
  }
}
