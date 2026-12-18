import type { BayCircuit } from '../core/cities'
import type { LocalFrame } from '../core/geo'
import { circuitPair,datum,routeName } from '../map/daiba'
import type { RoadIndex } from '../map/roadIndex'
import type { Trip } from './itinerary'
import type { RoutePoint } from './roadGraph'
import type { Driver } from './session'

// Station on the signed OSM alignment, never a nearest query in X/Z.
const high:[number,string][]=[
  [11524,'Main cable'],[11940,'West anchorage'],[12668,'Shibaura'],[13205,'Daiba Route'],
  [13740,'C1'],[14432,'Shiodome'],[14947,'Shiodome'],[15404,'Tokyo'],[15855,'Shiba Park'],
  [16206,'Shiba Park'],[17058,'C1'],[17808,'C1'],[399,'Shibaura'],[1007,'Daiba Route'],
  [1416,'West anchorage'],[1818,'Upper crossing'],[2201,'East anchorage'],[2912,'Daiba Route'],
  [3580,'Odaiba'],[4220,'Bayshore Route'],[4758,'Ariake Junction'],[5550,'Harumi Route'],
  [6140,'Toyosu'],[6610,'Toyosu'],[7190,'Harumi Route'],[7895,'Ariake Junction'],
  [8509,'Bayshore Route'],[9345,'Odaiba'],[9800,'Daiba Route'],[10570,'Sea gate'],
]
const low:[number,string][]=[
  [954,'Spiral climb'],[1410,'Yurikamome'],[1695,'West anchorage'],[1979,'Main cable'],
  [2350,'East anchorage'],[2775,'Rainbow Bridge'],[3268,'Yurikamome'],[3645,'Odaiba'],
  [3930,'Odaiba'],[4530,'Sea gate'],[5020,'Yurikamome'],[5538,'East anchorage'],
  [5875,'Main cable'],[6158,'West anchorage'],[6510,'Spiral descent'],[6855,'Spiral descent'],
  [7210,'Shibaura'],[7764,'Shibaura'],[425,'Yurikamome'],
]

/** Plan beyond the current 3x3 from the same small chord table as the
 * collision tiles. Only the grid needs to be resident. If the driver has
 * left the grid behind, start a rolling loop on their actual signed strip. */
export function bayLap(name:BayCircuit,frame:LocalFrame,index:RoadIndex,driver:Driver):Trip|undefined {
  const course=circuitPair()[name],a=course.rows
  const top=name==='rainbow',origin=datum(frame)
  let start=course.grid
  const first=a[start]
  const hit=index.resolve(driver.key,driver.x,driver.z)
  if(!hit?.crossing?.viaduct || hit.source!=='archive')return
  const {phase}=hit.crossing.viaduct
  if(Math.hypot(first.x*origin.scale+origin.x-driver.x,first.z*origin.scale+origin.z-driver.z)>170 ||
    Math.min(Math.abs(phase-start),a.length-Math.abs(phase-start))>50)start=phase
  const length=course.length*origin.scale
  function since(s:number){return (s<a[start].s?s+course.length-a[start].s:s-a[start].s)*origin.scale}
  const path:RoutePoint[]=[]
  for(let i=0;i<a.length;i++){
    const j=(i+start)%a.length,p=a[j]
    path.push({x:origin.x+p.x*origin.scale,z:origin.z+p.z*origin.scale,s:since(p.s),y:p.y,
      width:p.width*origin.scale,kind:top?'motorway':'tertiary',layer:top?4:2,name:routeName(name,p.u),key:name+'/'+j})
  }
  const grid=path[0]
  const key=index.query(grid.x,grid.z,3).find(h=>h.line.id===grid.key&&h.source==='archive')?.key
  if(!key)return
  grid.key=key
  path.push({...grid,s:length})
  const controls=(top?high:low).map(([u,label])=>({s:since(course.station(u)),label}))
    .filter(g=>g.s>44&&g.s<length-42).sort((a,b)=>a.s-b.s)
  const route={length,path,controls,lap:{length,count:1,gates:controls.length+1,
    sectors:[controls[Math.floor(controls.length/3)].s,controls[Math.floor(2*controls.length/3)].s]}}
  return {mode:'sprint',length,note:top?
    'Run both directions above the bay via Shiodome, Shiba Park and Toyosu.':
    'Climb the spiral, run beside the railway and return from Odaiba.',
    legs:[{route,name:top?'Rainbow Express':'Shibaura Spiral'}]}
}
