/** Angle from the dashboard, in radians. The sweep lasts 1.84 seconds
 * with a 0.76 s rest. windshield.ts uses this function's inverse. */
export function swingAt(time:number){
  const t=Math.min(1,(Math.max(0,time)%2.6)/1.84)
  return .045+2.036*(.5-.5*Math.cos(Math.PI*2*t))
}

export const armRatio=(aspect:number)=>Math.min(.654,aspect*(aspect<1?.786:.45))

/** Centre and extent of the rear view in viewport-height units. */
export const bezel=(aspect:number,short:boolean)=>({
  y:short?.553:.68,
  x:aspect>1.86?.147:aspect>1.4?.086:.021,
  width:Math.min(.505,.299*aspect),
  visible:aspect>1.18,
})
