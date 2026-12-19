import {LocalFrame,SPAWN,mercatorOf,tileCorner,WORLD_SIZE} from '../core/geo'
import type {Crossing} from './eastRiver'
import {Grade} from './grade'
import {roadSurfaceY} from './roadSurface'
import type {TileId} from './types'

/** Route 3 across the Shibuya valley. Stations are eastings, not
 * distances from the start of the clipped vector tile. Both decks have
 * monotone easting, including the climbing curve at Dōgenzaka. */
export type ShutoWay='main'|'sangen-in'|'sangen-out'|'aoyama-in'|'aoyama-out'
type Plan={x:number;z:number}
type Knots=readonly (readonly [number,number])[]
const centre=mercatorOf(SPAWN.lon,SPAWN.lat)
const metre=Math.cos(SPAWN.lat*Math.PI/180)
const surface=roadSurfaceY('motorway',0)
let ground:Grade|undefined
// Plan control points from OSM. The ramps must be distinguished before
// road names are joined and before the segments are split on tile edges.
const arms:Record<ShutoWay,Knots>={
  'sangen-in':[[-602,552],[-541,461],[-520,437],[-499,421],[-465,405],[-436,396],[-348,376],[-310,370]],
  'sangen-out':[[-430,422],[-322,389],[-295,381],[-266,369]],
  'aoyama-in':[[380,150],[422,153],[539,146],[566,146],[604,144]],
  'aoyama-out':[[425,139],[446,132],[605,123]],
  main:[[-859,705],[-770,673],[-700,646],[-630,604],[-585,554],[-540,487],[-495,439],[-450,414],
    [-405,398],[-315,377],[-270,365],[-180,331],[-45,277],[45,241],[180,184],[225,167],[270,157],
    [360,147],[540,137],[609,133]],
}

const corridor=Object.values(arms).flat()
const margin=31
const survey={
  west:Math.min(...corridor.map(p=>p[0]))-margin,east:Math.max(...corridor.map(p=>p[0]))+margin,
  north:Math.min(...corridor.map(p=>p[1]))-margin,south:Math.max(...corridor.map(p=>p[1]))+margin,
}

// MLIT PLATEAU 2025 bridge upper faces at 5 m intervals guide this
// simplified crest. Where the smoothed in-game terrain is higher, retain
// a clear span over the local roads. Values include the asphalt surface.
const crown:Knots=[[-835,26.98],[-700,27.47],[-630,27.36],[-540,26.97],[-450,26.55],
  [-365,25.68],[-285,24.24],[-218,23.62],[-159,21.84],[-80,17.37],[-21,14.48],
  [40,13.48],[122,13.28],[177,13.49],[220,14.08],[273,13.83],[365,14.04],
  [428,15.26],[496,15.5],[540,15.85],[615,15.12]]

function interval(knots:Knots,x:number){
  let lo=0,hi=knots.length-1
  while(hi>lo+1){
    const m=(lo+hi)>>1
    if(knots[m][0]>x)hi=m
    else lo=m
  }
  return lo
}

export function shutoLevel(x:number){
  const i=interval(crown,x)
  const [x0,y0]=crown[i],[x1,y1]=crown[i+1],span=x1-x0
  const [u,p]=crown[Math.max(0,i-1)],[v,q]=crown[Math.min(crown.length-1,i+2)]
  const d0=span*(y1-p)/(x1-u),d1=span*(q-y0)/(v-x0)
  const t=Math.max(0,Math.min(1,(x-x0)/span))
  return y0+(y1-y0)*t*t*(3-2*t)+t*(1-t)*((1-t)*d0-t*d1)
}
const ease=(x:number)=>x<=0?0:x>=1?1:x*x*(3-2*x)
export function suspension(way:ShutoWay,x:number) {
  // Keep the same crown until the *edges* have parted, which can be
  // fifty metres past an OSM fork. Both Aoyama slip roads land together.
  const west=way==='sangen-out'?(x+430)/101:way==='sangen-in'?(x+602)/171:(x+835)/212
  const east=(602.58-x)/173
  return ease(Math.min(east,west))
}

export function shutoHeight(axis:Crossing,x:number,z:number,absolute:boolean){
  const u=axis.offset+x*axis.east+z*axis.south
  const blend=suspension(axis.shuto!,u)
  const target=shutoLevel(u)-axis.bias!
  if(absolute&&blend===1)return target
  const t=axis.transverse!-x*axis.south+z*axis.east
  const street=axis.valley?(ground??=Grade.at(new LocalFrame(),true)!).elevation(u,t):0
  // Westbound the elevated OSM segment continues beyond our survey.
  // Join its nominal layer bias there. Other portals end on a local road.
  const foot=axis.shuto==='main'&&u<0?0:surface-axis.bias!
  return (absolute?street:0)+foot*(1-blend)+(target-street)*blend
}

/** Classify the whole source feature. Ramp end points touch the main
 * carriageway, so a match based on a single vertex is ambiguous. */
function tolerance(p:Knots,x:number,z:number){
  const j=interval(p,x)
  const a=p[j],b=p[j+1],dx=b[0]-a[0],dz=b[1]-a[1]
  const t=Math.max(0,Math.min(1,((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz)))
  return (x-a[0]-t*dx)**2+(z-a[1]-t*dz)**2
}

export function expresswayAt(id:TileId,span:number,valley=false){
  const corner=tileCorner(id),size=WORLD_SIZE*metre/2**id.z
  const offset=(corner.x-centre.x)*metre,transverse=(corner.z-centre.z)*metre
  // Classify overlapping parent data on BOTH sides of each tile cut.
  // The western edge of the survey lies half a metre inside one tile.
  // Stopping at the edge of the crown used to turn a 7.2 m carriageway
  // into a 14 m street there and leave a pole inside the wider strip.
  if(offset>survey.east||offset+size<survey.west||
     transverse>survey.south||transverse+size<survey.north)return
  const east=size/span
  const match=(points:Plan[],layer:number):Crossing|undefined=>{
    if(points.length<2||layer<1||layer>3)return
    const a=points[0],b=points[points.length-1]
    const first=offset+east*a.x,second=offset+east*b.x
    if(Math.min(first,second)>606||Math.max(first,second)< -835)return
    let shuto:ShutoWay|undefined
    for(const arm of Object.keys(arms) as ShutoWay[]){
      const chart=arms[arm],main=arm==='main'
      const min=chart[0][0]-3,max=chart[chart.length-1][0]+3
      let good=0
      for(const point of points){
        const x=offset+east*point.x,z=transverse+east*point.z
        if(x<min||x>max){
          if(main)continue
          good=0
          break
        }
        if(tolerance(chart,x,z)>(main?17**2:2.6**2)){
          good=0
          break
        }
        good++
      }
      if(good>=2){shuto=arm;break}
    }
    if(!shuto)return
    return {offset,east,south:0,transverse,valley,shuto,bias:roadSurfaceY('motorway',layer)}
  }
  // The OSM building layer represents the entire 15.4 × 11.2 m toll
  // canopy as a solid five-metre block. Its replacement has a clear lane.
  function gate(outer:Plan[],height:number){
    if(height<3||height>8||outer.length<4)return false
    let lowX=Infinity,highX=-Infinity,lowZ=Infinity,highZ=-Infinity
    for(const point of outer){
      const x=offset+east*point.x,z=transverse+east*point.z
      lowX=Math.min(x,lowX);highX=Math.max(x,highX)
      lowZ=Math.min(z,lowZ);highZ=Math.max(z,highZ)
    }
    return Math.abs((lowX+highX)*.5+508.76)<1.42&&Math.abs((lowZ+highZ)*.5-431.15)<1.42&&
      highX-lowX<22&&highZ-lowZ<22&&highX-lowX>12
  }
  return {match,gate,below:(points:Plan[])=>points.some(p=>
    tolerance(arms.main,offset+east*p.x,transverse+east*p.z)<margin**2)}
}
