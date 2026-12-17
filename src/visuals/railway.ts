import {
  Box3, type Camera, Frustum, Group, Matrix4, Object3D, type Scene, Sphere, Vector3,
} from 'three'
import alignment from '../data/atlas/rail.json'
import type { Square } from '../map/square'
import { Structure, type Point3 } from './structure'
import { hachiko } from './hachiko'
import { railcar } from './railcar'

const gauge=1.067,railY=7.54
const steel=0x526767,edge=0x82968e,chrome=0xbdc0bc,sill=0x484a4f
const concrete=0x9da4a1,web=0x305c5c
const heads=[0,1,2,3] as const
const paths=alignment.tracks.map(points=>points.map(([x,z])=>({x:x/10,z:z/10})))

/** Cubic Hermite interpolation through the OSM way vertices. Tangents match
 * across source feature boundaries, including both sides of the road bridge. */
export function railX(track:number,z:number) {
  const nodes=paths[track],last=nodes.length-1
  let i=0
  while(i<last-1 && nodes[i+1].z<z) i++
  const a=nodes[i],b=nodes[i+1],l=nodes[Math.max(0,i-1)],r=nodes[Math.min(last,i+2)]
  const w=b.z-a.z,t=Math.max(0,Math.min(1,(z-a.z)/w))
  const da=(b.x-l.x)/(b.z-l.z),db=(r.x-a.x)/(r.z-a.z)
  return a.x+(b.x-a.x)*t*t*(3-2*t)+w*t*(t-1)*(da*(t-1)+db*t)
}

function bridge(m:Structure) {
  const rail=(track:number,z:number,d:number,h:number):Point3=>[railX(track,z)+d,h,z]
  const a=(z:number)=>railX(0,z)-2.75,b=(z:number)=>railX(3,z)+2.73
  const left=-424,right=64
  for(let z=left;z<right;z+=8) {
    const end=z+8
    const mid=(a(z)+b(z))*.5,other=(a(end)+b(end))*.5
    const width=Math.max(b(z)-a(z),b(end)-a(end))
    m.beam([mid,6.8,z],[other,6.8,end],width,1.06,0x6c716e)
    m.beam([mid,7.284,z],[other,7.284,end],width-.5,.171,sill)
    for(const i of [0,3]) {
      const sign=i===0?-1:1
      const band=(x:number,y:number,w:number,h:number,color:number)=>
        m.beam(rail(i,z,x*sign,y),rail(i,end,x*sign,y),w,h,color)
      band(2.5,6.94,.38,1.56,web)
      band(2.532,6.134,.536,.137,steel)
      band(2.532,7.732,.545,.126,edge)
      band(2.44,8.73,.106,.078,steel)
      band(2.44,8.175,.078,.053,steel)
      for(let j=0;j<4;j++) {
        const x=railX(i,z+2*j)
        m.box(x+sign*2.439,8.19,z+2*j,.083,1.142,.085,steel)
        if(z>-115) m.box(x+sign*2.714,6.945,z+2*j,.139,1.54,.106,edge)
      }
    }
    for(const track of heads) for(const s of [-1,1]) {
      const u=s*gauge*.5
      m.beam(rail(track,z,u,railY-.09),rail(track,end,u,railY-.09),.102,.18,chrome)
    }
    if(z>=-116) for(const track of heads) for(let j=0;j<8;j++)
      m.box(railX(track,z+j),7.37,z+j,2.35,.09,.18,0x565145)
    if(z<-25 || z>=20) {
      if(z%16===0){
        m.box(mid,5.84,z,width-.06,.919,1.6,concrete)
        for(const x of [a(z)+2.515,b(z)-2.514])
          m.box(x,2.665,z,1.85,5.47,1.95,concrete)
      }
    }
  }
  for(const z of [-15,20]) {
    m.box((a(z)+b(z))*.5,5.806,z,b(z)-a(z),1.042,1.947,concrete)
    for(const x of [a(z)+1.612,b(z)-1.611]) {
      m.box(x,2.82,z,2.48,5.69,2.142,concrete)
      m.box(x,.68,z,2.71,1.16,2.4,0x717b7d)
      for(const level of [1.125,1.42,1.716]) m.box(x,level,z,2.507,.127,2.169,0xe4ad3a)
    }
  }
  // Transverse riveted girders, drip edges, conduit and underdeck luminaires.
  for(let j=0;j<12;j++) {
    const z=-13+j*2.8, w=b(z)-a(z)-.57
    const x=(a(z)+b(z))*.5
    m.box(x,6.059,z,w,.464,.277,web)
    m.box(x,5.826,z,w,.081,.423,steel)
    m.box(x,6.182,z-.75,w,.155,.192,sill)
    if(j%2===0) for(const s of [-1,0,1]) {
      m.box(x+s*7,5.736,z,3.16,.134,.42,0x303e46)
      m.box(x+s*7,5.661,z,2.91,.058,.36,0xffefc7,3.55)
    }
  }
  // Gussets, edge rivet plates and the fascia of the two plate girders.
  for(const [track,side] of [[0,-1],[3,1]]) {
    for(let z=-12;z<20;z+=1.33) {
      const x=railX(track,z)+side*2.816
      m.box(x,6.96,z,.069,1.42,.084,0x294342)
      for(const h of [6.42,7.39]) m.box(x+side*.053,h,z,.069,.126,.142,0x879592)
    }
  }
  // Station throat. The two moving sets slide into the shadow of the
  // platforms before the end of the simulated section.
  for(let i=0;i<7;i++) {
    const z=20+i*8
    const start=a(z)-.45,end=b(z)+.61
    m.box((start+end)*.5,13.416,z+4,end-start+2.3,.37,8.13,0x586871)
    m.box((start+end)*.5,13.62,z+.1,end-start+2.71,.103,.32,chrome)
    for(const x of [start,end]) {
      m.box(x,8.63,z+4,.412,9.86,8.21,0x8d9395)
      m.box(x,11.28,z,.49,4.47,.62,edge)
    }
    if(i===0) {
      const center=(start+end)*.5
      m.box(center,13.07,z,end-start+.41,.77,.38,0x9badb2)
      m.box(center,12.783,z-.21,end-start,.09,.124,0x50b451,.69)
      for(let k=0;k<4;k++) m.box(start+4.42+k*6,12.621,z,5.347,.078,.427,0xffebc4,2.45)
    }
  }
  m.box(88.6,9.38,71,37,8.3,2.64,0x202632)
  // Steel portals have a visible clearance above the carriage roof.
  for(let z=-413;z<=19;z+=27) {
    const x0=a(z)+.45,x1=b(z)-.45
    for(const x of [x0,x1]) {
      m.box(x,11.38,z,.195,7.49,.208,steel)
      m.box(x,8.062,z,.416,.732,.412,edge)
      m.beam([x,12.407,z],[x+(x===x0?2.4:-2.4),14.66,z],.14,.14,steel)
    }
    for(const h of [14.68,15.188]) m.box((x0+x1)*.5,h,z,x1-x0+.28,.107,.18,steel)
    const step=(x1-x0)/17
    for(let j=0;j<17;j++) m.beam([x0+j*step,j%2===0?14.68:15.188,z],
      [x0+(j+1)*step,j%2===0?15.188:14.68,z],.077,.081,edge)
    for(const i of heads) {
      const x=railX(i,z)
      m.box(x,13.728,z,.058,1.9,.057,steel)
      for(let j=0;j<4;j++) m.box(x,14.154-j*.12,z,.192,.059,.184,0xc2d1cc)
      if(z>=19) continue
      m.beam([x,12.81,z],rail(i,z+27,0,12.81),.076,.078,sill)
      for(let j=0;j<3;j++){
        const q=z+j*9,u=q+9
        const h=(t:number)=>13.17+.62*((t-z)/13.5-1)**2
        m.beam(rail(i,q,0,h(q)),rail(i,u,0,h(u)),.062,.062,sill)
      }
    }
  }
}

export const carsPerSet=6
const stations=[{track:0,sign:-1,delay:34},{track:1,sign:1,delay:14}]
type Coach={x:number;z:number;yaw:number;end:number;track:number}

/** A short working section north of the station. Southern ends disappear
 * behind the platform canopy. No real passenger timetable is represented. */
export function coachAt(track:number,car:number,time:number,out:Coach) {
  const {sign,delay}=stations[track]
  const t=(time+delay)%36
  const d=sign>0?-458+t*19.1:58-t*19.1
  const centre=d-sign*car*20.2
  if(centre< -417 || centre>54) return false
  const a=railX(track,centre-6.89),b=railX(track,centre+6.89)
  out.x=(a+b)*.5
  out.z=centre
  out.yaw=Math.atan2(b-a,13.78)+(sign<0?Math.PI:0)
  out.end=car===0?1:car===carsPerSet-1?-1:0
  out.track=track
  return true
}

export class StationLine {
  private readonly dog=hachiko()
  private readonly kit
  private readonly stock=railcar(carsPerSet*stations.length)
  private readonly rows:Coach[]=[]
  private readonly pose=new Object3D()
  private readonly bounds=new Box3()
  private readonly frustum=new Frustum()
  private readonly vp=new Matrix4()
  private readonly coach=new Sphere(new Vector3(),10.7)
  private active=0
  readonly root=new Group()
  constructor(scene:Scene) {
    this.root.name='Shibuya · elevated station approaches'
    const beams=new Structure()
    bridge(beams)
    this.kit=beams.join(this.root)
    this.root.add(this.stock.mesh)
    for(let i=0;i<stations.length*carsPerSet;i++) this.rows.push({x:0,z:0,yaw:0,end:0,track:0})
    scene.add(this.root,this.dog)
  }
  update(p:Square,night:number) {
    this.dog.position.set(p.x+alignment.hachiko[0]*.1*p.scale,0,p.z+alignment.hachiko[1]*.1*p.scale)
    this.dog.scale.set(p.scale,1,p.scale)
    this.root.position.set(p.x,0,p.z)
    this.root.scale.set(p.scale,1,p.scale)
    this.bounds.min.set(p.x+61*p.scale,0,p.z-430*p.scale)
    this.bounds.max.set(p.x+116*p.scale,16,p.z+65*p.scale)
    this.kit.light(.32+night*.68)
    this.stock.night.value=night
    this.active=0
    for(const {track} of stations) for(let i=0;i<carsPerSet;i++) {
      if(coachAt(track,i,p.time,this.rows[this.active])) this.active++
    }
  }
  prepareView(camera:Camera) {
    this.frustum.setFromProjectionMatrix(this.vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    this.root.visible=this.frustum.intersectsBox(this.bounds)
    if(!this.root.visible) return
    const {mesh,state}=this.stock, o=this.pose
    let n=0
    for(let j=0;j<this.active;j++) {
      const c=this.rows[j]
      this.coach.center.set(this.root.position.x+c.x*this.root.scale.x,railY+2,this.root.position.z+c.z*this.root.scale.z)
      if(!this.frustum.intersectsSphere(this.coach)) continue
      o.position.set(c.x,railY,c.z)
      o.rotation.y=c.yaw
      o.updateMatrix()
      mesh.setMatrixAt(n,o.matrix)
      state.setXYZ(n,c.track,c.end,j)
      n++
    }
    mesh.count=n
    state.needsUpdate=mesh.instanceMatrix.needsUpdate=true
  }
  dispose() {
    this.dog.removeFromParent()
    this.dog.geometry.dispose()
    this.dog.material.dispose()
    this.stock.dispose()
    this.kit.dispose()
    this.root.removeFromParent()
  }
}
