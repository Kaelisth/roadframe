import woods from '../data/atlas/canopy/brooklyn.bin?url&inline'
import { AvenueTrees } from './avenueTrees'
import { Group, type Camera } from 'three'
import { manhattanSpan, sights } from '../map/sights'
import { carousel } from './carousel'
import { quays } from './quays'
import { museumShip } from './seaport'
import { eastSide } from './eastSide'

export function harbour(){
  const root=new Group()
  root.name='East River · from the Seaport to DUMBO'
  const yaw=sights[1].yaw,c=Math.cos(yaw),s=Math.sin(yaw)
  const blocks=new Group()
  blocks.rotation.y=yaw
  root.add(blocks)
  const trees=new AvenueTrees(root,{...sights[1],data:woods,distant:true})
  const span=eastSide(blocks)
  const pier=quays(blocks)
  const ride=carousel(blocks)
  const barque=museumShip(blocks,true),lightship=museumShip(blocks,false)
  return {
    root,field:{root,trees:trees.trees},baseMapRadius:2475,
    prepareView(camera:Camera){trees.prepareView(camera)},
    update(dt:number,night:number,_rain:boolean,high:boolean,x:number,z:number){
      const u=x*c-z*s,v=z*c+x*s
      trees.update(dt,high)
      // The bridge is almost two kilometres long. Measure to the
      // deck axis rather than to its centre when choosing the detail.
      const sn=Math.sin(manhattanSpan.yaw),cs=Math.cos(manhattanSpan.yaw)
      const ex=u-manhattanSpan.x,ez=v-manhattanSpan.z
      const along=ex*sn+ez*cs
      const lateral=Math.abs(ex*cs-ez*sn)
      const distance=Math.hypot(lateral,Math.max(0,Math.abs(along)-733))
      span.update(dt,night,high,distance)
      const dock=Math.hypot(u+420,v+335)
      ride.update(dt,night,high,Math.hypot(u-145.5,v-331.6))
      pier.update(night,high,Math.hypot(u,v))
      barque.update(dt,night,high,dock)
      lightship.update(dt,night,high,dock)
    },
    dispose(){
      barque.dispose()
      lightship.dispose()
      span.dispose()
      trees.dispose()
      ride.dispose()
      pier.dispose()
      root.removeFromParent()
    },
  }
}
