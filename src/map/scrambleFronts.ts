/** Phase keys are derived from the first point in shibuya.bin. Gate them
 * geographically: the 12-bit facade phase alone is not a building id. */
export function hasShowcase(phase:number,x:number,z:number) {
  if(phase===593)return Math.hypot(x+3,z+43)<30
  if(phase===1014)return Math.hypot(x+44,z-33)<37
  if(phase===103)return Math.hypot(x-47,z+40)<42
  if(phase===3989)return Math.hypot(x+41,z+39)<32
  if(phase===1950)return Math.hypot(x+72,z+36)<31
  return false
}
