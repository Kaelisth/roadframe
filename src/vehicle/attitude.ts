import type { Euler } from 'three'
import type { Grade } from '../map/grade'

/** Start with the unchanged heading of the planar solver. Rotate the
 * forward wheelbase onto the street, then the axle about that new tangent. */
export function setIncline(out:Euler,grade:Grade|undefined,x:number,z:number,yaw:number) {
  if(!grade){out.set(0,yaw,0,'YXZ');return}
  const c=Math.cos(yaw),s=Math.sin(yaw)
  const pitch=Math.atan(grade.rise(x,z,-s,-c))
  const roll=Math.atan(grade.rise(x,z,c,-s)*Math.cos(pitch))
  out.set(pitch,yaw,roll,'YXZ')
}
