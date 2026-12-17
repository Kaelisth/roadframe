import { ROAD_TRIPS, EXCURSIONS } from '../core/cities'
import { WORLD_SIZE,type LocalFrame } from '../core/geo'
import type { Point,RoadGraph,Route } from './roadGraph'
import curveNames from '../data/atlas/bends.json'

export const bends=curveNames.map(([label,x,z],i)=>({
  label:String(label),x:Number(x),z:Number(z),number:i+21,
}))
export interface Checkpoint extends Point {label:string}
export type Rally={
  name:string; note:string; checks:Checkpoint[]; end:Point
}
/** Use the same chart scale as the road archive. Return small control
 * points to the route worker, never a second, unconditional racing line. */
export function stageAt(frame:LocalFrame,driver:Point) {
  if(!frame?.toLocal)return
  for(const city of [...ROAD_TRIPS,...EXCURSIONS]) {
    const a=frame.toLocal(city.lon,city.lat)
    if(Math.hypot(a.x-driver.x,a.z-driver.z)>1200)continue
    const k=frame.tileSize(0)/(WORLD_SIZE*Math.cos(city.lat*Math.PI/180))
    const pt=(x:number,z:number,label='')=>({x:a.x+x*k,z:a.z+z*k,label})
    const near=(p:Point,r:number)=>Math.hypot(p.x-driver.x,p.z-driver.z)<r
    if(near(a,52)&&city.heading){
      const onAxis=(d:number,label='')=>pt(d*Math.sin(city.heading!),-d*Math.cos(city.heading!),label)
      // Mid-span starts on the OSM motorways may be miles from a junction.
      // Give those long unbroken links an explicit skyline-to-skyline run.
      if(city.id==='gate')return {
        name:'Golden Gate crossing',note:'Follow the northbound deck past the south tower.',
        checks:[onAxis(274,'South tower'),onAxis(615,'The strait'),onAxis(910,'Midspan')],end:onAxis(1190),
      } satisfies Rally
      if(city.id==='brooklyn')return {
        name:'East River crossing',note:'Pass both stone towers towards Manhattan.',
        checks:[onAxis(148,'Brooklyn tower'),onAxis(390,'Midspan'),onAxis(633,'Manhattan tower')],end:onAxis(706),
      } satisfies Rally
      if(city.id==='fuji')return {
        name:'Lake crossing',note:'Follow the southbound causeway towards Mount Fuji.',
        checks:[onAxis(165,'Open water'),onAxis(384,'South shore'),onAxis(710,'Lakeside')],end:onAxis(962),
      } satisfies Rally
    }
    if(city.id==='iroha'&&near(a,58)){
      return {
        name:'Iroha descent',note:'Run all 28 bends in order. Brake before the hairpins.',
        checks:bends.map(b=>pt(b.x,b.z,b.number+' · '+b.label)),end:pt(921,113),
      } satisfies Rally
    }
    if(city.id!=='bixby')continue
    if(near(pt(241.4,-852.7),62)){
      return {
        name:'Two bridges',note:'Cross Rocky Creek and Bixby Creek before the southern climb.',
        checks:[pt(137,-726,'Rocky Creek Bridge'),pt(-11,-456,'Highway 1'),pt(-35,-14,'Coast road'),
          pt(178,157,'Bixby Creek Bridge')],end:pt(261,459),
      } satisfies Rally
    }
    if(near(a,59)){
      return {
        name:'Cabrillo sprint',note:'Cross the arch and climb the southbound coast road.',
        checks:[pt(178,157,'Bixby Creek Bridge'),pt(280,529,'Clifftop'),pt(384,805,'Mile 59')],
        end:pt(334,1350),
      } satisfies Rally
    }
  }
}

/** Require every real-world control in route order, and project it onto
 * the connected asphalt. If a necessary tile hasn't arrived or the map
 * has changed, a normal local course is offered instead. */
export function rallyRoute(graph:RoadGraph,stage:Rally):Route|undefined {
  const route=graph.to(stage.end,42)
  if(!route)return
  const controls:{s:number;label:string}[]=[]
  let last=0
  for(const target of stage.checks) {
    let at=0,best=18**2
    for(let i=1;i<route.path.length;i++) {
      const a=route.path[i-1],b=route.path[i]
      if(b.s<last+20)continue
      const u=target.x-a.x,v=target.z-a.z,dx=b.x-a.x,dz=b.z-a.z
      const t=Math.max(0,Math.min(1,(dx*u+dz*v)/Math.max(.0001,dx*dx+dz*dz)))
      const d=(u-dx*t)**2+(v-dz*t)**2
      const s=a.s+t*(b.s-a.s)
      if(d<best && s>last+18) {at=s;best=d}
    }
    if(!at||at>route.length-18)return
    controls.push({s:at,label:target.label})
    last=at
  }
  return {...route,controls}
}
