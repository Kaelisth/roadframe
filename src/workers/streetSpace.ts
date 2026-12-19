import { sectionGap } from '../map/streetJoint'
import clip, { type Pair, type Polygon } from 'polygon-clipping'
import { signedArea, type Point } from './clipping'
import type { Section } from './markings'
import type { Grade } from '../map/grade'
import { elevated } from '../map/eastRiver'
import { reserveFrontage } from './easement'

/** Ground-floor volumes after a street has been cut through a parcel.
 * An absent result means the original footprint is already safe. */
export type StreetSpace = {
  parts:Point[][][]
  through:boolean
  ceiling:number
}

interface Cut {
  road:Section
  radius:number
}

// Include containment: a short segment may lie entirely inside a parcel.
function distance(loop:Point[],s:Section) {
  const a=s.a,b=s.b
  let best=Infinity,inside=false
  for(let i=0,j=loop.length-1;i<loop.length;j=i++){
    const p=loop[j],q=loop[i]
    if((p.z>a.z)!==(q.z>a.z)&&p.x-a.x-(p.z-a.z)*(q.x-p.x)/(q.z-p.z)>0)inside=!inside
    best=Math.min(best,sectionGap(p.x,p.z,q.x,q.z,a.x,a.z,b.x,b.z))
    if(best===0)return 0
  }
  return inside?0:Math.sqrt(best)
}

const mm=(x:number)=>Math.round(x*1000)
const polygon=(rings:Point[][]):Polygon=>rings.map(r=>r.map(p=>[mm(p.x),mm(p.z)]))

/** Circumscribed caps include the round ends used by RoadConstraint.
 * A butt cut would leave a wall exactly across a lane at a T junction. */
function opening({road:s,radius}:Cut,through:boolean):Polygon {
  const tx=(s.b.x-s.a.x)/s.length,tz=(s.b.z-s.a.z)/s.length
  const r=radius+(through?(s.sidewalk?1.73:.62):0)
  const points:Pair[]=[]
  const push=(a:Point,u:number,v:number)=>points.push([
    mm(a.x+r*(tx*u-tz*v)),mm(a.z+r*(tz*u+tx*v))])
  const h=Math.SQRT2-1
  push(s.a,-h,-1);push(s.b,h,-1);push(s.b,1,-h);push(s.b,1,h)
  push(s.b,h,1);push(s.a,-h,1);push(s.a,-1,h);push(s.a,-1,-h)
  return [points]
}

const MARGIN=.59
export function streetSpace(rings:Point[][],roads:Iterable<Section>,grade?:Grade,datum=0,roof=Infinity,margin=MARGIN):StreetSpace|undefined{
  const loop=rings[0]
  let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity
  for(const p of loop){
    x0=Math.min(x0,p.x);x1=Math.max(x1,p.x)
    z0=Math.min(z0,p.z);z1=Math.max(z1,p.z)
  }
  let through=false,ceiling=0
  const cuts:Cut[]=[]
  for(const road of roads){
    const {a,b,length}=road
    const radius=road.width*.5+margin
    if(length<.01||Math.max(a.x,b.x)<x0-radius||Math.min(a.x,b.x)>x1+radius||
        Math.max(a.z,b.z)<z0-radius||Math.min(a.z,b.z)>z1+radius)continue
    const dx=(b.x-a.x)/length,dz=(b.z-a.z)/length
    const u=((x0+x1)*.5-a.x)*dz-((z0+z1)*.5-a.z)*dx
    if(Math.abs(u)>radius+.5*((x1-x0)*Math.abs(dz)+(z1-z0)*Math.abs(dx)))continue
    const d=distance(loop,road)
    if(d>=radius)continue
    // Take physical height, not the source's layer number. A service
    // ramp marked underground can still share the visible street datum.
    const t=Math.max(0,Math.min(length,((x0+x1)*.5-a.x)*dx+((z0+z1)*.5-a.z)*dz))
    const x=a.x+t*dx,z=a.z+t*dz
    const lift=elevated(road.approach,x,z)
    const y=road.deck+lift+(grade?.elevation(x,z)??0)-datum
    // An elevated street can cut through a tall volume too. Leave small
    // buildings below the bridge intact, and never cut for a deep tunnel.
    if(lift< -4.8 || y>roof+1.1)continue
    const depth=road.width*.5-d
    if(depth>Math.min(1.16,.24*road.width)||lift>3.25)through=true
    ceiling=Math.max(ceiling,y+5.75)
    cuts.push({road,radius})
  }
  if(!cuts.length)return
  ceiling=Math.max(5.42,Math.ceil((ceiling+(through?.82:0))*16)/16)
  // Most contacts are a few centimetres along a straight shop front.
  // Keep both the cheap path and the original unsplit corner phase.
  if(!through&&rings.length===1&&loop.length<22){
    const side=reserveFrontage(loop,cuts.map(c=>c.road),margin)
    if(side!==loop&&side.length>2&&Math.abs(signedArea(side))>Math.abs(signedArea(loop))*.77&&
       cuts.every(c=>distance(side,c.road)>=c.radius-.005)){
      return {parts:[[side]],through,ceiling}
    }
  }

  // A road through the interior may leave *two* independent shops. A
  // single half-plane would erase one of them and can close a courtyard.
  // Integer millimetres keep adjacent, buffered tile copies consistent.
  const parts:Point[][][]=[]
  try{
    const result=clip.difference(polygon(rings),...cuts.map(c=>opening(c,through)))
    for(const piece of result){
      const faces=piece.map(r=>r.slice(0,-1).map(([x,z])=>({x:x/1000,z:z/1000})))
      if(faces[0].length>=3&&Math.abs(signedArea(faces[0]))>1.8)parts.push(faces)
    }
  }catch{
    // Malformed outlines must never take a whole worker tile down with
    // them. A clear street takes priority over this one podium.
    return {parts,through:true,ceiling}
  }
  return {parts,through,ceiling}
}
