import { Group, type Camera } from 'three'
import { LocalFrame } from '../core/geo'
import type { Destination } from '../core/cities'
import { Grade } from '../map/grade'
import { Habitat } from '../map/habitat'
import { leafTexture } from './foliage'
import { Understory } from './understory'
import { Groves } from './groves'
import { scenicSigns } from './scenicSigns'
import { viaduct } from './viaducts'
import { valleyFloor } from './desert'
import { belvedere } from './belvedere'
import { pacific } from './pacific'

export function backcountry(site:Destination) {
  const root=new Group()
  const grade=Grade.at(new LocalFrame(site.lon,site.lat))
  if(!grade?.relief)return {root,update(){},dispose(){root.removeFromParent()}}
  if(grade.relief.id==='furka'){
    const inn=belvedere(root,grade)
    const map=leafTexture()
    const roads=new Habitat('furka')
    const plates=scenicSigns(root,roads,grade)
    const turf=new Understory(root,roads,grade,map)
    return {root,
      update(_dt:number,night:number,_rain:boolean,high:boolean){inn.update(high,night,_dt);turf.update(_dt,high)},
      prepareView(camera:Camera){inn.prepareView(camera);turf.prepareView(camera)},
      dispose(){plates.dispose();inn.dispose();turf.dispose();map.dispose();root.removeFromParent()},
    }
  }
  const field=new Habitat(grade.relief.id)
  if(field.id==='monument')return valleyFloor(root,field,grade)
  const coast=field.id==='bixby'
  root.name=coast?'Big Sur · Highway 1':'Oku-Nikkō · Route 120'
  const bridges=coast?field.roads.filter(r=>r.main&&r.bridge).map(r=>viaduct(root,r,grade)):[]
  const signs=scenicSigns(root,field,grade)
  const trees=new Groves(root,field,grade)
  const ground=new Understory(root,field,grade,trees.map)
  const sea=coast?pacific(root,grade):undefined
  return {
    root,
    auxiliary:signs.render,
    update(dt:number,night:number,rain:boolean,high:boolean){
      trees.update(dt,high)
      ground.update(dt,high)
      sea?.update(dt,night,rain,high)
      for(const arch of bridges)arch.light(night)
    },
    prepareView(camera:Camera){trees.prepareView(camera);ground.prepareView(camera)},
    dispose(){
      root.removeFromParent()
      signs.dispose()
      ground.dispose()
      trees.dispose()
      sea?.dispose()
      for(const arch of bridges)arch.dispose()
    },
  }
}
