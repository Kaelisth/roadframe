import type { Group } from 'three'
import type { TileData } from './types'

const CELL = 40
const HALF = 16
const CYCLE = 2*HALF
const green = 12, yellow = 3
export const signalCycle = {half: HALF, cycle: CYCLE, green, yellow} as const

interface Approach {
  x:number; z:number; tx:number; tz:number; height:number; offset:number
}

type Cell = { root?:Group; data?:TileData }

/** Synthetic, coordinated signal timing. Only the masts that survived
 * on-street clearance checks can stop AI traffic. The player stays free. */
export class Crossings {
  private readonly grid = new Map<number,Approach[]>()
  private dirty = true
  seconds = 0

  advance(dt:number, cells:Iterable<Cell>) {
    this.seconds = (this.seconds+Math.min(.1,Math.max(0,dt)))%CYCLE
    if (!this.dirty) return
    this.grid.clear()
    for (const {root,data} of cells) {
      const posts = data?.furniture?.crossings
      if (!root || !posts) continue
      for (let i=0; i<posts.length; i+=4) {
        const tx = Math.cos(posts[i+2]), tz = -Math.sin(posts[i+2])
        const x = posts[i]*root.scale.x+root.position.x
        const z = posts[i+1]*root.scale.x+root.position.z
        const key = Math.floor(x/CELL)+65536*Math.floor(z/CELL)
        let list = this.grid.get(key)
        if (!list) this.grid.set(key,list=[])
        list.push({x,z,tx,tz,height:posts[i+3],offset:Math.abs(tx)>=Math.abs(tz) ? 0 : HALF})
      }
    }
    this.dirty=false
  }

  /** Distance remaining for the front bumper, measured from the AI centre. */
  stop(x:number,z:number,tx:number,tz:number,height:number,width:number,speed:number) {
    const centre=Math.floor(x/CELL)+65536*Math.floor(z/CELL)
    let limit=Infinity
    for(let row=-1;row<=1;row++) for(let col=-1;col<=1;col++) {
      const posts=this.grid.get(centre+col+65536*row)
      if (!posts) continue
      for(const mast of posts) {
        if (mast.tx*tx+mast.tz*tz<.935 || Math.abs(mast.height-height)>.004) continue
        const phase=(this.seconds+mast.offset)%CYCLE
        if (phase<green) continue
        const dx=mast.x-x, dz=mast.z-z
        const shoulder = dx*mast.tz-dz*mast.tx
        if (shoulder<.15 || shoulder>width+1.25) continue
        // 1.27 m between pole and stop marking, 2.2 m nose and a small gap.
        const gap=dx*mast.tx+dz*mast.tz-3.87
        if (gap<-.6 || gap>30) continue
        if (phase<green+yellow && speed>3 && gap<speed*speed/12) continue
        limit=Math.min(limit,Math.max(0,gap))
      }
    }
    return limit
  }

  invalidate() {
    this.grid.clear()
    this.dirty=true
  }
}
