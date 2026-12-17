import { bezel } from '../../core/wipers'
import { Group,Mesh,MeshBasicMaterial,PlaneGeometry,Vector3,type MeshStandardMaterial } from 'three'
import { Auxiliary,type AuxRender } from '../secondary'
import { Trim,black,slate,steel } from './trim'

/** Interior looking glass. Photograph the rear road from just above deck
 * height without drawing this camera or the other interior meshes. The
 * glass reverses the horizontal axis like an optical rear-view mirror. */
export function rearView(material:MeshStandardMaterial){
  const view=new Auxiliary('Interior · rear view',444,104,25.3,206)
  const bracket=new Trim()
  const h=1/4.27
  bracket.hide.box(0,0,0,1.07,h+.055,.051,black,.025)
  bracket.metal.box(0,0,.024,1.036,h+.032,.023,slate,.011)
  bracket.inlay.box(0,0,.035,1.027,h+.022,.012,black,.005)
  bracket.hide.box(0,.31,0,.083,.41,.093,black,.032)
  bracket.hide.box(0,.17,-.06,.204,.29,.17,black,.064)
  bracket.hide.box(0,-.151,0,.225,.032,.041,black,.012)
  bracket.metal.box(0,-.158,.021,.117,.009,.008,steel)
  bracket.silk.box(.41,-.131,.042,.023,.005,.003,0x59e4c0)
  const holder=new Mesh(bracket.join(),material)
  const glass=new MeshBasicMaterial({fog:false,color:0xc6dfeb})
  const face=new PlaneGeometry(1,h)
  const uv=face.attributes.uv
  for(let i=0;i<uv.count;i++)uv.setX(i,1-uv.getX(i))
  const mirror=new Mesh(face,glass)
  mirror.position.z=.043
  mirror.name='Driver · looking glass'
  const mount=new Group()
  mount.add(holder,mirror)
  const towards=new Vector3()
  let last=-Infinity
  const render:AuxRender=(renderer,scene,camera,high)=>{
    if(!high||!mount.visible)return
    const time=performance.now()
    if(time-last<61 && view.image)return
    const lens=view.eye
    camera.getWorldDirection(towards).multiplyScalar(-1)
    lens.position.copy(camera.position).addScaledVector(towards,1.72)
    lens.position.y+=.26
    towards.y-=.1
    lens.lookAt(towards.add(lens.position))
    const first=!glass.map
    glass.map=view.capture(renderer,scene)
    if(first)glass.needsUpdate=true
    last=time
  }
  function fit(aspect:number,side:number,short:boolean){
    // Device rotation changes available space between the two HUD dials.
    // Keep a short bezel in landscape and free the centre on narrow screens.
    const {visible,width,x,y}=bezel(aspect,short)
    mount.visible=visible
    if(!mount.visible && view.image){
      view.dispose();glass.map=null
    }
    mount.scale.setScalar(width*.538)
    mount.position.set(-x*side,.538*y,-.769)
    mount.rotation.y=side*.062
  }
  return {mount,render,fit,dispose(){
    mount.removeFromParent()
    holder.geometry.dispose();face.dispose()
    glass.dispose();view.dispose()
  }}
}
