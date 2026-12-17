import { LocalFrame, SPAWN } from '../core/geo'

/** The plaza geometry, crowd, AI queue and signal program share the same
 * Shibuya metre chart. Timings and paint are an artistic reconstruction. */
export const zebraPaths=[
  [-20.8,-11.85,-23.5,4.35,6.35],
  [-8.93,-11.47,20.91,15.18,5.15],
  [14,-19.35,28.1,-15.05,5.3],
  [35.8,-2.55,34.2,12.7,5.5],
  [-10.2,15.2,18.3,22.55,4.85],
] as const
export const tactilePaths=[
  [-72,-16.5,-46,-17.6],[-46,-17.6,-16,-13.65],
  [-70,6.1,-50,4.65],[-50,4.65,-23,7.5],[37,15.8,53,17.25],
] as const
export const plazaTile=new LocalFrame().tileAt(0,0)
export const rhythm={period:72,start:37,flash:61,end:70,green:12,amber:3,vertical:16} as const
export interface Square { x:number; z:number; scale:number; time:number }

export function locateSquare(frame:LocalFrame,time:number):Square {
  const {x,z}=frame.toLocal(SPAWN.lon,SPAWN.lat)
  const scale=frame.tileSize(plazaTile.z)/metreSpan
  return {x,z,scale,time}
}
const metreSpan=new LocalFrame().tileSize(plazaTile.z)

export function onPlaza(x:number,z:number) {
  return x>=-34 && x<=43 && z>=-25 && z<=22
}

/** Separate perpendicular approach gates. A vehicle already inside is
 * allowed to clear the junction. Positive X east, positive Z south. */
const approaches=[
  [-31.7,-5.01,.989,.147,9.6,0],
  [42.2,5.43,-.997,-.07,9,0],
  [22.9,-23.1,-.26,.965,8.5,rhythm.vertical],
  [-9.6,23,.388,-.922,5.7,rhythm.vertical],
] as const

export function plazaStop(time:number,x:number,z:number,tx:number,tz:number,speed:number) {
  if (x< -85 || x>95 || Math.abs(z)>74) return Infinity
  const now=time%rhythm.period
  let gap=Infinity
  for(const [ax,az,ux,uz,reach,starts] of approaches) {
    if(tx*ux+tz*uz<.77) continue
    const phase=now-starts
    if(phase>=0 && phase<rhythm.green) continue
    const dx=ax-x,dz=az-z
    if(Math.abs(dx*uz-dz*ux)>reach) continue
    const d=dx*ux+dz*uz-2.72
    if(d<-.65 || d>42) continue
    if(phase>=rhythm.green && phase<rhythm.green+rhythm.amber && speed>3 && d<speed*speed/11) continue
    gap=Math.min(gap,Math.max(0,d))
  }
  return gap
}
