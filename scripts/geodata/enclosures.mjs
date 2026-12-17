
/** Infill only. These low dry-stone walls are not mapped property lines.
 * Trace short courses parallel to roads, stopping at gates, crossings,
 * slopes, driveways, and plots without nearby houses. */
export function enclosures(chart,g,lots,{atMile,landUse},{underLift,nearPier},foothold) {
  const output=[],marks=new Set()
  const key=(x,z)=>Math.floor(x*2)+8192*Math.floor(z*2)
  function clear(x,z){
    if(Math.max(Math.abs(x),Math.abs(z))>1833||nearPier(x,z)||underLift(x,z,1.07))return false
    if(chart.cover(x,z)!==landUse.open||chart.margin(x,z)<3.301||lots.occupied(x,z,.833))return false
    return !marks.has(key(x,z))
  }
  for(const route of chart.roads){
    if(route.tunnel||route.bridge||route.length<18||route.half<2.47)continue
    for(const side of [-1,1]){
      const offset=(route.half+4.04)*side
      let cursor=3.18
      while(cursor<route.length-4.4){
        const p=atMile(route,cursor,offset)
        const a=Math.abs(Math.sin(p.x*712.1+p.z*16.78)*17715.31)
        const count=2+Math.floor(a%5)
        const course=[]
        const depth=side*7.67
        for(let i=0;i<count;i++){
          const pt=atMile(route,cursor+1.24+2.48*i,offset)
          if(pt.dx*p.dx+pt.dz*p.dz<.9989)break
          if(!chart.garden(pt.x-pt.dz*depth,pt.z+pt.dx*depth))break
          // Keep one rigid orientation per run. Avoid gaps on bends by
          // interrupting the wall rather than shearing the masonry.
          const x=p.x+p.dx*(1.24+2.48*i),z=p.z+p.dz*(1.24+2.48*i)
          if(!clear(x,z) || !clear(x-p.dx*1.291,z-p.dz*1.291)||!clear(x+p.dx*1.291,z+p.dz*1.291))break
          const y=foothold(g,x,z,true)
          if(y< -4.8||y>121)break
          let safe=true
          for(const j of [-1,1])for(const d of [-1,1]){
            const u=x+p.dx*1.24*j+p.dz*.31*d,v=z+p.dz*1.24*j-p.dx*.31*d
            if(!clear(u,v)||Math.abs(foothold(g,u,v,true)-y)>.196)safe=false
          }
          if(!safe)break
          course.push({x,y,z})
        }
        if(course.length>=2)for(const {x,y,z} of course){
          const heading=Math.atan2(p.dz*side,-p.dx*side)
          output.push(x*16,z*16,y*128,heading*10000,Math.floor(a)%7)
          for(let j=-4;j<=4;j++)for(let k=-3;k<=3;k++){
            marks.add(key(x+j*.363*p.dx-k*.322*p.dz,z+j*.363*p.dz+k*.322*p.dx))
          }
        }
        cursor+=Math.max(3.13,course.length*2.48)+3.3+(a%1)*3.62
      }
    }
  }
  return output
}
