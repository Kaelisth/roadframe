
import { CatmullRomCurve3, Vector3 } from 'three'

/** OSM sightseeing ferry. Join the split arcs in the z14 buffer overlap.
 * The plotted line doubles back at the landing. Give the 24 m hull a
 * turning basin here and bring its port side alongside the timber pier.
 * Distances use the arc-length table, not spline parameter velocity. */
const anchors=[
  [408.6,955.8],[405.2,952.5],[400.8,947.8],[385.8,939.5],[372.1,934.3],[357.5,925.8],[354.7,907],
  [368.5,868.4],[350.3,769.4],[232.7,464.1],[166.1,348.4],[91.2,278.4],
  [-126.5,120],[-165.9,74.8],[-309.3,-168.3],[-395.8,-269.4],[-482.8,-357.9],
  [-534.4,-400.2],[-605.8,-436.7],[-721,-462.4],[-816.8,-483.3],[-1131.3,-575.1],
  [-1224.1,-598],[-1281,-606.2],[-1338.3,-590.2],[-1361.7,-558.6],[-1369.5,-528.5],
  [-1362.6,-482.3],[-1321.3,-444.9],[-1253.3,-436.6],[-1112.3,-435.6],
  [-1017.5,-457],[-908.6,-467.2],[-822.6,-462.8],[-721,-440],[-605.8,-413.7],
  [-534.4,-380.2],[-482.8,-337.9],[-395.8,-244.1],[-327.3,-149.3],[-182.9,84],
  [-143.6,136.5],[72.3,331.9],[163.2,435],[222.5,519.5],[333.3,775.2],
  [375.1,864.6],[392.5,898],[431.2,926.1],
  [439.1,937.2],[441.5,943.8],[441.2,950.7],[438.2,957],[433.1,961.7],[426.6,964.1],[419.7,963.8],[413.4,960.9],
]
export const waterline=-9
export function lakeCourse() {
  const path=new CatmullRomCurve3(anchors.map(([x,z])=>new Vector3(x,waterline,z)),true)
  path.arcLengthDivisions=2048
  const length=path.getLength()
  const mps=5.28
  const ramp=35, duration=length/mps+ramp, period=duration+29
  const start=path.getLengths(anchors.length)[12]/mps+.5*ramp-23
  // At the wharf, a parabolic ease to/from rest avoids an instant reversal.
  function location(time:number,position:Vector3,tangent:Vector3) {
    const t=((time%period)+period)%period
    const d=Math.min(t,duration-t)
    const toPier=d<=0?0:d<ramp?.5*d*d/ramp:d-ramp*.5
    const u=mps*toPier/length
    const phase=t<duration/2?u:1-u
    path.getPointAt(phase,position)
    path.getTangentAt(phase,tangent)
    const slide=Math.min(1,Math.max(0,d/7))
    const berth=1.73*(1-slide*slide*(3-2*slide))
    position.x-=berth*.854
    position.z+=berth*.52
    return Math.min(1,Math.max(0,d/ramp))
  }
  return {location,period,length,start}
}
