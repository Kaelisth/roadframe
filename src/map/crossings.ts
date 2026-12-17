import { locateSquare, onPlaza, plazaStop, plazaTile, rhythm, type Square } from './square'
import type { LocalFrame } from '../core/geo'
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
  private clock=42
  square?:Square

  constructor(private readonly frame?:LocalFrame) {}

  reserved(x:number,z:number) {
    const p=this.square
    return !!p && Math.abs((x-p.x)/p.scale-4.5)<48 && Math.abs((z-p.z)/p.scale)<34
  }

  inside(x:number,z:number) {
    const p=this.square
    return !!p && onPlaza((x-p.x)/p.scale,(z-p.z)/p.scale)
  }

  advance(dt:number, cells:Iterable<Cell>,closed=false) {
    this.seconds = (this.seconds+Math.min(.1,Math.max(0,dt)))%CYCLE
    // A race closes the crossing. Keep the two pavement queues animated
    // and resume the normal 72 s cycle from the held phase on exit.
    if(closed)this.clock=(this.clock+Math.min(.1,Math.max(0,dt)))%32
    if(this.square) {
      if(!closed)this.clock=(this.clock+Math.min(.1,Math.max(0,dt)))%(rhythm.period*2)
      this.square.time=this.clock
    }
    if (!this.dirty) return
    this.square=undefined
    this.grid.clear()
    for (const {root,data} of cells) {
      if(root && this.frame && data?.id && data.source!=='mock' && data.id.x===plazaTile.x &&
        data.id.y===plazaTile.y && data.id.z===plazaTile.z) this.square=locateSquare(this.frame,this.clock)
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
    const p=this.square
    let limit=p && Math.abs(height-.35)<.024 ?
      plazaStop(p.time,(x-p.x)/p.scale,(z-p.z)/p.scale,tx,tz,speed)*p.scale : Infinity
    for(let row=-1;row<=1;row++) for(let col=-1;col<=1;col++) {
      const posts=this.grid.get(centre+col+65536*row)
      if (!posts) continue
      for(const mast of posts) {
        if (this.inside(mast.x,mast.z)) continue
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
    this.square=undefined
  }
}
