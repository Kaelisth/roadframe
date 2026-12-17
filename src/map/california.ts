import line from '../data/atlas/california.json'
import { mercatorOf,tileCorner,WORLD_SIZE } from '../core/geo'
import type { TileId } from './types'

const anchor=mercatorOf(-122.4014,37.7913)
const unit=Math.cos(37.7913*Math.PI/180)
export const calStart=-1758,calEnd=424
export const tracks=[line.east,line.west].map(points=>points.map(([x,z])=>({x:x*.1,z:z*.1})))
export const stops=line.stops.map(([x,z,name])=>({x:Number(x)*.1,z:Number(z)*.1,name:String(name)}))
export const trackWidth=1.067

export function railAt(way:number,x:number){
  const points=tracks[way]
  let i=1
  while(i+1<points.length&&x>points[i].x)i++
  const a=points[i-1],b=points[i],rise=(b.z-a.z)/(b.x-a.x)
  return {x,z:a.z+rise*(x-a.x),heading:Math.PI*.5+Math.atan(rise)+way*Math.PI}
}

export function inCableDistrict(id:TileId,span:number){
  const corner=tileCorner(id),r=span*2**id.z/WORLD_SIZE
  const x=(anchor.x-corner.x)*r,z=(anchor.z-corner.z)*r,scale=r/unit
  if(x+500*scale<0||x-1860*scale>span||z+120*scale<0||z-323*scale>span)return
  return {x,z,scale,
    /** The two bearings distinguish the line from the north-south tram
     * crossing on Powell Street. Only the actual through street is widened. */
    serves(a:{x:number;z:number},b:{x:number;z:number}){
      const u=(a.x-x)/scale,v=(b.x-x)/scale
      const dx=v-u,dz=(b.z-a.z)/scale
      const middle=(u+v)*.5
      if(middle<calStart-36 ||middle>calEnd+16||Math.abs(dx)<.2||Math.abs(dz/dx+.16)>.042)return false
      const az=railAt(0,middle).z,bz=railAt(1,middle).z
      return Math.abs((a.z+b.z-2*z)/scale-az-bz)<4.6
    },
  }
}
