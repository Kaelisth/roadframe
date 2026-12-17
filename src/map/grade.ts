import hills from '../data/nob-hill.bin?url&inline'
import { mercatorOf, tileCorner, WORLD_SIZE, type LocalFrame } from '../core/geo'
import type { TileId } from './types'

export const GRADE_N=128
const SIDE=GRADE_N+1
const districts=[
  {lat:37.7913,lon:-122.4014,url:hills,spacing:32},
].map(site=>({...site,...mercatorOf(site.lon,site.lat),unit:Math.cos(site.lat*Math.PI/180),heights:null as null|Float32Array}))

function grid(region:typeof districts[number]) {
  if(!region.heights){
    const row=atob(region.url.slice(region.url.indexOf(',')+1))
    const h=new Float32Array(SIDE**2)
    for(let i=0;i<h.length;i++)h[i]=(row.charCodeAt(i*2)+256*row.charCodeAt(i*2+1))/32
    region.heights=h
  }
  return region.heights
}

/** A fixed triangulation is shared by contact points and the city. Cell
 * boundaries are geographic and independent of z15 tile boundaries. */
export class Grade {
  readonly step:number
  readonly lowX:number
  readonly lowZ:number
  readonly highX:number
  readonly highZ:number
  readonly heights:Float32Array
  private constructor(region:typeof districts[number],x:number,z:number,unit:number) {
    this.heights=grid(region)
    this.step=region.spacing*unit
    this.lowX=x-this.step*GRADE_N*.5
    this.lowZ=z-this.step*GRADE_N*.5
    this.highX=x+this.step*GRADE_N*.5
    this.highZ=z+this.step*GRADE_N*.5
  }
  static at(frame:LocalFrame) {
    for(const site of districts) {
      const {x,z}=frame.toLocal(site.lon,site.lat)
      const scale=frame.tileSize(0)/(WORLD_SIZE*site.unit)
      if(Math.max(Math.abs(x),Math.abs(z))<GRADE_N*.5*site.spacing*scale+3600)
        return new Grade(site,x,z,scale)
    }
  }
  static tile(id:TileId,span:number) {
    const corner=tileCorner(id)
    const conversion=span*2**id.z/WORLD_SIZE
    for(const site of districts){
      const x=(site.x-corner.x)*conversion,z=(site.z-corner.z)*conversion
      const unit=conversion/site.unit,r=site.spacing*unit*GRADE_N*.5
      if(x< -r||x>span+r||z< -r||z>span+r)continue
      return new Grade(site,x,z,unit)
    }
  }
  elevation(x:number,z:number) {
    const u=(x-this.lowX)/this.step,v=(z-this.lowZ)/this.step
    if(u<=0 || v<=0 || u>=GRADE_N || v>=GRADE_N)return 0
    const i=u|0,j=v|0,k=j*SIDE+i,a=u-i,b=v-j,h=this.heights
    return a+b<=1 ? h[k]*(1-a-b)+h[k+1]*a+h[k+SIDE]*b
      : h[k+SIDE+1]*(a+b-1)+h[k+1]*(1-b)+h[k+SIDE]*(1-a)
  }
  /** Fractions at crossings of the three families of cell boundaries. */
  breaks(x:number,z:number,dx:number,dz:number,into:Set<number>) {
    const u=(x-this.lowX)/this.step,v=(z-this.lowZ)/this.step
    const cut=(a:number,d:number)=>{
      if(Math.abs(d)<1e-7)return
      const last=Math.max(a,a+d)
      for(let i=Math.floor(Math.min(a,a+d))+1;i<last;i++) {
        const t=(i-a)/d
        if(t>1e-6&&t<.999999)into.add(t)
      }
    }
    cut(u,dx/this.step)
    cut(v,dz/this.step)
    cut(u+v,(dx+dz)/this.step)
  }
  /** A shader-driven pedestrian walks along one straight line. Choose the
   * longest unbroken part of the pavement, so the shoe height is an exact
   * affine function of travelled distance without per-frame CPU updates. */
  sidewalk(x:number,z:number,bearing:number,span:number) {
    const dx=Math.sin(bearing)*span,dz=Math.cos(bearing)*span
    const ox=x-dx*.5,oz=z-dz*.5
    const splits=new Set([0,1])
    this.breaks(ox,oz,dx,dz,splits)
    const cuts=[...splits].sort((a,b)=>a-b)
    let a=0,b=0
    for(let i=1;i<cuts.length;i++){
      if(cuts[i]-cuts[i-1]>b-a){a=cuts[i-1];b=cuts[i]}
    }
    const low=this.elevation(ox+dx*a,oz+dz*a),high=this.elevation(ox+dx*b,oz+dz*b)
    return {x:ox+dx*(a+b)*.5,z:oz+dz*(a+b)*.5,y:(low+high)*.5,span:span*(b-a),slope:high-low}
  }
  /** Rise per horizontal metre along a unit vector. A wheelbase filter
   * keeps a rigid vehicle stable as the two axles straddle a cell edge. */
  rise(x:number,z:number,dx:number,dz:number,half=1.44) {
    const a=dx*half,b=dz*half
    return (this.elevation(x+a,z+b)-this.elevation(x-a,z-b))/(2*half)
  }
}
