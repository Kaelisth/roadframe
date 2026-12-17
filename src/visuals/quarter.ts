import type { Group, Scene, Camera } from 'three'
import { WORLD_SIZE, type LocalFrame } from '../core/geo'
import { midtown } from '../map/avenues'

interface Stage {
  root:Group
  update(dt:number,night:number,rain:boolean,high:boolean):void
  prepareView?(camera:Camera):void
  dispose():void
}
type Builder=()=>Stage
const places=[
  {...midtown,range:545,load:()=>import('./broadway').then(m=>m.broadway)},
]

/** One high-detail city precinct in memory. A dynamic import caches code
 * only, so a late response can never reattach a city that was left behind. */
export class Quarter {
  private readonly recipes=new Map<number,Builder|null>()
  private readonly anchors=places.map(site=>({...site,x:0,z:0,scale:1}))
  private stage?:Stage
  private current=-1
  constructor(private scene:Scene,private frame:LocalFrame){ this.rebase() }
  rebase() {
    for (const a of this.anchors) {
      const {x,z}=this.frame.toLocal(a.lon,a.lat)
      a.x=x;a.z=z
      a.scale=this.frame.tileSize(0)/(WORLD_SIZE*Math.cos(a.lat*Math.PI/180))
    }
    this.position()
  }
  private position() {
    if (!this.stage) return
    const a=this.anchors[this.current]
    this.stage.root.position.set(a.x,0,a.z)
    this.stage.root.scale.set(a.scale,1,a.scale)
  }
  update(x:number,z:number,allow:boolean,dt:number,night:number,rain:boolean,high:boolean) {
    const next=allow?this.anchors.findIndex((a,i)=>
      (a.x-x)**2+(a.z-z)**2<(a.range+(this.current===i?90:0))**2):-1
    if(next!==this.current) this.dispose()
    if (next<0) return
    if(!this.stage) {
      const make=this.recipes.get(next)
      if (make===null) return
      if (!make) {
        this.recipes.set(next,null)
        void this.anchors[next].load().then(recipe=>{this.recipes.set(next,recipe)},()=>{})
        return
      }
      this.current=next
      this.stage=make()
      this.position()
      this.scene.add(this.stage.root)
    }
    this.stage.update(dt,night,rain,high)
  }
  prepareView(camera:Camera) { this.stage?.prepareView?.(camera) }
  dispose() {
    this.stage?.dispose()
    this.stage=undefined
    this.current=-1
  }
}
