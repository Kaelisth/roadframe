import points from '../data/atlas/habitat/parking.json'
import { nearPier, underLift } from './tenjo'
import { atMile, landUse, type Habitat } from './habitat'
import type { Grade } from './grade'
import { foothold } from './foothold'

export interface Bay {
  x:number;z:number;y:number;nx:number;nz:number;grade:number;cross:number
  paint:number;kind:number;end:boolean;start:boolean
}

export function plotAt(g:Grade,x:number,z:number){
  const i=(x+2048)>>2,j=(z+2048)>>2
  if(!g.relief?.lakeshore||i<0||j<0||i>1023||j>1023)return 0
  return g.relief.lakeshore[(j*1024+i)*4+2]/255
}

/** A POI is only a seed. Reconstruct *plausible* stalls within the actual
 * hardscape. Reject structures, shoulders, harbour, water and slopes that
 * would put a tyre off the ground. Coordinates stay in survey metres. */
export class Forecourts {
  readonly spaces:Bay[]=[]
  private bins=new Map<number,Bay[]>()
  readonly measured:number
  readonly row=2.58
  constructor(private chart:Habitat,private g:Grade,layout?:import('../workers/sections').Sections) {
    if(layout){
      this.measured=layout.read()
      while(!layout.done){
        const x=layout.read()/16,z=layout.read()/16,y=layout.read()/128,a=layout.read()/10000
        const grade=layout.read()/32767,cross=layout.read()/32767,code=layout.read()
        this.append({x,y,z,nx:Math.sin(a),nz:Math.cos(a),grade,cross,kind:code&3,paint:(code>>2)&15,
          start:!!(code&64),end:!!(code&128)})
      }
      return
    }
    for(const [east,south] of points)this.parking(east*.1,south*.1)
    this.measured=this.spaces.length
    // One or two compact vehicles outside a lodging or shop. A private
    // forecourt is scenery, never a road or a waypoint in the route graph.
    for(const line of chart.roads) {
      if(line.tunnel||line.bridge||line.half<3||line.length<26)continue
      for(let m=8.7;m<line.length;m+=18.53){
        for(const side of [-1,1]){
          const v=atMile(line,m,(line.half+7.5)*side)
          if(Math.abs(v.x)>1870||Math.abs(v.z)>1870)continue
          if(plotAt(g,v.x,v.z)<.545||Math.sin(m*37+v.x+v.z)>.44)continue
          this.group(v.x,v.z,-v.dz*side,v.dx*side,1,false)
        }
      }
    }
  }
  private parking(x:number,z:number){
    let best=112**2,nx=0,nz=1
    for(const road of this.chart.roads) {
      if(road.tunnel||road.bridge)continue
      for(const s of road.spans){
        const dx=x-s.x,dz=z-s.z
        const along=Math.max(0,Math.min(s.length,s.dx*dx+s.dz*dz))
        const d=(dx-s.dx*along)**2+(dz-s.dz*along)**2
        if(d<best){
          best=d
          const sign=dz*s.dx-dx*s.dz<0?-1:1
          nx=-s.dz*sign;nz=s.dx*sign
        }
      }
    }
    for(const offset of [0,6.88,-6.88])this.group(x+nx*offset,z+nz*offset,nx,nz,4,true)
  }

  private key(x:number,z:number){return Math.floor(x/8)+Math.floor(z/8)*1024}
  occupied(x:number,z:number,pad=0) {
    const key=this.key(x,z)
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const cells=this.bins.get(key+i+j*1024)
      if(!cells)continue
      for(const b of cells){
        if(Math.abs((x-b.x)*b.nz-(z-b.z)*b.nx)<1.31+pad &&
           Math.abs((x-b.x)*b.nx+(z-b.z)*b.nz)<2.381+pad)return true
      }
    }
    return false
  }

  private overlaps(x:number,z:number,nx:number,nz:number){
    const key=this.key(x,z)
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const cells=this.bins.get(key+i+j*1024)
      if(!cells)continue
      for(const b of cells){
        const u=x-b.x,v=z-b.z
        const a=Math.abs(b.nx*nx+b.nz*nz),d=Math.abs(b.nx*nz-b.nz*nx)
        // Four separating axes. Adjacent stalls can be on different streets.
        const along=2.386*(1+a)+1.266*d,across=1.266*(1+a)+2.386*d
        if(Math.abs(u*nx+v*nz)<along&&Math.abs(u*b.nx+v*b.nz)<along&&
          Math.abs(u*nz-v*nx)<across&&Math.abs(u*b.nz-v*b.nx)<across)return true
      }
    }
    return false
  }

  private group(x:number,z:number,nx:number,nz:number,count:number,publicLot:boolean){
    const run:Bay[]=[]
    for(let i=-count;i<=count;i++){
      const a=x+nz*this.row*i,b=z-nx*this.row*i
      if(this.overlaps(a,b,nx,nz))continue
      const valid=this.bay(a,b,nx,nz,publicLot)
      if(!valid)continue
      if(run.length&&Math.hypot(a-run.at(-1)!.x,b-run.at(-1)!.z)<this.row+.05){
        run.at(-1)!.end=false
        valid.start=false
      }
      run.push(valid)
    }
    for(const bay of run)this.append(bay)
  }

  private append(bay:Bay) {
    const key=this.key(bay.x,bay.z)
    let cell=this.bins.get(key)
    if(!cell)this.bins.set(key,cell=[])
    cell.push(bay)
    this.spaces.push(bay)
  }

  private bay(x:number,z:number,nx:number,nz:number,publicLot:boolean):Bay|undefined{
    if(nearPier(x,z)||underLift(x,z,2)||this.chart.margin(x,z)<5.51)return
    const y=foothold(this.g,x,z,true)
    if(y<-6.75||y>129||plotAt(this.g,x,z)<(publicLot?.072:.349))return
    let cross=0,grade=0
    for(const i of [-1,0,1])for(const j of [-1,0,1]){
      const a=x+nz*i*1.236+nx*j*2.432,b=z-nx*i*1.236+nz*j*2.432
      if(this.chart.cover(a,b)!==landUse.open || this.chart.margin(a,b)<2.567)return
      const h=foothold(this.g,a,b,true)-y
      grade+=j*h/(6*2.432)
      cross+=i*h/(6*1.236)
    }
    if(Math.hypot(cross,grade)>.116)return
    for(const a of [-1.21,0,1.21])for(const b of [-2.272,0,2.272]){
      const actual=foothold(this.g,x+nz*a+nx*b,z-nx*a+nz*b,true)
      if(Math.abs(actual-(y+a*cross+b*grade))>.048)return
    }
    const seed=Math.abs(Math.sin(x*44.579+z*13.511)*321412.561)
    return {x,y:y+.059,z,nx,nz,grade,cross,kind:seed%1<.282?0:seed%1<.746?1:2,
      paint:Math.floor(seed)%10,start:true,end:true}
  }
}
