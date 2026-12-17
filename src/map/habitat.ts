import { Sections } from '../workers/sections'
import type { WildId } from './terrainDecode'
import lake from '../data/atlas/habitat/fuji.bin?url&inline'
import coast from '../data/atlas/habitat/bixby.bin?url&inline'
import alpine from '../data/atlas/habitat/furka.bin?url&inline'
import desert from '../data/atlas/habitat/monument.bin?url&inline'
import pass from '../data/atlas/habitat/iroha.bin?url&inline'

export const landUse={open:0,wood:1,rock:2,river:3,ocean:4,structure:5} as const
export type VergePoint={x:number;z:number;dx:number;dz:number}
type Section={x:number;z:number;dx:number;dz:number;start:number;length:number;half:number}
export type Route={main:boolean;bridge:boolean;tunnel:boolean;oneWay:number;length:number;half:number;spans:Section[]}

export function atMile(line:Route,m:number,side=0):VergePoint {
  const d=Math.max(0,Math.min(line.length,m))
  let i=0,end=line.spans.length
  while(i+1<end) {
    const k=(i+end)>>1
    if(line.spans[k].start>d)end=k
    else i=k
  }
  const {x,z,dx,dz,start}=line.spans[i]
  return {x:x+(d-start)*dx-side*dz,z:z+(d-start)*dz+side*dx,dx,dz}
}

const n=1024
/** Four metre survey cells guide species and density. Obstacles near the
 * lane itself are checked against the un-rasterised road alignment. */
export class Habitat {
  reserved?:(x:number,z:number,r:number)=>boolean
  readonly cells=new Uint8Array(n*n)
  readonly roads:Route[]=[]
  private readonly gardens=new Uint32Array(n*n/32)
  private readonly grid=new Map<number,Section[]>()
  constructor(readonly id:WildId) {
    const src=new Sections(id==='fuji'?lake:id==='bixby'?coast:id==='monument'?desert:id==='furka'?alpine:pass)
    const unit=id==='monument'||id==='furka'?.2:.1
    for(let k=0;k<this.cells.length;){
      const run=src.read(),size=run>>3
      if(size<=0 || k+size>this.cells.length)throw Error('Invalid land-use class')
      this.cells.fill(run&7,k,k+size)
      // A trunk outside a wall can still move a whole crown through the
      // roof. Keep a sparse eight-metre clearing around surveyed structures.
      if((run&7)===landUse.structure)for(let p=k;p<k+size;p++) {
        for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
          const at=p+n*j+i
          if(at>=0 && at<n*n && (p%n)+i>=0 && (p%n)+i<n)this.gardens[at>>5]|=1<<(at&31)
        }
      }
      k+=size
    }
    while(!src.done) {
      const count=src.read(),flags=src.read(),half=src.read()/200,oneWay=src.read()
      const main=!!(flags&1),bridge=!!(flags&2),tunnel=!!(flags&4)
      const spans:Section[]=[]
      let x=src.read()*unit,z=src.read()*unit,total=0
      for(let i=1;i<count;i++) {
        const u=src.read()*unit,v=src.read()*unit,d=Math.hypot(u-x,v-z)
        if(d>.04) {
          const piece={x,z,dx:(u-x)/d,dz:(v-z)/d,start:total,length:d,half}
          spans.push(piece)
          total+=d
          const pad=half+12
          const a=Math.floor((Math.min(x,u)-pad)/32),b=Math.floor((Math.max(x,u)+pad)/32)
          const c=Math.floor((Math.min(z,v)-pad)/32),e=Math.floor((Math.max(z,v)+pad)/32)
          for(let j=c;j<=e;j++)for(let i=a;i<=b;i++){
            const key=i+512*j
            let bin=this.grid.get(key)
            if(!bin)this.grid.set(key,bin=[])
            bin.push(piece)
          }
        }
        x=u;z=v
      }
      if(spans.length)this.roads.push({main,bridge,tunnel,oneWay,length:total,half,spans})
    }
  }
  garden(x:number,z:number) {
    const u=Math.floor(x*.25+512),v=Math.floor(z*.25+512)
    if(u<0||v<0||u>=n||v>=n)return false
    const k=v*n+u
    return !!(this.gardens[k>>5]&(1<<(k&31)))
  }
  cover(x:number,z:number) {
    const i=Math.floor(x*.25+512),j=Math.floor(z*.25+512)
    if(i<0 || i>=n || j<0 || j>=n)return 0
    return this.cells[j*n+i]
  }
  /** Signed distance from edge, saturated outside the planting margin. */
  margin(x:number,z:number) {
    const nearby=this.grid.get(Math.floor(x/32)+512*Math.floor(z/32))
    let margin=12
    if(nearby)for(const s of nearby) {
      const u=x-s.x,v=z-s.z
      const d=Math.min(s.length,Math.max(0,s.dx*u+s.dz*v))
      const a=u-d*s.dx,b=v-d*s.dz
      margin=Math.min(margin,Math.sqrt(a*a+b*b)-s.half)
    }
    return margin
  }
}
