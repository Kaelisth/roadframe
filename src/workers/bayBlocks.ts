import { signedArea, overlapsTile, type Point } from './clipping'
import type { TileBuilder } from './geometry'
import { PlotIndex } from './plotIndex'

export interface BayLevel { bottom:number; top:number; rings:Point[][] }
export interface BayBuilding {
  id:number; year:number; height:number; datum:number; style:number; storeys:number
  cap:number; phase:number; tint:number; levels:BayLevel[]
}

// In order: panel concrete, timber, carved masonry, aluminium and glass.
// Vertex colours multiply the wall material, so keep even the cool paints light.
const palettes=[
  [0xcdd6da,0xfcf4e6,0xe3e2d3,0xe1d8d0,0xc5c7c6,0xd2dbd9,0xbac3cd],
  [0xcef0eb,0xffe3ca,0xbdd9f0,0xf0f1db,0xf3c5b5,0xffe4ac,0xc2dbc0,0xdcc7d9],
  [0xfffffc,0xfff5e2,0xf4e3cb,0xc5937e,0xb99587,0xe2b592,0xf2e3d7],
  [0xe0f0fd,0xacd6e8,0xf7f4e9,0xecf0f3,0xd1e0df],
]

/** SFC1 child. Coordinates are local to this z15 centre, elevations
 * use one NAVD88 datum per parcel. Sibling wings may share a roof level. */
export function* bayBuildings(packet:ArrayBuffer,span:number):Generator<BayBuilding> {
  const words=new Uint16Array(packet),signed=new Int16Array(packet)
  let i=1
  if(!words[0])throw Error('Empty Bay survey')
  for(let n=0;n<words[0];n++){
    const id=words[i++]+65536*words[i++],style=words[i++],datum=signed[i++]/32
    const year=words[i++],roof=words[i++],extra=words[i++]
    const cap=(roof>>8)*0x110000+((roof>>4)&15)*0x1100+(roof&15)*17
    const count=extra>>8,storeys=extra&255
    if(!id||!count||count>31||storeys>63||style>63||roof>4095)throw Error('Unknown Bay parcel')
    const levels:BayLevel[]=[]
    let height=0,bottom=0
    for(let l=0;l<count;l++){
      const top=words[i++]/32,loops=words[i++]
      if(!loops||!top||top<height||top>349)throw Error('Invalid roof height')
      if(top!==height)bottom=height
      height=top
      const rings:Point[][]=[]
      for(let m=0;m<loops;m++){
        const length=words[i++]
        if(!(length>=3&&i+length*2<=words.length))throw Error('Truncated parcel')
        const loop:Point[]=[]
        for(let j=0;j<length;j++){
          const x=span*.5+signed[i++]/32,z=span*.5+signed[i++]/32,prev=loop.at(-1)
          if(!prev||x!==prev.x||z!==prev.z)loop.push({x,z})
        }
        if(loop.length>=3&&Math.abs(signedArea(loop))>.028)rings.push(loop)
        else if(m===0)throw Error('Invalid Bay footprint')
      }
      levels.push({bottom,top,rings})
    }
    const seed=Math.imul(id,0x7feb352d)>>>0,phase=(seed>>>20)*2.8
    const colors=palettes[style&3]
    const tint=id===200281?0xb68775:colors[seed%colors.length]
    yield {id,year,height,datum,cap,style,storeys,phase,tint,levels}
  }
  if(i!==words.length)throw Error('Unexpected Bay data')
}

export function baySurvey(packet:ArrayBuffer,builder:TileBuilder){
  const plots=new PlotIndex(builder.span)
  let count=0
  for(const house of bayBuildings(packet,builder.span)){
    const lot=house.levels[0].rings
    plots.add(lot)
    if(!overlapsTile(lot[0],builder.span,3))continue
    builder.bayBlock(house)
    count++
  }
  return {count,replaces:(poly:Point[][])=>plots.replaces(poly)}
}
