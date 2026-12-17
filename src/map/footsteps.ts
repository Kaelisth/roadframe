import survey from '../data/crossing.bin?url&inline'
import { Sections } from '../workers/sections'
import { rhythm, zebraPaths } from './square'
import type { Point } from '../workers/clipping'

export interface WalkLane {
  crossing:number; tx:number; tz:number; x:number; z:number; along:number;
  end:number; near:number; far:number; seed:number; pace:number; row:number; rank:number; sign:number
}
function sidewalk(x:number,z:number,rings:Point[][]) {
  let inside=false
  for(const loop of rings) for(let i=0,j=loop.length-1;i<loop.length;j=i++) {
    const a=loop[i],b=loop[j]
    if((a.z>z)!==(b.z>z) && (b.x-a.x)*(z-a.z)/(b.z-a.z)+a.x>x) inside=!inside
  }
  return inside
}

/** Fit each waiting queue to the actual pavement. The angled corners mean
 * the two kerbs meet each lane at slightly different offsets. */
export function planCrowd() {
  const data=new Sections(survey)
  data.polygons() // carriageway
  const paving=data.polygons()
  const people: WalkLane[]=[]
  for(const [crossing,[x0,z0,x1,z1,width]] of zebraPaths.entries()) {
    const length=Math.hypot(x1-x0,z1-z0),tx=(x1-x0)/length,tz=(z1-z0)/length
    const ranks=crossing===1?4:3
    for(let col=0;col<4;col++) {
      const offset=(col-1.5)*(width-.2)/4
      const x=x0-tz*offset,z=z0+tx*offset
      const paved=(d:number)=>paving.some(loops=>sidewalk(x+tx*d,z+tz*d,loops))
      function kerb(start:number,dir:number) {
        for(let i=-12;i<=65;i++) if(paved(start+dir*i*.075)) return start+dir*i*.075
        return start
      }
      const near=kerb(0,-1),far=kerb(length,1)
      const sign=col<2?1:-1
      const pace=crossing===1 ? 1.65+col*.027 : 1.18+.083*((3*crossing+col)%5)
      for(let row=0;row<ranks;row++) {
        const seed=((people.length*31+15)%83)/83
        const along=near-.85-(row*1.4+seed*.22)
        const end=far+.85+((ranks-row-1)*1.4+(1-seed)*.22)
        if(!paved(along)||!paved(end)) continue
        people.push({crossing,x,z,tx,tz,along,end,near,far,seed,pace,row,rank:ranks-1-row,sign})
      }
    }
  }
  return people
}

const smooth=(v:number)=>v<=0?0:v>=1?1:v*v*(3-2*v)
const ramp=(t:number)=>t<=0?0:t>=.6?t-.3:t*t/1.2
export interface WalkPose { x:number; z:number; height:number; yaw:number; metres:number; gait:number }

/** The front person at one end becomes the last in line at the other.
 * The next return starts from that exact queue without a hidden respawn. */
export function stepPedestrian(p:WalkLane,clock:number,out:WalkPose) {
  const sign=(clock>=rhythm.period ? -1 : 1)*p.sign
  const delay=(sign>0?p.row:p.rank)*.24+p.seed*.17
  const t=clock%rhythm.period-rhythm.start-delay
  const finish=(p.end-p.along)/p.pace+.6
  const u=p.pace*(ramp(t)-ramp(t-finish+.6))
  const d=sign>0?p.along+u:p.end-u
  const walk=smooth(t/.42)*smooth((finish-t)/.54)
  const sway=.097*Math.sin(u*1.1+9*p.seed)*walk
  out.x=p.x+p.tx*d-p.tz*sway
  out.z=p.z+p.tz*d+p.tx*sway
  const climb=smooth((Math.max(p.near-d,d-p.far)+.27)/.45)
  out.height=.376+.132*climb
  out.yaw=Math.atan2(p.tx,p.tz)+(sign<0?Math.PI:0)+Math.PI*smooth((t-finish-.2)/1.31)
    +.097*(1-walk)*Math.sin(11*p.seed+clock*Math.PI/4)
  out.metres=u
  out.gait=walk
  return out
}
