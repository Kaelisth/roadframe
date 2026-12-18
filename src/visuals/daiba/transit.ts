import { Ribbon,binary } from '../../map/daiba'
import file from '../../data/atlas/daiba/rail.bin?url&inline'
import { signs,type Structure } from '../structure'
import type { Sheets } from '../harbour/fabric'
import { bearing,piers,point,type Clearance } from './piers'

let path:Ribbon|undefined
export const metro=()=>path??=new Ribbon(binary(file),0,false)

/** U03–U08. Keep original surveyed stations, even when interpolation
 * shortens a curve. The station references are not elapsed distances. */
export const platforms=[
  {name:'Takeshiba',u:-3235.5},
  {name:'Hinode',u:-2625.5},
  {name:'Shibaura-futō',u:-1795.5},
  {name:'Odaiba-kaihinkōen',u:2078},
  {name:'Daiba',u:2880.5},
  {name:'Tokyo International Cruise Terminal',u:3511},
]
export function gauge(u:number){
  let d=1.82
  for(const p of platforms){
    const t=Math.max(0,Math.min(1,(98-Math.abs(p.u-u))/58))
    d+=(p.u===-1795.5?.78:1.579)*t*t*(3-2*t)
  }
  return d
}
export function railWidth(u:number){return (gauge(u)+1.987)*2}
const slab=0xb6bcbb,zinc=0x829097,iron=0x384c5a,cream=0xedf0ec,marine=0x328298,foam=0xcbfaff

export function guideway(g:Sheets,d:Sheets,m:Structure,space:Clearance,line:Ribbon){
  const rows=line.rows
  for(let i=1;i<rows.length;i++){
    const a=rows[i-1],b=rows[i]
    const x=gauge(a.u),y=gauge(b.u)
    const q=(batch:Sheets,l:number,r:number,h:number,j:number,k:number,w:number,c:number,mode=0)=>{
      batch.quad(point(a,l,h),point(a,r,j),point(b,k,j),point(b,w,h),c,mode,0,b.s,j,a.s,h)
    }
    q(g,-x-1.84,x+1.84,-.149,-.149,y+1.84,-y-1.84,slab,7)
    q(g,-x-1.69,x+1.69,-1.22,-1.22,y+1.69,-y-1.69,iron)
    for(const side of signs){
      const strip=(batch:Sheets,v:number,z:number,h:number,up:number,c:number,mode=0)=>{
        q(batch,(x+v)*side,(x+z)*side,h,up,(y+z)*side,(y+v)*side,c,mode)
      }
      strip(g,1.69,1.898,-1.222,.815,slab,2)
      strip(g,1.822,1.79,-.15,.812,zinc,1)
      strip(g,1.79,1.904,.812,.815,cream)
      // Rubber-tyre paths with separate bus and guide bars.
      for(const k of signs){
        strip(d,k*.843-.239,k*.843+.239,.002,.002,iron)
        strip(d,k*1.401-.062,k*1.401+.062,.299,.299,cream)
        strip(d,k*1.403,k*1.403,-.179,.299,zinc,5)
      }
      strip(d,1.788,1.933,.985,.985,cream)
      if(i%2===0)m.box(...point(a,side*(x+1.856),.851),.078,.328,.089,iron,0,0,bearing(a))
    }
  }
  piers(g,line,space,p=>Math.abs(p.u)<408)
  for(const platform of platforms){
    const s=line.station(platform.u),a=gauge(platform.u)
    const outer=a+2.038,canopy=outer+.554
    for(let i=-4;i<=4;i++){
      const row=line.at(s+i*7.3)
      const piece=(x:number,y:number,w:number,h:number,z:number,c:number,e=0)=>{
        m.box(...point(row,x,y),w,h,z,c,e,0,bearing(row))
      }
      piece(0,.479,2*a-2.88,1.269,7.336,slab)
      piece(0,5.86,canopy*2,.36,7.34,iron)
      piece(0,6.184,outer*2,.327,7.34,cream)
      piece(0,6.49,outer*.615,.339,7.324,zinc)
      piece(0,3.046,.24,5.431,.259,zinc)
      piece(0,5.177,canopy*2,.333,.324,cream)
      for(const side of signs){
        piece(side*outer,2.584,.218,5.4,.261,cream)
        piece(side*outer,1.17,.177,.71,7.35,slab)
        piece(side*outer,4.56,.212,1.025,7.35,cream)
        piece(side*(outer+.161),4.376,.132,.293,7.34,marine,.39)
        piece(side*(canopy-.098),5.656,.178,.474,7.335,marine,.24)
        piece(side*.61*a,5.423,.1,.129,6.989,foam,2.02)
        piece(side*(a-1.703),1.116,.159,.02,7.335,0xe8aa38)
        piece(side*(a-1.523),2.063,.11,1.842,.113,iron)
        if(i%3===0)piece(side*(a-1.973),3.812,.127,.497,1.63,0xcdf7ff,1.88)
      }
    }
  }
}
