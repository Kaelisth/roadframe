import { Group,type Camera } from 'three'
import type { TreeChart } from '../map/woodland'
import { CableCars } from './cableCars'
import { Fabric } from './fabric'
import { esplanade } from './ceremonial'
import { Structure } from './structure'
import { Lanterns } from './lanterns'
import { AvenueTrees } from './avenueTrees'

export function boulevards(id:TreeChart) {
  const root=new Group()
  root.name=`Public works · ${id}`
  const trees=new AvenueTrees(root,id)
  const rail=id==='san-francisco'?new CableCars(root):undefined
  const lan=id==='san-francisco'?undefined:new Lanterns(root,id)
  const m=new Structure(),fabric=new Fabric()
  const feet=id==='paris'?esplanade(root,m,fabric):undefined
  const built=feet?m.join(root):undefined
  const cloth=feet?fabric.build(root):undefined
  const field={root,lamps:lan?.lights,trees:trees.trees}
  return {
    root,field,
    update(dt:number,night:number,rain:boolean,high:boolean,x=0,z=0) {
      rail?.update(dt,night,high,x,z)
      feet?.update(dt,rain,high)
      built?.light(.68+night*.45)
      cloth?.update(dt)
      lan?.update(night,high)
      trees.update(dt,high)
    },
    castShadows(shadow:import('./travellingShade').TravellingShade){feet?.castShadows(shadow)},
    prepareView(camera:Camera) {
      trees.prepareView(camera)
      lan?.prepareView(camera)
      feet?.prepareView(camera)
    },
    dispose(){
      feet?.dispose()
      built?.dispose()
      cloth?.dispose()
      rail?.dispose()
      lan?.dispose()
      trees.dispose()
      root.removeFromParent()
    },
  }
}
