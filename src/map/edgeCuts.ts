import type { RoadLine, TileId } from './types'

/** At a grazing angle, sub-metre differences in two vector encoders'
 * simplifications can put the two ends of the SAME street over a metre
 * apart along the tile edge. Match only unambiguous, opposing clipped
 * caps. The original axes, lane widths and geographic vertices stay put.
 * Move only the cap planes along their tangents into the common asphalt.
 * All index consumers (player, traffic and route graph) see the same join.
 */
type Axis = {
  ax:number;az:number;bx:number;bz:number;tx:number;tz:number;length:number
  line:RoadLine
  startVertex:boolean;endVertex:boolean
}
type Cut = {
  axis:Axis
  start:boolean
  x:number;z:number
  fraction:number
  tangent:number
  normal:number
  flow:number
  length:number
}

const maxGap=1.7
export const capPad=maxGap/2+.001
const directions=[[-1,0],[0,-1],[1,0],[0,1]]

function place(p:Cut,advance:number) {
  const a=p.axis
  if(p.start){
    a.ax=p.x-advance*a.tx
    a.az=p.z-advance*a.tz
  }else{
    a.bx=p.x+advance*a.tx
    a.bz=p.z+advance*a.tz
  }
  a.length=Math.hypot(a.bx-a.ax,a.bz-a.az)
}

function partner(a:Cut,others:Cut[],span:number){
  const p=a.axis.line
  let match:Cut|undefined
  for(const b of others){
    const gap=Math.abs(b.fraction-a.fraction)*span
    if(gap>maxGap)continue
    const q=b.axis.line
    if(p.layer!==q.layer||p.brunnel!==q.brunnel||p.roadClass!==q.roadClass||
       Math.abs(p.width-q.width)>.25||a.flow!==-b.flow)continue
    if(p.crossing||q.crossing||p.fork||q.fork)continue
    if(a.normal*b.normal+a.tangent*b.tangent>-.98)continue
    // The permitted longitudinal mismatch must never bridge a median.
    if(gap*Math.max(Math.abs(a.normal),Math.abs(b.normal))>.4)continue
    if(match)return
    match=b
  }
  return match
}

export class EdgeCuts {
  private readonly cuts:Cut[][]=[[],[],[],[]]
  constructor(private readonly span:number) {}

  add(axis: Axis,start:boolean) {
    if(start?axis.startVertex:axis.endVertex)return
    const {line,tx,tz,length}=axis
    if((start?line.startNode:line.endNode)!==false)return
    const x=start?axis.ax:axis.bx,z=start?axis.az:axis.bz
    const sign=start?-1:1
    const dx=tx*sign,dz=tz*sign
    const side=x<.002&&dx<0?0:z<.002&&dz<0?1:
      x>this.span-.002&&dx>0?2:z>this.span-.002&&dz>0?3:-1
    if(side<0)return
    const horizontal=!!(side%2)
    this.cuts[side].push({axis,start,x,z,length,flow:line.oneWay*sign,
      fraction:(horizontal?x:z)/this.span,tangent:horizontal?dx:dz,normal:horizontal?dz:dx})
  }

  connect(tile:TileId,lookup:(id:TileId)=>EdgeCuts|undefined,remove=false) {
    const n=2**tile.z
    for(const [side,[dx,dz]] of directions.entries()){
      const other=lookup({z:tile.z,x:(tile.x+dx+n)%n,y:tile.y+dz})
      if(!other)continue
      const here=this.cuts[side],there=other.cuts[(side+2)%4]
      if(remove){
        for(const b of there)place(b,0)
        continue
      }
      for(const a of here){
        const b=partner(a,there,this.span)
        if(!b||partner(b,here,other.span)!==a)continue
        const d=(b.fraction-a.fraction)*.5
        if(Math.abs(d)*this.span<.0001)continue
        const da=d*this.span*a.tangent,db=-d*other.span*b.tangent
        if(da<-.4*a.length||db<-.4*b.length)continue
        place(a,da)
        place(b,db)
      }
    }
  }
}
