import { Group, type Camera } from 'three'
import { LocalFrame } from '../core/geo'
import type { Destination } from '../core/cities'
import { Grade } from '../map/grade'
import { Habitat } from '../map/habitat'
import { Forecourts } from '../map/forecourts'
import { Sections } from '../workers/sections'
import bays from '../data/atlas/habitat/forecourts.bin?url&inline'
import { Groves } from './groves'
import { Understory } from './understory'
import { quay } from './landing'
import { ropeway } from './ropeway'
import { sailing } from './yakatabune'
import { gardenWalls } from './gardenWalls'
import { parked } from './kei'

export function kawaguchi(site:Destination) {
  const root=new Group()
  const grade=Grade.at(new LocalFrame(site.lon,site.lat))
  if(!grade?.relief?.volcano)return {root,update(){},dispose(){root.removeFromParent()}}
  root.name='河口湖 · Fuji Five Lakes'
  const field=new Habitat('fuji')
  const lots=new Forecourts(field,grade,new Sections(bays))
  field.reserved=(x,z,r)=>lots.occupied(x,z,r)
  const cars=parked(root,lots)
  const walls=gardenWalls(root)
  const port=quay(root)
  const ship=sailing(root)
  const lift=ropeway(root,grade)
  const woods=new Groves(root,field,grade)
  const meadow=new Understory(root,field,grade,woods.map)
  return {root,
    update(dt:number,night:number,rain:boolean,high:boolean){
      cars.quality(high)
      walls.quality(high)
      port.update(dt,night,rain,high)
      lift.update(dt,night)
      ship.update(dt,night,rain,high)
      woods.update(dt,high)
      meadow.update(dt,high)
    },
    prepareView(camera:Camera){
      cars.prepareView(camera)
      walls.prepareView(camera)
      port.prepareView(camera)
      ship.prepareView(camera)
      woods.prepareView(camera)
      meadow.prepareView(camera)
    },
    dispose(){
      cars.dispose()
      walls.dispose()
      port.dispose()
      lift.dispose()
      ship.dispose()
      meadow.dispose()
      woods.dispose()
      root.removeFromParent()
    },
  }
}
