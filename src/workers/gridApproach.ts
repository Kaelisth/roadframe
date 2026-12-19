import type { Front,Outlet,Edge } from '../map/seams'
import type { Point } from './clipping'
import type { TileBuilder } from './geometry'

/** Pick a junction *inside* the fallback grid, then leave the measured
 * tile at its original position, width and bearing. The next junction
 * is approached parallel to a real grid arm, not on a diagonal kink. */
function approach(side:Edge,port:Outlet,size:number,nodes:Point[]){
  const {dx,dz}=port,along=port.fraction*size
  const a={x:side%2?along:side===0?0:size,z:side%2?side===1?0:size:along}
  let best=Infinity,b:Point|undefined,tx=0,tz=0
  for(const q of nodes){
    const x=q.x-a.x,z=q.z-a.z,dist=Math.hypot(x,z)
    if(dist<.001)continue
    const forward=(x*dx+z*dz)/dist
    // Near a corner the most parallel street may be just outside
    // this tile. Penalise abrupt bends and prefer a further crossroad.
    for(const horizontal of [true,false]){
      const u=horizontal?Math.sign(x):0,v=horizontal?0:Math.sign(z)
      if(!u&&!v)continue
      const aligned=(x*u+z*v)/dist
      const score=1.56*(1-forward)+.77*(1-aligned)+.42*(1-u*dx-v*dz)
        +Math.abs(dist-113)*.0017+Math.max(0,56-dist)*.017
      if(score<best){best=score;b=q;tx=u;tz=v}
    }
  }
  if(!b)return
  const dist=Math.hypot(b.x-a.x,b.z-a.z)
  const room=(p:Point,x:number,z:number)=>Math.min(
    x>0?(size-p.x)/x:x<0?-p.x/x:size,z>0?(size-p.z)/z:z<0?-p.z/z:size)
  // A shallow cut can otherwise run along the boundary for 30+ m,
  // laying half the new road under shops in the surveyed tile. Keep a
  // straight seam, then ease the curve towards the interior.
  const inward=Math.abs(side%2?dz:dx)
  const first=Math.min(10,4+18*inward,.14*dist,.45*room(a,dx,dz))
  const m={x:a.x+dx*first,z:a.z+dz*first}
  const lead=Math.min(.34*dist,room(m,dx,dz)*.87)
  const tail=Math.min(.36*dist,room(b,-tx,-tz)*.87)
  const c={x:m.x+dx*lead,z:m.z+dz*lead}
  const target=Math.min(.28,(port.width*size*.5+.85)/11)
  const turn=Math.max(0,target-inward)*lead*(side<2?1:-1)
  if(side%2)c.z+=turn
  else c.x+=turn
  const d={x:b.x-tx*tail,z:b.z-tz*tail}
  const path=[a,m]
  const n=Math.max(4,Math.ceil(dist/10))
  for(let i=1;i<n;i++){
    const t=i/n,u=1-t
    const value=(key:'x'|'z')=>m[key]*u**3+3*c[key]*u*u*t+3*d[key]*u*t*t+b![key]*t**3
    path.push({x:value('x'),z:value('z')})
  }
  path.push(b)
  return path
}

export function gridApproaches(builder:TileBuilder,fronts:Front[],nodes:Point[],size:number){
  const reserve:{a:Point;b:Point;pad:number}[]=[]
  for(const front of fronts)for(const [ax,az,bx,bz,r] of front.shoulders??[]){
    const a={x:ax*size,z:az*size},b={x:bx*size,z:bz*size},pad=r*size
    reserve.push({a,b,pad})
    builder.reserveRoad(a,b,pad)
  }
  for(const {side,corner,entries} of fronts)for(const [i,port] of entries.entries()){
    const points=approach(side,port,size,nodes)
    if(!points)continue
    const width=port.width*size
    const id=`mock/link/${corner??side}/${i}`
    const road={class:port.roadClass,width,oneWay:port.oneWay,id,gridLink:true}
    // Keep an upper or lower carriageway on its own layer across the
    // boundary. Only a shared, explicit vertex on the approach leads
    // to the grid. Intermediate crossings cannot transfer the driver.
    const split=port.layer||port.brunnel?Math.max(2,Math.floor((points.length-1)*.61)):points.length-1
    builder.road(points.slice(0,split+1),{...road,layer:port.layer,
      bridge:port.brunnel==='bridge',tunnel:port.brunnel==='tunnel',
      outlet:true,startNode:false,endNode:true})
    if(split<points.length-1)
      builder.road(points.slice(split),{...road,id:id+'/exit',startNode:true,endNode:true})
    for(let k=1;k<points.length;k++)reserve.push({a:points[k-1],b:points[k],pad:width/2+.85})
  }

  // Keep artificial towers, upper setbacks and ponds out of the routes.
  // An incidental flyover through a synthetic building has no survey basis.
  return (r:{west:number;east:number;north:number;south:number})=>{
    const x=(r.west+r.east)/2,z=(r.north+r.south)/2
    for(const {a,b,pad} of reserve){
      if(Math.max(a.x,b.x)+pad<r.west||Math.min(a.x,b.x)-pad>r.east||
        Math.max(a.z,b.z)+pad<r.north||Math.min(a.z,b.z)-pad>r.south)continue
      const dx=b.x-a.x,dz=b.z-a.z
      if(Math.abs((x-a.x)*dz-(z-a.z)*dx)<=Math.abs(dx)*((r.south-r.north)/2+pad)+
        Math.abs(dz)*((r.east-r.west)/2+pad))return true
    }
    return false
  }
}
