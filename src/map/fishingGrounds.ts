/** A closed run in the sound north of Eldhusøya. The same analytic
 * position is used for the navigation lights, wake and binocular goal. */
export function fishingBoat(seconds:number) {
  const t=seconds*.02384+.74
  const x=122+142*Math.cos(t),z=-505+118*Math.sin(t)
  const vx=-3.38528*Math.sin(t),vz=2.81312*Math.cos(t)
  return {x,z,vx,vz,heading:Math.atan2(vx,-vz)}
}
