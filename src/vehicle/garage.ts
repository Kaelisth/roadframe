/** The last ratio is also the vehicle's terminal speed. Ratios are road
 * speeds in km/h at the crankshaft red line, cut times are in seconds.
 * Automatic, sequential, sound and the garage read the same profiles. */
export const garage={
  gt: { name:'GT', title:'Grand tourer', acceleration:9.5,brakes:16,yaw:2,grip:14,drift:1.25,roll:1,voice:1,
    line:6500,cut:.143,ratios:[57,95,139,184,226,268] },
  apex: { name:'Apex R', title:'Track special', acceleration:11.2,brakes:18.2,yaw:2.15,grip:16.8,drift:1.6,roll:.72,voice:1.17,
    line:6900,cut:.096,ratios:[66,105,148,188,224,268,306] },
  spyder: { name:'Spyder', title:'Open roadster', acceleration:8.4,brakes:14.6,yaw:2.29,grip:11.4,drift:.97,roll:1.24,voice:.83,
    line:6600,cut:.161,ratios:[53,89,128,169,207,238] },
  s72: {name:'S72',title:'Vintage fastback',acceleration:7.7,brakes:13.7,yaw:2.12,grip:9.78,drift:.88,roll:1.38,voice:.714,
    line:6020,cut:.236,ratios:[50,82,120,160,204]},
  r4: {name:'R4',title:'Gravel special',acceleration:10.5,brakes:16.9,yaw:2.25,grip:15,drift:1.32,roll:1.06,voice:.932,
    line:6550,cut:.117,ratios:[46,81,116,151,187,222]},
  f6: {name:'F6',title:'Single-seater',acceleration:12.73,brakes:19.8,yaw:2.34,grip:19.1,drift:1.83,roll:.46,voice:1.57,
    line:9200,cut:.085,ratios:[81,123,161,199,235,269,301,332]},
  vx: {name:'VX12',title:'V12 hypercar',acceleration:12.31,brakes:19.4,yaw:1.98,grip:17.75,drift:1.99,roll:.54,voice:1.328,
    line:8650,cut:.101,ratios:[96,147,196,243,287,329,371,412]},
} as const
export type VehicleModel=keyof typeof garage
export const models=Object.keys(garage) as VehicleModel[]
export const topSpeed=(model:VehicleModel)=>garage[model].ratios.at(-1)!

/** Traction-limited launch followed by the constant-power portion of
 * the torque curve. Physical input and the Pro field share this taper. */
export const shaftLoad=(speed:number,limit:number)=>Math.min(1,(limit*.34+4)/(speed+4))
export const airResistance=(acceleration:number,ratioSquared:number)=>.164*acceleration*ratioSquared
