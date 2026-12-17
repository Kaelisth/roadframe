
import type { Grade } from './grade'

// OpenStreetMap aerialway, in survey metres from the Kawaguchiko departure.
// Use the same line for the towers, the forest opening and the cabin path.
export const lakeside={x:589.5,z:1000.8},fujimidai={x:1002.1,z:1037.7}
const dx=fujimidai.x-lakeside.x,dz=fujimidai.z-lakeside.z
export const tenjoLength=Math.hypot(dx,dz)
const c=dx/tenjoLength,s=dz/tenjoLength
export const tenjoYaw=-Math.atan2(dz,dx)
export function onLine(x:number,z=0) {
  return {x:lakeside.x+x*c-z*s,z:lakeside.z+x*s+z*c}
}

export const landing={x:403.5,z:962.86,yaw:Math.atan2(.52,.854)}

export function nearPier(x:number,z:number) {
  if(x<374||x>452||z<945||z>1028)return false
  const dx=x-landing.x,dz=z-landing.z
  const u=.854*dx-.52*dz,v=.52*dx+.854*dz
  return u> -21&&u<12&&v>=0&&v<50
}

export function underLift(x:number,z:number,crown=0) {
  if(x<558||x>1052||z<957||z>1078)return false
  const along=(x-lakeside.x)*c+(z-lakeside.z)*s
  if(along< -21||along>tenjoLength+31)return false
  const across=(z-lakeside.z)*c-(x-lakeside.x)*s
  if(along>tenjoLength-10&&across>=0)return across<22+crown
  return Math.abs(across)<(along<13||along>tenjoLength-13?11:4.58)+crown
}

export function stationPlot(g:Grade,ring:{x:number;z:number}[]) {
  const k=8/g.step
  let sx=0,sz=0
  for(const p of ring){sx+=p.x;sz+=p.z}
  const x=(sx/ring.length-g.lowX)*k-2048,z=(sz/ring.length-g.lowZ)*k-2048
  const along=(x-lakeside.x)*c+(z-lakeside.z)*s
  return (along<=9||along>=tenjoLength-9)&&underLift(x,z)
}
