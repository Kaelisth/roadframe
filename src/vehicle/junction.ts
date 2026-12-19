import { forkEdges } from '../map/fork'
import { throat } from '../map/streetJoint'
import { separated } from '../map/eastRiver'
import type { RoadHit } from '../map/roadIndex'
import { sameNetwork } from '../map/types'
import type { RoadMotion } from './roadConstraint'

const clamp=(x:number,a:number,b:number)=>Math.max(a,Math.min(b,x))

/** Mixed sources are joined only by a matching, intentional continuation
 * from an actual tile cut. A coincidental crossing between a placeholder
 * street and a surveyed street is never a portal. */
export function linkedNetwork(a:RoadHit,b:RoadHit){
  if(sameNetwork(a.source,b.source))return true
  const grid=a.source==='mock'?a:b,road=a.source==='mock'?b:a
  if(!grid.line.outlet||grid.startVertex||road.line.layer!==grid.line.layer||
      road.line.brunnel!==grid.line.brunnel||road.crossing)return false
  const dot=grid.tx*road.tx+grid.tz*road.tz
  const matches=(x:number,z:number)=>(x-grid.ax)**2+(z-grid.az)**2<.05**2
  return dot>.999&&!road.endVertex&&matches(road.bx,road.bz)||
         dot<-.999&&!road.startVertex&&matches(road.ax,road.az)
}

/** Only a true terminal pointing into a receiving road can complete a T.
 * Clipped tile seams and interior vertices are never extended this way. */
export function mouth(a:RoadHit,b:RoadHit,end:boolean){
  if(a.line.layer!==b.line.layer||!(end?a.endNode:a.startNode))return -1
  const sign=end?1:-1
  return throat(end?a.bx:a.ax,end?a.bz:a.az,sign*a.tx,sign*a.tz,a.width,
    b.ax,b.az,b.tx,b.tz,b.length,b.width)
}

/** Cover the small triangular notch at an oblique entry before insetting
 * the road union. These temporary strips never change the indexed line. */
export function pavedStrips(roads:RoadHit[]){
  return roads.map(a=>{
    if(!a.startNode&&!a.endNode)return a
    let before=0,after=0
    for(const b of roads){
      if(a===b||!sameNetwork(a.source,b.source)||a.line.layer!==b.line.layer)continue
      if(a.startNode&&!separated(a.crossing,b.crossing,a.ax,a.az))
        before=Math.max(before,mouth(a,b,false))
      if(a.endNode&&!separated(a.crossing,b.crossing,a.bx,a.bz))
        after=Math.max(after,mouth(a,b,true))
    }
    if(!before&&!after)return a
    return {...a,ax:a.ax-a.tx*before,az:a.az-a.tz*before,
      bx:a.bx+a.tx*after,bz:a.bz+a.tz*after,length:a.length+before+after}
  })
}

/** Briefly finish a correction made at a motorway lane drop. A legal
 * trajectory and an explicit turn never arm this. Only resident keys are
 * needed, so a floating-origin shift needs no additional transform. */
export class LaneDrop {
  private approach?:string
  private exit?:string
  private sign=1

  clear(){
    this.approach=this.exit=undefined
  }

  preview(hit:RoadHit,speed:number){
    if(hit.line.roadClass!=='motorway'||speed<=42)return 0
    const range=Math.min(50,speed*.62+3)
    return Math.min(hit.t,1-hit.t)*hit.length<=range+1?range:0
  }

  arm(from:RoadHit,to:RoadHit,direction:number){
    this.approach=from.key
    this.exit=to.key
    this.sign=direction
  }

  finish(m:RoadMotion,hit:RoadHit,half:number,speed:number,dt:number){
    if(!this.exit||this.approach===hit.key)return
    if(this.exit===hit.key){
      const start=(this.sign>0?hit.t:1-hit.t)*hit.length
      const along=this.sign*(m.vx*hit.tx+m.vz*hit.tz)/speed
      const across=this.sign*(m.vz*hit.tx-m.vx*hit.tz)/speed
      if(start<Math.min(hit.length*.5,clamp(speed*.31,4,18))&&along>.95&&Math.abs(across)>.0005){
        // At constant angular speed the lateral excursion is
        // speed * (1-cos(angle)) / rate. Leave half the clearance
        // available when unwinding the inward heading at the seam.
        const room=Math.max(.3,(hit.width*.5-half)*.5)
        const rate=clamp(speed*(1-along)/room,.42,2.1)
        return adjustHeading(m,-Math.atan2(across,along),dt,rate)
      }
    }
    this.clear()
  }
}

/** Find a continuation incident on the *forward* endpoint. Look through
 * short clipped edges in the same street, never across a gap or a deck.
 * Only constrain a heading that is about to miss a narrowing. A deliberate
 * turn always retains the entire connected intersection. */
export function taper(m:RoadMotion,hit:RoadHit,nearby:RoadHit[],half:number,dt:number,speed:number,
  guide?:LaneDrop,preview=0) {
  if(speed<2||Math.abs(m.steerTarget??m.steering??0)>.035||!dt){
    guide?.clear()
    return m
  }
  if(Math.abs(m.steering??0)>.035)guide?.clear()
  const finish=guide?.finish(m,hit,half,speed,dt)
  if(finish)return finish
  const ux=m.vx/speed,uz=m.vz/speed
  // Look ahead to the real splitter island after the OSM fork point.
  // At neutral steering, only a trajectory aimed into the nose needs a
  // correction. The angle to either clear tangent is computed from the
  // same kerb the tyre solver uses, without choosing a destination.
  if(hit.fork&&ux<-.58){
    const {x,z,k}=hit.fork
    const u=(m.x-x)/k,v=(m.z-z)/k
    // For the last car length before the opening, use its actual
    // cross-section. The road under the nose can still be the short
    // turn connector whose tangent points into the opposite pavement.
    if(u<=-101.8&&u> -116){
      const [south,north,island]=forkEdges
      const [a,b]=v< -5?[north.at(-1)!,island[0]]:[island.at(-1)!,south[0]]
      const width=Math.hypot(b[0]-a[0],b[1]-a[1])
      const tx=(a[1]-b[1])/width,tz=(b[0]-a[0])/width
      const forward=ux*tx+uz*tz
      if(forward>.73){
        const dx=u-.5*(a[0]+b[0]),dz=v-.5*(a[1]+b[1])
        const along=dx*tx+dz*tz,lateral=dz*tx-dx*tz
        const reach=clamp(speed*.56,6,12)-along
        if(reach>.1){
          const angle=Math.atan2(uz*tx-ux*tz,forward)
          const off=lateral+Math.tan(angle)*reach
          const safe=Math.max(0,width*.5-(half+.32)/k)
          const desired=clamp(off,-safe,safe)
          return adjustHeading(m,Math.atan2(desired-lateral,reach)-angle,dt)
        }
      }
    }
    if(u<-86.8&&u> -101.8&&v> -19&&v<9){
      const island=forkEdges[2],angle=Math.atan2(uz,-ux)
      let lo=Infinity,hi=-Infinity
      // At speed the far tip can be the first contact. Include both
      // portal corners when taking the angular silhouette. Only tracing
      // the rounded nose would aim an otherwise clear line at the tail.
      for(let i=0;i<island.length;i++){
        const dx=u-island[i][0],dz=island[i][1]-v
        const distance=Math.hypot(dx,dz)
        if(distance>Math.min(27,5.75+.75*speed))continue
        const a=Math.atan2(dz,dx),r=Math.asin(Math.min(1,(half+.23)/(k*distance)))
        lo=Math.min(lo,a-r)
        hi=Math.max(hi,a+r)
      }
      if(angle<=lo||angle>=hi)return m
      return adjustHeading(m,angle-(angle-lo<hi-angle?lo:hi),dt)
    }
  }
  if(Math.abs(m.steering??0)>.035)return m
  const along=ux*hit.tx+uz*hit.tz
  if(Math.abs(along)<.81)return m
  let sign=along>0?1:-1
  const reach=clamp(speed*.54+3.8,9,24)
  const look=Math.max(reach,preview)
  let from=hit,rotation=0,forecourt=false
  for(let i=0;i<6;i++){
    const ex=sign>0?from.bx:from.ax,ez=sign>0?from.bz:from.az
    const dx=ex-m.x,dz=ez-m.z
    if(dx*dx+dz*dz>look*look||dx*ux+dz*uz< -1.1)break
    let next:RoadHit|undefined,side=1,best=-Infinity
    for(const h of nearby){
      if(h===from||h.key===hit.key||h.line.layer!==hit.line.layer||!linkedNetwork(from,h))continue
      if(from.crossing?.shuto&&from.crossing.shuto!==h.crossing?.shuto)continue
      const dot=ux*h.tx+uz*h.tz,dir=dot>=0?1:-1
      if(Math.abs(dot)<.79||sign*dir*(from.tx*h.tx+from.tz*h.tz)<.75)continue
      const x=dir>0?h.ax:h.bx,z=dir>0?h.az:h.bz
      if((ex-x)**2+(ez-z)**2>.6**2||separated(from.crossing,h.crossing,ex,ez))continue
      const score=Math.abs(dot)+.059*sign*dir*(from.tx*h.tx+from.tz*h.tz)+
        (h.line.name&&h.line.name===from.line.name?.053:0)
      if(score>best){next=h;side=dir;best=score}
    }
    if(!next)break
    // At 268 km/h the ordinary 24 m window is barely a third of
    // a second. Only extend it for a confirmed narrowing in front.
    const drop=from===hit&&from.line.roadClass==='motorway'&&next.line.roadClass==='motorway'&&
      from.width-next.width>=1.2&&sign*side*(from.tx*next.tx+from.tz*next.tz)>.94
    if(dx*dx+dz*dz>reach*reach&&!drop)break
    const tx=next.tx*side,tz=next.tz*side
    const x=m.x-(side>0?next.ax:next.bx),z=m.z-(side>0?next.az:next.bz)
    // Solve against the next lane's cross-section. This changes the
    // velocity incrementally; it never teleports a car sideways.
    // A fast approach to the first generated cross street can drift
    // through its open mouth and strike the far corner. Check the next
    // 0.55 s (up to 30 m) when the normal short preview ends inside
    // the junction. A clear path or any steering input is left alone.
    const landing=from.line.gridLink&&!next.line.gridLink&&next.source==='mock'&&ux*tx+uz*tz>.91
    const reachOnLane=Math.max(.65,Math.min(speed*.17,next.width*.6+1.25))
    const lookInto=landing?Math.max(reachOnLane,Math.min(30,speed*.55)):reachOnLane
    const target=next.width<from.width-.08?0:Math.min(.75*next.length,lookInto)
    const ahead=target-(x*tx+z*tz)
    if(ahead>.04){
      const across=z*tx-x*tz
      const ratio=(uz*tx-ux*tz)/(uz*tz+ux*tx)
      const predicted=across+ratio*ahead
      const safe=Math.max(0,next.width*.5-half-.09)
      if(Math.abs(predicted)>safe){
        const goal=clamp(predicted,-safe,safe)
        const turn=Math.atan2(goal-across,ahead)-Math.atan(ratio)
        if(Math.abs(turn)>Math.max(.00001,Math.abs(rotation))){
          rotation=turn
          if(drop)guide?.arm(from,next,side)
          else guide?.clear()
          forecourt=!!next.fork&&ux<-.58
        }
      }
    }
    if(next.length>reach)break
    from=next
    sign=side
  }
  // Spread the approach to the measured plaza over the width of the
  // opening. Keep the normal rate for imminent contact with the island
  // (above), especially after a late steering release.
  return adjustHeading(m,rotation,dt,forecourt ? .64 : undefined)
}

function adjustHeading(m:RoadMotion,rotation:number,dt:number,limit=2.1){
  if(Math.abs(rotation)<.00001)return m
  const rate=limit*dt
  const a=clamp(rotation,-rate,rate)
  const c=Math.cos(a),s=Math.sin(a)
  return {...m,heading:m.heading+a,vx:m.vx*c-m.vz*s,vz:m.vx*s+m.vz*c}
}


/** Subtract all adjacent asphalt from a directed kerb segment. Shared
 * by the collision solver and the B overlay. A 0.25 mm outward probe
 * disambiguates coincident edges on a tile cut. */
export function exposed(owner:RoadHit,roads:readonly RoadHit[],ax:number,az:number,
  tx:number,tz:number,nx:number,nz:number,start:number,end:number,consider:(lo:number,hi:number)=>void){
  const skin=.00025
  const covered:number[][]=[]
  for(const q of roads){
    if(q===owner)continue
    const dx=ax-q.ax+nx*skin,dz=az-q.az+nz*skin
    const a=dx*q.tx+dz*q.tz,b=dz*q.tx-dx*q.tz
    const f=tx*q.tx+tz*q.tz,g=tz*q.tx-tx*q.tz
    let lo=start,hi=end
    const w=q.width*.5
    if(Math.abs(f)<1e-8){if(a<0||a>q.length)continue}
    else{
      const u=-a/f,v=(q.length-a)/f
      lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v))
      if(lo>=hi)continue
    }
    if(Math.abs(g)<1e-8){if(Math.abs(b)>w)continue}
    else{
      const u=(-w-b)/g,v=(w-b)/g
      lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v))
      if(lo>=hi)continue
    }
    if(lo<=start&&hi>=end)return
    covered.push([lo,hi])
  }
  let at=start
  for(const [a,b] of covered.sort((a,b)=>a[0]-b[0])){
    consider(at,a);at=Math.max(at,b)
  }
  consider(at,end)
}

interface Boundary {
  x:number;z:number;nx:number;nz:number;distance:number
}

/** The centre of a car can be in neither *inset* strip while its entire
 * footprint still fits in the junction. Intersecting the inset strips first
 * creates an invisible square corner. Subtract other strips from the actual
 * kerb segments, then inset only the surviving outside boundary. This runs
 * exclusively at a possible multi-road contact; the straight-line path is
 * constant work per candidate. */
export function junctionContact(roads:RoadHit[],x:number,z:number,half:number){
  roads=pavedStrips(roads)
  const fits=(q:RoadHit)=>{
    const dx=x-q.ax,dz=z-q.az,s=dx*q.tx+dz*q.tz
    return s>=-1e-5&&s<=q.length+1e-5&&Math.abs(dx*q.tz-dz*q.tx)<=q.width*.5+1e-5
  }
  if(!roads.some(fits))return
  let result:Boundary={x,z,nx:0,nz:0,distance:half}
  // Trace an oriented edge inside a small interval around the vehicle.
  // The 0.25 mm outward test disambiguates flush tile and lane seams.
  function edge(owner:RoadHit,ax:number,az:number,tx:number,tz:number,length:number,nx:number,nz:number){
    const along=(x-ax)*tx+(z-az)*tz,across=(x-ax)*nx+(z-az)*nz
    if(across>1e-5||across< -half||along< -half||along>length+half)return
    const start=Math.max(0,along-half),end=Math.min(length,along+half)
    if(start>=end)return
    const consider=(lo:number,hi:number)=>{
      if(hi-lo<1e-5)return
      const s=clamp(along,lo,hi)
      const dx=ax+s*tx-x,dz=az+s*tz-z
      const distance=Math.hypot(dx,dz)
      if(distance>=result.distance)return
      const ux=distance>.00001?dx/distance:nx,uz=distance>.00001?dz/distance:nz
      result={x:x-ux*(half-distance),z:z-uz*(half-distance),nx:ux,nz:uz,distance}
    }
    exposed(owner,roads,ax,az,tx,tz,nx,nz,start,end,consider)
  }
  for(const r of roads){
    const {ax,az,bx,bz,tx,tz,length}=r,nx=-tz,nz=tx,w=r.width*.5
    edge(r,ax+nx*w,az+nz*w,tx,tz,length,nx,nz)
    edge(r,ax-nx*w,az-nz*w,tx,tz,length,-nx,-nz)
    edge(r,ax-nx*w,az-nz*w,nx,nz,2*w,-tx,-tz)
    edge(r,bx-nx*w,bz-nz*w,nx,nz,2*w,tx,tz)
  }
  return result
}

/** A closed approach has no continuation ahead. A cross street may
 * still provide left and right turns. Never infer a stop at a tile cut,
 * from a mere width change, or from an overpass on another level. */
export function closedApproach(r:RoadHit,end:boolean,near:RoadHit[]){
  if(!(end?r.endNode:r.startNode))return false
  const x=end?r.bx:r.ax,z=end?r.bz:r.az
  const sign=end?1:-1,tx=sign*r.tx,tz=sign*r.tz
  for(const h of near){
    if(h.key===r.key||!linkedNetwork(r,h)||separated(r.crossing,h.crossing,x,z))continue
    const c=tx*h.tx+tz*h.tz
    if(Math.abs(c)<.54)continue
    const a=(x-h.ax)*h.tx+(z-h.az)*h.tz
    const t=clamp(a,0,h.length)
    if(c>0?h.length-t<.025:t<.025)continue
    const close=(h.ax+t*h.tx-x)**2+(h.az+t*h.tz-z)**2<=.6**2
    if(close&&h.line.layer===r.line.layer||mouth(r,h,end)>=0)return false
    if(close&&((h.startVertex&&t<.6)||(h.endVertex&&h.length-t<.6)))return false
  }
  return true
}

/** Spread a head-on impact at a closed T or a real cul-de-sac over
 * the approach. Only the closing component loses energy. Steering
 * immediately returns control and never has to fight this damping. */
export function cushion(m:RoadMotion,hit:RoadHit,roads:RoadHit[],dt:number,active:boolean){
  if(Math.abs(m.steerTarget??0)>.1||Math.abs(m.steering??0)>.1||!dt)return m
  const along=m.vx*hit.tx+m.vz*hit.tz
  const speed=Math.abs(along)
  if(speed<(active?7.5:21)||Math.abs(m.vx*hit.tz-m.vz*hit.tx)>speed*.49)return m
  const end=along>0,sign=end?1:-1
  const distance=(end?1-hit.t:hit.t)*hit.length
  const range=Math.min(30, speed*.58)
  if(distance>range&&!active||!closedApproach(hit,end,roads))return m
  const weight=active?1:clamp((range-distance)/4,0,1)
  if(!weight)return m
  const loss=Math.min(speed-7.3,(speed*speed-49)*dt*.61*weight/Math.max(.28,distance))
  return {...m,vx:m.vx-sign*loss*hit.tx,vz:m.vz-sign*loss*hit.tz}
}
