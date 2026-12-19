import { gate, marinProfile, MARIN_N, MARIN_STEP, type MarinProfile } from './marin'
import { CoastFrame } from './fv64'
import { CircuitFrame } from './harbour'
import station from '../data/city/shibuya-hills.bin?url&inline'
import island from '../data/city/yerba.bin?url&inline'
import hills from '../data/nob-hill.bin?url&inline'
import { mercatorOf, tileCorner, WORLD_SIZE, type LocalFrame } from '../core/geo'
import type { TileId } from './types'
import { vergeIndex,type Relief,type WildId } from './terrainDecode'
import { EXCURSIONS,ROAD_TRIPS } from '../core/cities'

export const GRADE_N=330
type Survey={lat:number;lon:number;spacing:number;n:number;url?:string;id?:WildId;valley?:boolean}
const sites:Survey[]=[
  {lat:35.6595,lon:139.7004,url:station,spacing:20,n:256,valley:true},
  {lat:37.7913,lon:-122.4014,url:hills,spacing:20,n:GRADE_N},
  ...[...ROAD_TRIPS,...EXCURSIONS.filter(city=>city.id==='fuji')].map(city=>({lat:city.lat,lon:city.lon,spacing:city.id==='monument'?16:city.id==='furka'?12:8,n:512,id:city.id as WildId})),
]
const headlands={...gate,...mercatorOf(gate.lon,gate.lat),unit:Math.cos(gate.lat*Math.PI/180),
  n:MARIN_N,spacing:MARIN_STEP,relief:undefined}
const districts=sites.map(site=>({...site,...mercatorOf(site.lon,site.lat),unit:Math.cos(site.lat*Math.PI/180),
  heights:null as null|Float32Array,relief:undefined as Relief|undefined}))

// The regular driving apron extends three kilometres past the finer
// lidar grid. Keep the high resolution grid indices unchanged on rebase.
const radius=(site:Survey)=>site.id==='monument'?7168:site.id==='furka'?6144:site.id==='fuji'?4096:site.n*.5*site.spacing

export function reliefAt(frame:LocalFrame){
  for(const site of districts) {
    if(!site.id)continue
    const {x,z}=frame.toLocal(site.lon,site.lat)
    const r=radius(site)*frame.tileSize(0)/(WORLD_SIZE*site.unit)
    if(Math.max(Math.abs(x),Math.abs(z))<r+3600)return {id:site.id,loaded:site.relief}
  }
}
export function installRelief(data:Relief) {
  const site=districts.find(s=>s.id===data.id)!
  site.heights=data.road
  site.relief=data
}

function chart(url:string,width:number,height:number){
  const row=atob(url.slice(url.indexOf(',')+1))
  const h=new Float32Array(width*height)
  // Delta of deltas, in 1/32 m. Runs below 128 skip flat intervals.
  let p=0
  for(let i=0;i<row.length;) {
    const k=row.charCodeAt(i++)
    if(k<128)p+=k
    else {
      const d=k===128?(row.charCodeAt(i++)|row.charCodeAt(i++)<<8)<<16>>16:k-192
      h[p++]=d/32
    }
  }
  if(p!==h.length)throw Error('Incomplete street grade')
  for(let i=1;i<h.length;i++)if(i%width)h[i]+=h[i-1]
  for(let i=width;i<h.length;i++)h[i]+=h[i-width]
  return h
}

function grid(region:typeof districts[number]) {
  if(region.valley)return region.heights??=chart(region.url!,region.n+1,region.n+1)
  if(!region.heights){
    // Disjoint surveys on the same 20 m grid. Reconstruct only once.
    // Zero is bay level. The western origin remains exactly on a vertex.
    const stride=region.n+1
    const h=new Float32Array(stride*stride)
    const copy=(url:string,x:number,z:number,w:number,n:number)=>{
      const data=chart(url,w,n)
      for(let i=0;i<n;i++)h.set(data.subarray(i*w,(i+1)*w),(z+i)*stride+x)
    }
    copy(region.url!,0,90,241,241)
    copy(island,240,43,81,91)
    // The two ramp landings on the north side of Yerba Buena are
    // 2.5 m apart. The 20 m cells otherwise interpolate the cliff
    // directly through the interchange. Fit a small banked road pad
    // through their measured 52.5–53.7 m levels in the shared chart.
    for(let j=93;j<=97;j++)for(let i=281;i<=285;i++){
      const x=i*20-2400-3251.6,z=j*20-4200+2298
      const w=Math.min(1,Math.max(0,(40-Math.hypot(x,z))/14))
      const k=j*stride+i
      h[k]+=(52.75-.025*x+.041*z-h[k])*w*w*(3-2*w)
    }
    region.heights=h
  }
  return region.heights
}

/** A fixed triangulation is shared by contact points and the city. Cell
 * boundaries are geographic and independent of z15 tile boundaries. */
export class Grade {
  readonly step:number
  readonly n:number
  readonly relief?:Relief
  readonly valley:boolean
  readonly apron:number
  readonly precision:number
  readonly lowX:number
  readonly lowZ:number
  readonly highX:number
  readonly highZ:number
  readonly heights:Float32Array
  static atlantic(frame:LocalFrame) {
    return Grade.strip(undefined,new CoastFrame(frame))
  }
  static circuit(frame:LocalFrame) {
    return Grade.strip(new CircuitFrame(frame))
  }
  private static strip(lap?:CircuitFrame,coast?:CoastFrame) {
    // Keep the fallback plane below sea level. The coastal TIN owns the
    // terrain, while suspension and contact shadows sample the strip.
    const site:typeof districts[number]={
      lat:0,lon:0,n:1,spacing:5000,x:0,z:0,unit:1,relief:undefined,heights:new Float32Array(4).fill(-12),
    }
    return new Grade(site,0,0,1,lap,coast)
  }
  private constructor(region:typeof districts[number],x:number,z:number,unit:number,readonly lap?:CircuitFrame,readonly coast?:CoastFrame,readonly marin?:MarinProfile) {
    this.valley=!!region.valley
    this.heights=grid(region)
    this.n=region.n
    this.step=region.spacing*unit
    this.relief=region.relief
    this.apron=radius(region)/region.spacing-this.n*.5
    this.precision=region.relief?.inset?.pages?4:region.relief?.inset?8:1
    if(region.url&&!region.valley){x+=900*unit;z-=900*unit}
    this.lowX=x-this.step*this.n*.5
    this.lowZ=z-this.step*this.n*.5
    this.highX=x+this.step*this.n*.5
    this.highZ=z+this.step*this.n*.5
  }
  /** Opt into the Tokyo station chart only for a real district drive.
   * Leave the synthetic test grid and distant Tokyo Bay events on their
   * own vertical references, even when frame centres are nearby. */
  static at(frame:LocalFrame,valley=false,marine=false) {
    const data=marine&&marinProfile()
    if(data){
      const {x,z}=frame.toLocal(gate.lon,gate.lat)
      const scale=frame.tileSize(0)/(WORLD_SIZE*headlands.unit)
      if(Math.max(Math.abs(x),Math.abs(z))<radius(headlands)*scale+2300)
        return new Grade({...headlands,heights:data.height},x,z,scale,undefined,undefined,data)
    }
    for(const site of districts) {
      if((site.valley&&!valley)||(!site.url&&!site.relief))continue
      const {x,z}=frame.toLocal(site.lon,site.lat)
      const scale=frame.tileSize(0)/(WORLD_SIZE*site.unit)
      const offset=site.url&&!site.valley?900*scale:0
      if(Math.max(Math.abs(x+offset),Math.abs(z-offset))<radius(site)*scale+3600)
        return new Grade(site,x,z,scale)
    }
  }
  static district(id:TileId,span:number) {
    const corner=tileCorner(id)
    const c=span*2**id.z/WORLD_SIZE
    for(const site of districts) {
      if(!site.id)continue
      const x=(site.x-corner.x)*c,z=(site.z-corner.z)*c
      const r=radius(site)*c/site.unit
      if(x>=-r&&x<=span+r&&z>=-r&&z<=span+r)return site.id
    }
  }
  static tile(id:TileId,span:number,valley=false,marine=false) {
    const corner=tileCorner(id)
    const conversion=span*2**id.z/WORLD_SIZE
    const data=marine&&marinProfile()
    if(data){
      const x=(headlands.x-corner.x)*conversion,z=(headlands.z-corner.z)*conversion
      const scale=conversion/headlands.unit,r=radius(headlands)*scale
      if(x>=-r&&x<=span+r&&z>=-r&&z<=span+r)
        return new Grade({...headlands,heights:data.height},x,z,scale,undefined,undefined,data)
    }
    for(const site of districts){
      if((site.valley&&!valley)||(!site.url&&!site.relief))continue
      const x=(site.x-corner.x)*conversion,z=(site.z-corner.z)*conversion
      const unit=conversion/site.unit,r=radius(site)*unit,d=site.url&&!site.valley?900*unit:0
      if(x+d< -r||x+d>span+r||z-d< -r||z-d>span+r)continue
      return new Grade(site,x,z,unit)
    }
  }
  private sample(h:Float32Array|Uint8Array,u:number,v:number,edge=0,n=this.n) {
    if(u<=0 || v<=0 || u>=n || v>=n)return edge
    const i=u|0,j=v|0,side=n+1,k=j*side+i,a=u-i,b=v-j
    return a+b<=1 ? h[k]*(1-a-b)+h[k+1]*a+h[k+side]*b
      : h[k+side+1]*(a+b-1)+h[k+1]*(1-b)+h[k+side]*(1-a)
  }
  private surface(u:number,v:number,heights:Float32Array) {
    if(this.apron && (u<=0 || v<=0 || u>=this.n || v>=this.n)){
      return this.sample(this.relief!.range,(u-256)/8+88,(v-256)/8+88,0,176)
    }
    const box=this.relief?.inset
    if(!box)return this.sample(heights,u,v)
    const q=this.precision
    const x=(u-this.n*.5)*q-box.x,z=(v-this.n*.5)*q-box.z
    if(x<0||z<0||x>=box.width-1||z>=box.height-1)return this.sample(heights,u,v)
    const i=x|0,j=z|0,d=x-i,e=z-j,k=j*box.width+i
    const read=(du:number,dv:number)=>{
      const h=box.levels[box.pages?vergeIndex(box.pages,i+du,j+dv):k+du+dv*box.width]
      if(h!==-32768)return h/32
      return this.sample(heights,u+(du-d)/q,v+(dv-e)/q)
    }
    return d+e<=1?read(0,0)*(1-d-e)+read(1,0)*d+read(0,1)*e:
      read(1,1)*(d+e-1)+read(1,0)*(1-e)+read(0,1)*(1-d)
  }
  elevation(x:number,z:number) {
    if(this.lap)return this.lap.elevation(x,z)
    if(this.coast)return this.coast.elevation(x,z)
    return this.surface((x-this.lowX)/this.step,(z-this.lowZ)/this.step,this.heights)
  }
  ground(x:number,z:number) {
    if(this.lap)return this.lap.elevation(x,z)
    if(this.coast)return this.coast.elevation(x,z)
    return this.surface((x-this.lowX)/this.step,(z-this.lowZ)/this.step,this.relief?.floor??this.heights)
  }
  clearance(x:number,z:number){
    if(!this.relief)return 255
    return this.sample(this.relief.clearance,(x-this.lowX)/this.step,(z-this.lowZ)/this.step,255)
  }
  /** Test AABB in coarse grid coordinates. */
  inSwitchbacks(u:number,v:number,r:number,b:number) {
    const box=this.relief?.inset
    if(!box)return false
    const q=this.precision,x=box.x/q+this.n*.5,z=box.z/q+this.n*.5
    return u<=x+box.width/q && r>=x && v<=z+box.height/q && b>=z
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
    const r=u+dx/this.step,b=v+dz/this.step
    const scale=this.inSwitchbacks(Math.min(u,r),Math.min(v,b),Math.max(u,r),Math.max(v,b))?this.precision:1
    cut(u*scale,dx*scale/this.step)
    cut(v*scale,dz*scale/this.step)
    cut((u+v)*scale,(dx+dz)*scale/this.step)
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
