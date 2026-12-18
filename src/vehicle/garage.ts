/** All cars share the collision envelope and 120 km/h test limit. Changes
 * in wheel response, grip and mass are confined to the vehicle controller. */
export const garage={
  gt: { name:'GT', title:'Grand tourer', acceleration:9.5,brakes:16,yaw:2,grip:14,drift:1.25,roll:1,voice:1 },
  apex: { name:'Apex R', title:'Track special', acceleration:11.2,brakes:18.2,yaw:2.15,grip:16.8,drift:1.6,roll:.72,voice:1.17 },
  spyder: { name:'Spyder', title:'Open roadster', acceleration:8.4,brakes:14.6,yaw:2.29,grip:11.4,drift:.97,roll:1.24,voice:.83 },
  s72: {name:'S72',title:'Vintage fastback',acceleration:7.7,brakes:13.7,yaw:2.12,grip:9.78,drift:.88,roll:1.38,voice:.714},
  r4: {name:'R4',title:'Gravel special',acceleration:10.5,brakes:16.9,yaw:2.25,grip:15,drift:1.32,roll:1.06,voice:.932},
  f6: {name:'F6',title:'Single-seater',acceleration:12.73,brakes:19.8,yaw:2.34,grip:19.1,drift:1.83,roll:.46,voice:1.57},
} as const
export type VehicleModel=keyof typeof garage
export const models=Object.keys(garage) as VehicleModel[]
