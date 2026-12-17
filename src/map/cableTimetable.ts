import { calStart,calEnd,railAt,stops } from './california'

const cruise=4.24
const runUp=3.75
const dwell=5.5
const w=calStart+8,e=calEnd-8
const direction=(x:number,z:number)=>Math.abs(z-railAt(0,x).z)<Math.abs(z-railAt(1,x).z)?0:1

/** A synthetic timetable over the two surveyed tracks. Stop points for
 * the two directions may be on opposite sides of a crossing. Each run
 * ends with a longer layover before the gripman changes ends. */
function schedule(way:number){
  const line=stops.filter(({x,z})=>x>w&&x<e&&direction(x,z)===way)
  const points=[{x:w,name:'Van Ness Avenue'},...line,{x:e,name:'Drumm Street'}]
  if(way===1)points.reverse()
  let time=0
  const legs=points.slice(1).map((b,i)=>{
    const a=points[i]
    const d=Math.hypot(a.x-b.x,railAt(way,a.x).z-railAt(way,b.x).z)
    const departure=time+(i?dwell:20)
    const leg={name:a.name,x:a.x,dx:b.x-a.x,start:time,departure,end:departure+d/cruise+runUp}
    time=leg.end
    return leg
  })
  return {legs,time}
}

export const rides=[schedule(0),schedule(1)]
export const period=rides[0].time+rides[1].time
export function cablePose(clock:number){
  const phase=((clock%period)+period)%period
  const way=phase<rides[0].time?0:1
  const t=phase-way*rides[0].time
  const run=rides[way].legs.find(l=>t<l.end)??rides[way].legs.at(-1)!
  const a=Math.max(0,t-run.departure),b=run.end-t
  const total=run.end-run.departure-runUp
  // Integral of a trapezoidal speed profile. Position and velocity are
  // continuous at all three phases, including across a dropped frame.
  const travel=a<runUp?a*a/(2*runUp):b<runUp?total-b*b/(2*runUp):a-runUp*.5
  const x=run.x+run.dx*travel/total
  const left=a===0?run.departure-t:0
  return {...railAt(way,x),way,stop:run.name,waiting:left,
    speed:cruise*Math.min(1,a/runUp,b/runUp),braking:b<runUp||a===0}
}

function timeAt(way:number,x:number) {
  let l=way*rides[0].time,r=l+rides[way].time
  for(let i=0;i<28;i++){
    const t=(l+r)/2
    if((cablePose(t).x<x)===(way===0)) l=t
    else r=t
  }
  return (l+r)/2
}

/** Offset the runs to meet along the line rather than spawning a convoy. */
export const services=[0,1].flatMap(way=>{
  const anchor=timeAt(way,way===0?-550:-594)
  return Array.from({length:3},(_,i)=>anchor+i*period/3)
})
