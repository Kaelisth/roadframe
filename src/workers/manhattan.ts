
import type { TileBuilder } from './geometry'
import { clipLine, signedArea, type Point } from './clipping'
import { facet,type FacetVertex } from './facets'
import { PlotIndex } from './plotIndex'

const brownstone=[0xcd9071,0xad755a,0x996050,0xc48765,0xc9a383,0x876356]
const limestone=[0xe6d0ab,0xdac9b6,0xe0c6a7,0xdfd7ca,0xd9c2a3,0xd8c4b4]
const modern=[0xd6e2ec,0xc9d1d0,0xc0cccb,0xc8cfce,0xe5e5df,0xc4cdd5]

export interface Building {
  bin:number;year:number;top:number;eave:number;measured:boolean;modelled:boolean
  finishes?:Uint8Array
  vertices:FacetVertex[]
  plots:Point[][][]
  sides:Uint16Array
  roof:Uint16Array
}

/** NYC1. Local X,Z relative to the tile centre, then height above the
 * surveyed ground. All positions are in 1/32 m. The real roof and cutouts
 * are triangulated offline. Most vertical faces need only two corners. */
export function* volumes(packet:ArrayBuffer,span:number,threshold:number|((bin:number)=>number)=0):Generator<Building> {
  const words=new Uint16Array(packet)
  const ints=new Int16Array(packet)
  let k=0
  const n=words[k++]
  if(!n)throw Error('Empty building section')
  for(let i=0;i<n;i++){
    const bin=words[k++]+65536*words[k++],year=words[k++],top=words[k++]/32,eave=words[k++]/32
    const count=words[k++],limit=words[k++],walls=words[k++],tris=words[k++],kind=words[k++]
    const measured=kind===1,modelled=kind===2
    if(!(kind<=2))throw Error('Unknown building kind')
    if(!count||!top||!limit||k+count*3+limit+walls*2+tris*3>words.length)throw Error('Broken city volume')
    const minimum=typeof threshold==='function'?threshold(bin):threshold
    if(top<minimum||minimum>0&&kind===0){
      k+=count*3+limit+walls*2+tris*3
      continue
    }
    const vertices:FacetVertex[]=[]
    for(let a=0;a<count;a++){
      const x=span*.5+ints[k++]/32,z=span*.5+ints[k++]/32,y=ints[k++]/32
      // A solid colour surface, even on small sloped dormer faces.
      vertices.push({x,y,z,u:0,v:-1})
    }
    const plots:Point[][][]=[]
    const end=k+limit
    while(k<end) {
      const header=ints[k++],length=Math.abs(header)
      if(length<3||k+length>end)throw Error('Broken city outline')
      if(header>0)plots.push([])
      if(!plots.length)throw Error('Courtyard without outer wall')
      const path:Point[]=[]
      for(let j=0;j<length;j++){
        const p=vertices[words[k++]]
        if(!p)throw Error('Missing building vertex')
        path.push(p)
      }
      if(Math.abs(signedArea(path))>.012)plots.at(-1)!.push(path)
    }
    const sides=words.subarray(k,k+walls*2)
    k+=walls*2
    let roof=words.subarray(k,k+tris*3)
    k+=tris*3
    let finishes:Uint8Array|undefined
    if(modelled){
      finishes=new Uint8Array(tris)
      roof=roof.slice()
      for(let j=0;j<tris;j++){
        finishes[j]=roof[3*j]>>>13
        roof[3*j]&=8191
      }
    }
    for(const face of [sides,roof]){
      for(let j=0;j<face.length;j++)if(face[j]>=count)throw Error('Missing surface vertex')
    }
    if(plots.length && plots.every(p=>p.length))yield {bin,year,top,eave,measured,modelled,vertices,plots,sides,roof,finishes}
  }
  if(k!==words.length)throw Error('Unexpected survey data')
}

export function readBlocks(packet:ArrayBuffer,span:number,accept:(element:Building)=>void){
  let count=0
  for(const house of volumes(packet,span)){
    accept(house)
    count++
  }
  return count
}

type Batch=NonNullable<ReturnType<TileBuilder['measuredLot']>>
function wall(batch:Batch,p:FacetVertex,q:FacetVertex,span:number,height:number,tint:number,phase:number,era:number) {
  const length=Math.hypot(p.x-q.x,p.z-q.z)
  if(length<.015||q.y-p.y<.01)return
  const edge=clipLine(p,q,span)
  if(!edge)return
  const [a,b]=edge
  const nx=(q.z-p.z)/length,nz=(p.x-q.x)/length
  const start=Math.hypot(a.x-p.x,a.z-p.z),end=Math.hypot(b.x-p.x,b.z-p.z)
  if(end-start<.004)return
  // Do not generate shop doors across a roof plant room, or a spurious
  // illuminated window along a 5 cm flashing.
  const bay=length>1.08&&q.y-p.y>1.84&&p.y<height-1.4
  const lo=.61+.32*Math.min(1,p.y/height),hi=.63+.34*Math.min(1,q.y/height)
  const s=batch.vertex(a,p.y,tint,lo,nx,0,nz,start+phase,bay?Math.max(p.y,0):-1)
  batch.vertex(a,q.y,tint,hi,nx,0,nz,start+phase,bay?q.y:-1)
  batch.vertex(b,q.y,tint,hi,nx,0,nz,end+phase,bay?q.y:-1)
  batch.vertex(b,p.y,tint,lo,nx,0,nz,end+phase,bay?Math.max(p.y,0):-1)
  if(bay)batch.wall(s,start,end,length,height,phase,false,false,era)
  batch.indices.push(s,s+1,s+2,s,s+2,s+3)
}

export function manhattanSurvey(packet:ArrayBuffer,builder:TileBuilder) {
  const span=builder.span
  const plots=new PlotIndex(span)
  const count=readBlocks(packet,span,house=>{
    const {bin,year,sides,vertices,top,eave,roof}=house
    const seed=Math.imul(bin,0x7feb352d)>>>0,phase=2.8*((seed>>>15)&4095)
    const era=year===0?0:year<1918?1:year<1952?2:3
    const palette=era===1?brownstone:era===2?limestone:modern
    const tint=palette[seed%palette.length]
    for(const plot of house.plots)plots.add(plot)
    if(!house.measured&&!house.modelled){
      for(const plot of house.plots)builder.building(plot,top,0,tint,phase,top)
      return
    }
    const batch=builder.measuredLot(house.plots,top,tint,phase)
    if(!batch)return
    for(let i=0;i<sides.length;i+=2){
      const a=vertices[sides[i]],b=vertices[sides[i+1]]
      wall(batch,a.y<batch.measuredBase?{...a,y:batch.measuredBase}:a,b,span,eave,tint,phase,era)
    }
    const cap=era===2?0xb5a994:era===1?0x928077:0x98a1a6
    for(let i=0;i<roof.length;i+=3){
      const a=vertices[roof[i]],b=vertices[roof[i+1]],c=vertices[roof[i+2]]
      const horizontal=Math.abs(a.y-b.y)+Math.abs(a.y-c.y)<.08
      const skin=house.finishes?.[i/3]
      if(!skin){
        facet(batch,[a,b,c],horizontal?cap:tint,span)
        continue
      }
      // Project onto the actual horizontal tangent of the face. This also
      // works for a triangle cut by a tile edge and for a tapering crown.
      const nx=(b.y-a.y)*(c.z-a.z)-(b.z-a.z)*(c.y-a.y)
      const nz=(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
      const inv=1/Math.max(1e-8,Math.hypot(nx,nz))
      const origin=vertices[0]
      const mapped=(p:FacetVertex)=>({...p,u:((origin.x-p.x)*nz+(p.z-origin.z)*nx)*inv,v:2048+skin})
      facet(batch,[mapped(a),mapped(b),mapped(c)],0xffffff,span)
    }
    if(top>66){
      let high=vertices[0]
      for(const p of vertices)if(p.y>high.y)high=p
      if(high.x>=0&&high.z>=0&&high.x<span&&high.z<span)builder.beacon(high,high.y+.31)
    }
  })
  return {count,replaces:(polygon:Point[][])=>plots.replaces(polygon)}
}
