import { DEPARTURES } from '../core/cities'
import type { Source } from '../map/types'

export type Division='club'|'pro'
export type Place=1|2|3|4
export interface CupResult {division:Division;place:Place}
export const cupKey='roadframe.cup.v1'
export const points={club:[10,6,3,1],pro:[15,9,5,2]} as const
export const maximum=DEPARTURES.length*points.pro[0]
export const cobaltCost=24
export const score=({division,place}:CupResult)=>points[division][place-1]
export const trophyLevels=[45,90,130,maximum] as const
export type CupChange={total:number;gain:number;unlocked:boolean;best:Readonly<CupResult>}
type Store=Pick<Storage,'getItem'|'setItem'>

const regions=new Set(DEPARTURES.map(c=>c.id))
function valid(entry?:CupResult):entry is CupResult {
  return !!entry&&(entry.division==='club'||entry.division==='pro')
    && Number.isInteger(entry.place)&&entry.place>=1&&entry.place<=4
}

/** One best result per built-in region. Never persist a GPS fix, itinerary
 * or custom destination. A medal is a higher priority than a repeated win
 * on the same road only when it actually adds to the player's total. */
export class Championship {
  private table=new Map<string,Readonly<CupResult>>()
  constructor(private store?:Store) {this.sync()}
  get total(){
    let sum=0
    for(const row of this.table.values())sum+=score(row)
    return sum
  }
  get count(){return this.table.size}
  get trophies(){return trophyLevels.filter(level=>this.total>=level).length}
  best(id:string){return this.table.get(id)}
  private sync(){
    try {
      const saved=JSON.parse(this.store?.getItem(cupKey)??'{}')
      for(const area of regions) {
        const row=saved?.[area]
        if(valid(row))this.apply(area,row)
      }
    }catch{/* Storage may be disabled or contain an obsolete format. */}
  }
  private apply(region:string,r:CupResult){
    const old=this.table.get(region)
    if(!old||score(r)>score(old)){
      this.table.set(region,{division:r.division,place:r.place})
      return score(r)-(old?score(old):0)
    }
    return 0
  }
  record(region:string,source:Source,result:CupResult):CupChange|undefined {
    if(source==='mock'||!regions.has(region)||!valid(result))return
    // Re-read before a write to keep stronger results set by another tab.
    this.sync()
    const before=this.total
    const gain=this.apply(region,result)
    const total=before+gain
    if(gain)try{
      this.store?.setItem(cupKey,JSON.stringify(Object.fromEntries(this.table)))
    }catch{/* The current session still earns medals and the finish. */}
    return {total,gain,unlocked:before<cobaltCost&&total>=cobaltCost,best:this.table.get(region)!}
  }
}
