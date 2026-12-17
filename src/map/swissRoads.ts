import chart from '../data/atlas/habitat/route19.bin?url&inline'
import type { LocalFrame } from '../core/geo'
import type { RoadLine,TileId } from './types'

/** Full primary-road itinerary for the two stage starts and the roadside
 * works. Coordinates stay in z15 ground metres until normal hit projection.
 * Deliberately does not subscribe to or modify the collision index. */
export function passRoads(frame:LocalFrame) {
  const bytes=Uint8Array.from(atob(chart.slice(chart.indexOf(',')+1)),c=>c.charCodeAt(0))
  const view=new DataView(bytes.buffer)
  const tiles=new Map<number,{tile:TileId;lines:RoadLine[]}>()
  for(let i=0;i<bytes.length;){
    const x=view.getUint16(i,true),y=view.getUint16(i+2,true),count=view.getUint16(i+4,true)
    const width=view.getUint16(i+6,true)*.01,sign=view.getInt8(i+8),layer=view.getInt8(i+9),flags=bytes[i+10]
    const key=x+y*32768,tile={x,y,z:15},scale=frame.tileGroundSize(tile)/65535
    const group=tiles.get(key)??{tile,lines:[] as RoadLine[]}
    tiles.set(key,group)
    i+=11
    const points=new Float32Array(count*2)
    for(let n=0;n<points.length;n++,i+=2)points[n]=view.getUint16(i,true)*scale
    group.lines.push({
      id:'',roadClass:'primary',width,points,layer,oneWay:sign>0?1:sign<0?-1:0,
      brunnel:flags&1?'bridge':flags&2?'tunnel':'',name:'Furkastrasse',access:'unspecified',
      startNode:!!(flags&4),endNode:!!(flags&8),
    })
  }
  return tiles.values()
}
