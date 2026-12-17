import { DEPARTURES } from '../core/cities'
import type { Source } from '../map/types'

export const flareCost=12
export const ratingsKey='roadframe.portfolio.v1'
type Store=Pick<Storage,'getItem'|'setItem'>

/** Store only a best rating for each district. Photos and precise locations
 * are never written to the score record, even if the album is enabled. */
export class Portfolio {
  private readonly scores=new Map(DEPARTURES.map(d=>[d.id,0]))
  constructor(private store?:Store) {this.merge()}
  get stars() { let total=0;for(const score of this.scores.values()) total+=score;return total }
  best(id:string) { return this.scores.get(id)??0 }
  record(id:string,stars:number,source?:Source) {
    if(!this.scores.has(id) || !Number.isInteger(stars) || stars<1 || stars>3 ||
       (source!=='live' && source!=='archive')) return 0
    this.merge()
    const previous=this.best(id)
    if(previous>=stars) return 0
    this.scores.set(id,stars)
    try {
      this.store?.setItem(ratingsKey,JSON.stringify(Object.fromEntries(this.scores)))
    } catch { this.store=undefined }
    return stars-previous
  }
  private merge() {
    try {
      const saved=JSON.parse(this.store?.getItem(ratingsKey)??'{}')
      for(const [id,stars] of this.scores) {
        const score=saved?.[id]
        if(Number.isInteger(score) && score>stars && score<=3) this.scores.set(id,score)
      }
    } catch { /* Unreadable records never discard valid in-memory progress. */ }
  }
}
