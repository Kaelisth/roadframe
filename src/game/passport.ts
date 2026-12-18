import { CoastWatch } from './coastWatch'
import { Championship,cobaltCost } from './cup'
import { Portfolio,flareCost } from './portfolio'
import { DEPARTURES } from '../core/cities'
import type { Source } from '../map/types'

export const goals:Readonly<Record<string,number>>={
  tokyo:250,'san-francisco':460,'new-york':500,paris:380,
  bixby:960,iroha:1260,monument:2260,furka:1790,
  atlantic:1825,monaco:1655,gate:1800,brooklyn:640,eiffel:160,fuji:360,'tokyo-tower':320,
}
export const rewards = { iris:3, jade:9, aurum:18 } as const
export type Reward = keyof typeof rewards
export const bookKey='roadframe.passport.v1'
export const totalStamps = DEPARTURES.length*3
type Store=Pick<Storage,'getItem'|'setItem'>
type Mark='road'|'photo'|'trip'
type Page={metres:number;photo:boolean;trip:boolean}
const limit=1e9
function blank():Page {return {metres:0,photo:false,trip:false}}

function read(store:Store|undefined) {
  const rows=new Map<string,Page>()
  for (const {id} of DEPARTURES) rows.set(id,blank())
  try {
    const input=JSON.parse(store?.getItem(bookKey)??'{}')
    for(const [id,page] of rows) {
      const row=input?.[id]
      if(row && typeof row==='object') {
        if (Number.isFinite(row.metres)) page.metres=Math.max(0,Math.min(row.metres,limit))
        page.photo=row.photo===true
        page.trip=row.trip===true
      }
    }
  } catch { /* Corrupt or inaccessible storage is equivalent to a new log. */ }
  return rows
}
function deviceStore() {
  try { return globalThis.localStorage } catch { return undefined }
}

/** No coordinates, screenshots or trip history are persisted. Store cumulative
 * metres and two flags against each of the built-in departure IDs only. */
export class Passport {
  readonly coast:CoastWatch
  readonly cup:Championship
  readonly portfolio:Portfolio
  private readonly pages:Map<string,Page>
  private pending=0
  private lastAward?:{id:string;kind:Mark;finish?:Reward}
  private stamps=0
  private saved:Map<string,Page>
  constructor(private store:Store|undefined=deviceStore()) {
    this.coast=new CoastWatch(store)
    this.cup=new Championship(store)
    this.portfolio=new Portfolio(store)
    this.pages=read(store)
    this.saved=new Map()
    for(const [id,page] of this.pages) {
      this.stamps+=Number(page.metres>=goals[id])+Number(page.photo)+Number(page.trip)
      this.saved.set(id,{...page})
    }
  }
  get count() {return this.stamps}
  get distance() { let m=0; for(const page of this.pages.values()) m+=page.metres;return m }
  page(id:string):Readonly<Page> | undefined { return this.pages.get(id) }
  canUse(paint:string) {
    if (paint==='aurora') return this.coast.complete
    if (paint==='cobalt') return this.cup.total>=cobaltCost
    if (paint==='flare') return this.portfolio.stars>=flareCost
    return !Object.hasOwn(rewards,paint) || this.stamps>=rewards[paint as Reward]
  }
  takeAward() { const award=this.lastAward;this.lastAward=undefined;return award }
  private award(id:string,kind:Mark) {
    this.stamps++
    this.lastAward={id,kind,finish:(Object.keys(rewards) as Reward[]).find(key=>rewards[key]===this.stamps)}
    this.flush()
  }
  mark(id:string,kind:'photo'|'trip',source?:Source) {
    const page=this.pages.get(id)
    if (!page || page[kind] || !source || source==='mock') return
    page[kind]=true
    this.award(id,kind)
  }
  /** Only meter actual vehicle displacement in one bounded physics step.
   * Never infer distance between absolute poses across a teleport or rebase. */
  travel(id:string,source:Source,metres:number,dt:number) {
    if(source==='mock' || !(dt>0 && metres>0 && metres<=35*Math.min(dt,.05)+.01)) return
    const page=this.pages.get(id)
    if (!page) return
    const before=page.metres
    page.metres=Math.min(limit,before+metres)
    this.pending+=metres
    if(before<goals[id] && page.metres>=goals[id]) this.award(id,'road')
    else if(this.pending>=100) this.flush()
  }
  flush() {
    if(!this.store || (!this.pending && !this.lastAward)) return
    this.pending=0
    try {
      // Merge discoveries made by another open tab without counting either
      // tab's previously saved distance twice.
      const other=read(this.store)
      for(const [id,page] of this.pages) {
        const old=other.get(id)!
        const own=this.saved.get(id)!
        const combined=Math.min(limit,page.metres+Math.max(0,old.metres-own.metres))
        this.stamps+=Number(combined>=goals[id] && page.metres<goals[id])+
          Number(!page.photo && old.photo)+Number(!page.trip && old.trip)
        page.metres=combined
        page.photo||=old.photo
        page.trip||=old.trip
        old.metres=combined
        old.photo=page.photo
        old.trip=page.trip
      }
      this.store.setItem(bookKey,JSON.stringify(Object.fromEntries(other)))
      this.saved=other
    } catch {
      // Private browsing, quota or sandbox. Keep discoveries in memory.
      this.store=undefined
    }
  }
}
