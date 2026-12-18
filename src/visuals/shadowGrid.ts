import type { DirectionalLightShadow, Vector2, Vector3 } from 'three'

/** Snap an orthographic light in its image plane. A world-space grid
 * alone leaves a fractional texel offset after every cascade refresh.
 * The same global offset as the pavement survives floating-origin shifts. */
export function alignShadowGrid(centre:Vector3,offset:Vector2,dir:Vector3,shadow:DirectionalLightShadow){
  const {camera,mapSize}=shadow
  const pitchX=(camera.right-camera.left)/mapSize.x
  const pitchY=(camera.top-camera.bottom)/mapSize.y
  const xz=Math.hypot(dir.x,dir.z)
  if(xz<1e-6 || !pitchX || !pitchY)return
  // Light basis is identical to lookAt(eye, target, worldUp).
  const rx=dir.z/xz,rz=-dir.x/xz
  const ux=dir.y*rz,uy=xz,uz=-dir.y*rx
  const x=centre.x+offset.x,y=centre.y,z=centre.z+offset.y
  const u=rx*x+rz*z,v=ux*x+uy*y+uz*z
  const dx=Math.round(u/pitchX)*pitchX-u,dy=Math.round(v/pitchY)*pitchY-v
  centre.x+=rx*dx+ux*dy
  centre.y+=uy*dy
  centre.z+=rz*dx+uz*dy
}
