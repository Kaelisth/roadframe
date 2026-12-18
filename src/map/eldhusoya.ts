import walks from '../data/norway/walks.bin?url&inline'
import { bays,boards } from '../data/norway/lookout.json'

export { bays,boards }
// Clear sightline from the eastern span of the promenade.
export const parking=bays[8]

interface Node {
  x:number;z:number;y:number;low:number;s:number;tx:number;tz:number
}

export class Promenade {
  readonly length:number
  readonly nodes:Node[]=[]
  constructor(records:Int32Array,readonly loop:boolean){
    if(records.length%4!==0||records.length<12||records.length>4096)throw Error('Invalid trail profile')
    let s=0
    for(let i=0;i<records.length;i+=4){
      const x=records[i]/500,z=records[i+1]/500,y=records[i+2]*.001
      const last=this.nodes[this.nodes.length-1]
      if(last)s+=Math.hypot(x-last.x,z-last.z,y-last.y)
      this.nodes.push({x,y,z,s,low:records[i+3]*.001,tx:0,tz:0})
    }
    const a=this.nodes,n=a.length
    this.length=s+(loop?Math.hypot(a[0].x-a[n-1].x,a[0].z-a[n-1].z,a[0].y-a[n-1].y):0)
    for(let i=0;i<n;i++){
      const p=a[i-1]??a[loop?n-1:0]
      const q=a[i+1]??a[loop?0:n-1]
      const norm=Math.hypot(q.x-p.x,q.z-p.z)
      if(norm<.01)throw Error('Invalid trail tangent')
      a[i].tx=(q.x-p.x)/norm
      a[i].tz=(q.z-p.z)/norm
    }
  }
  wrap(s:number){
    return this.loop?(s%this.length+this.length)%this.length:Math.min(this.length,Math.max(0,s))
  }
  at(distance:number,side=0,up=0):Node{
    const s=this.wrap(distance),rows=this.nodes
    let a=0,b=rows.length
    while(a+1<b){
      const i=(a+b)>>1
      if(rows[i].s<=s)a=i
      else b=i
    }
    const p=rows[a],q=rows[b]??(this.loop?rows[0]:p)
    const t=(s-p.s)/Math.max(.001,(rows[b]?.s??this.length)-p.s),u=1-t
    const tx=p.tx*u+q.tx*t,tz=p.tz*u+q.tz*t
    return {s,tx,tz,x:p.x*u+q.x*t-side*tz,z:p.z*u+q.z*t+side*tx,
      y:p.y*u+q.y*t+up,low:p.low*u+q.low*t}
  }
}

let charts:Promenade[]|undefined
export function trails(){
  if(charts)return charts
  const bytes=Uint8Array.from(atob(walks.slice(walks.indexOf(',')+1)),c=>c.charCodeAt(0))
  const rows=new Int32Array(bytes.buffer)
  let offset=0
  const charts0=[true,false].map(loop=>{
    const end=offset+1+4*rows[offset]
    const trail=new Promenade(rows.subarray(offset+1,end),loop)
    offset=end
    return trail
  })
  if(offset!==rows.length)throw Error('Invalid trail table')
  return charts=charts0
}
