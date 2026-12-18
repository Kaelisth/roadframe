import { LocalFrame, WORLD_SIZE } from '../core/geo'
import type { BayCircuit } from '../core/cities'
import file from '../data/atlas/daiba/routes.bin?url&inline'

export const tokyoBay=new LocalFrame(139.763,35.636)
export const tide=-4.37
const unit=WORLD_SIZE*Math.cos(35.636*Math.PI/180)
export const datum=(frame:LocalFrame)=>({...frame.toLocal(139.763,35.636),scale:frame.tileSize(0)/unit})
export const cableAxis={x:14.509,z:-63.527,tx:530.432/Math.hypot(530.432,207.826),tz:207.826/Math.hypot(530.432,207.826)}
export function alignment(distance:number,lateral=0){
  const {x,z,tx,tz}=cableAxis
  return {x:x+distance*tx-lateral*tz,z:z+distance*tz+lateral*tx}
}
export function binary(file:string){
  const body=atob(file.slice(file.indexOf(',')+1))
  return new DataView(Uint8Array.from(body,c=>c.charCodeAt(0)).buffer)
}

export interface RibbonRow {
  x:number;y:number;z:number
  /** s is driven distance. u is station on the OSM polyline before turn fitting. */
  s:number;u:number
  width:number;tx:number;tz:number;slope:number;bend:number
  covered:number;compact:number
}
const clamp=(x:number)=>Math.min(1,Math.max(0,x))
function ease(x:number){const t=clamp(x);return t*t*(3-2*t)}
function mod(x:number,n:number){return x<0?(x%n+n)%n:x>=n?x%n:x}

/** One route in survey space, no accumulated float32 world coordinates.
 * Chords are shorter on sharp bends and close both sides of the seam. */
export class Ribbon {
  readonly rows:RibbonRow[]=[]
  readonly length:number
  readonly start:number
  readonly end:number
  readonly grid:number
  readonly next:number
  constructor(data:DataView,offset=0,readonly closed=true){
    const n=data.getUint16(offset,true)
    this.grid=data.getUint16(offset+2,true)
    let x=data.getInt32(offset+4,true),z=data.getInt32(offset+8,true)
    this.start=data.getInt32(offset+12,true)/3
    this.end=data.getFloat32(offset+16,true)
    if(n<3||n>12000||this.grid>=n)throw Error('Invalid ribbon')
    const a=this.rows
    let s=0
    for(let j=0;j<n;j++){
      const k=offset+20+j*10
      x+=data.getInt16(k,true)
      z+=data.getInt16(k+2,true)
      const y=data.getInt16(k+4,true)/512,u=this.start+data.getUint16(k+6,true)/(closed?3:8)
      const width=data.getUint8(k+8)/20,mask=data.getUint8(k+9)
      if(j)s+=Math.hypot(x/1024-a[j-1].x,z/1024-a[j-1].z)
      a.push({x:x/1024,z:z/1024,y,s,u,width,tx:0,tz:0,slope:0,bend:0,covered:mask&1,compact:mask>>1&1})
    }
    this.next=offset+20+n*10
    this.length=s+(closed?Math.hypot(a[0].x-a[n-1].x,a[0].z-a[n-1].z):0)
    const row=(i:number)=>a[closed?mod(i,n):Math.max(0,Math.min(n-1,i))]
    for(let j=0;j<n;j++){
      const l=row(j-1),r=row(j+1),m=a[j]
      // Bisect unit tangents; on the inside of a hairpin the two
      // adjacent chords may have different lengths.
      const left=Math.hypot(m.x-l.x,m.z-l.z),right=Math.hypot(r.x-m.x,r.z-m.z)
      const ax=(m.x-l.x)/(left||1),az=(m.z-l.z)/(left||1)
      const bx=(r.x-m.x)/(right||1),bz=(r.z-m.z)/(right||1)
      const len=Math.hypot(ax+bx,az+bz)
      m.tx=(ax+bx)/len;m.tz=(az+bz)/len
      m.slope=(r.y-l.y)/(left+right)
      m.bend=2*(ax*bz-az*bx)/(left+right)
    }
    for(const tag of ['compact','covered'] as const){
      const original=a.map(p=>p[tag])
      const reach=tag==='compact'?66:16
      for(let j=0;j<n;j++){
        if(original[j])continue
        for(const d of [1,-1])for(let i=1;i<n;i++){
          const k=mod(j+i*d,n)
          const gap=Math.abs(a[k].s-a[j].s)
          const r=closed?Math.min(gap,this.length-gap):gap
          if(r>reach+32)break
          if(!original[k])continue
          a[j][tag]=Math.max(a[j][tag],ease((reach+(tag==='compact'?28:0)-r)/reach))
          break
        }
      }
    }
  }
  private index(value:number,key:'s'|'u'){
    let a=0,b=this.rows.length
    while(b>a+1){
      const i=(a+b)>>1
      if(this.rows[i][key]<=value)a=i
      else b=i
    }
    return a
  }
  /** Resolve authored landmarks and route notes once in real metres. */
  station(u:number){
    if(this.closed)u=mod(u,this.end)
    const i=this.index(u,'u'),a=this.rows[i],b=this.rows[i+1]
    if(!b&&!this.closed)return this.length
    return a.s+((b?.s??this.length)-a.s)*clamp((u-a.u)/((b?.u??this.end)-a.u))
  }
  at(distance:number,side=0,lift=0):RibbonRow{
    const s=this.closed?mod(distance,this.length):Math.max(0,Math.min(this.length,distance))
    const i=this.index(s,'s'),a=this.rows[i],b=this.rows[(i+1)%this.rows.length]
    const t=i+1<this.rows.length?(s-a.s)/(b.s-a.s):this.closed?(s-a.s)/(this.length-a.s):0
    const v=1-t,tx=a.tx*v+b.tx*t,tz=a.tz*v+b.tz*t
    return {s,u:a.u*v+(b.u>a.u?b.u:this.end)*t,x:a.x*v+b.x*t-tz*side,z:a.z*v+b.z*t+tx*side,
      y:a.y*v+b.y*t+lift,tx,tz,slope:a.slope*v+b.slope*t,bend:a.bend*v+b.bend*t,width:a.width*v+b.width*t,
      compact:a.compact*v+b.compact*t,covered:a.covered*v+b.covered*t}
  }
  fromGrid(s:number){return mod(s-this.rows[this.grid].s,this.length)}
}

let ribbons:Record<BayCircuit,Ribbon>|undefined
export function circuitPair(){
  if(!ribbons){
    const data=binary(file)
    const rainbow=new Ribbon(data),shibaura=new Ribbon(data,rainbow.next)
    if(shibaura.next!==data.byteLength)throw Error('Incomplete route pair')
    ribbons={rainbow,shibaura}
  }
  return ribbons
}
export function routeName(course:BayCircuit,u:number){
  if(course==='rainbow'){
    if(u<1360||u>12110&&u<13300)return 'Daiba Route'
    if(u<2240||u>11110&&u<12110)return 'Rainbow Bridge'
    if(u>6490&&u<6750)return 'Toyosu'
    if(u>4760&&u<8440)return 'Harumi Route'
    if(u>=14580&&u<15866)return 'Shiodome'
    if(u>=15866&&u<17400)return 'Shiba Park'
    if(u>=13300)return 'C1'
    return u<4400||u>8860?'Daiba Route':'Bayshore Route'
  }
  return u<1510||u>6320?'Shibaura':u>2450&&u<5400?'Odaiba':'Rainbow Bridge'
}
