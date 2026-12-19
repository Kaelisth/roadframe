
/** Station and transverse metres in the Bay Bridge reference frame,
 * measured from the bundled OpenStreetMap centre lines. Each path starts
 * at the bridge and ends on the island, including the short segments where
 * a single ramp is split across different OSM layer numbers. */
type Point=[number,number]
const paths:Point[][]=[
  [[3132.74,4.52],[3165.69,6.93],[3203.43,12.09],[3222.69,18.06],[3231.31,23.13],
   [3234.19,28.73],[3234.46,33.44],[3229.78,45.44],[3223.15,56.6],[3206.52,79.32],
   [3195.13,91.43],[3188.29,97.22],[3181.97,100.71]],
  [[3559.08,19.69],[3542.09,18.61],[3480.24,21.48],[3422.24,22.33],[3273.73,32.36],
   [3259.43,35.19],[3248.29,40.28],[3243.3,43.89]],
  [[3609.49,-10.59],[3576.52,-24.73],[3519.13,-31.19],[3484.85,-33.72],[3406.23,-34.59],
   [3390.13,-38.28],[3372.37,-46.13],[3362.89,-52.95],[3354,-62.73],[3338.6,-86.79],
   [3329.48,-93.91],[3320.45,-98.01],[3310.28,-100.53],[3304.29,-101.03],[3293.79,-99.57],
   [3281.37,-95.25],[3272.61,-86.6]],
  [[3166.55,.64],[3187.86,-1.93],[3218.26,-9.1],[3294.63,-17.46],[3308.99,-20.95],
   [3318.63,-24.16],[3327.17,-30.15],[3331.24,-34.83],[3334.29,-39.26],[3336.43,-44.78],
   [3337.59,-50.71],[3336.49,-61.51],[3333.02,-72.18],[3329.48,-77.84],[3322.61,-83.77],
   [3319.09,-85.74],[3310.61,-88.45],[3302.27,-88.81],[3284.17,-84.63],[3273.42,-84.19]],
]

export const islandRamps=paths.map((path,i)=>{
  let length=0
  const segments=path.slice(1).map(([end,side],j)=>{
    const [x,z]=path[j]
    const l=Math.hypot(end-x,side-z),tx=(end-x)/l,tz=(side-z)/l
    const start=length
    length+=l
    return {x,z,tx,tz,l,start}
  })
  const [u,t]=path.at(-1)!
  return {
    u,t,length,hold:[82,118,42,105][i],way:i<2?'east' as const:'west' as const,off:!(i%2),
    station(x:number,z:number){
      let s=0,distance=Infinity
      for(const p of segments){
        const dx=x-p.x,dz=z-p.z
        const h=Math.min(p.l,Math.max(0,p.tx*dx+p.tz*dz))
        const gap=(dx-p.tx*h)**2+(dz-p.tz*h)**2
        if(gap<distance){distance=gap;s=p.start+h}
      }
      return {s,distance}
    },
  }
})

/** Match the entire directed line. Crossing at a point or sharing a layer
 * is insufficient. The separate loops are not monotone in either axis. */
export function islandLink(path:Point[],sign:number) {
  for(const [i,link] of islandRamps.entries()){
    const a=link.station(...path[0]),b=link.station(...path.at(-1)!)
    if(a.distance>1.6**2||b.distance>1.6**2||(b.s-a.s)*sign*(link.off?1:-1)<1)continue
    if(path.every(p=>link.station(...p).distance<1.6**2))return i
  }
}

export function islandRoadGap(u:number,t:number){
  let best=Infinity
  if(u>3110&&u<3630&&t> -125&&t<124){
    for(const r of islandRamps)best=Math.min(best,r.station(u,t).distance)
  }
  return Math.sqrt(best)
}
