import coast from '../data/norway/soundings.bin?url'
import villages from '../data/norway/villages.bin?url'
import { readPacked } from './archive'
import type { Place,TileId } from './types'

interface Sheet {plan:Int16Array; places:Place[]}
type RecordSet=Record<string,[number[],Place[]]>
type Structures=Record<string,number[]>

function ringValid(p:number[]){
  if(!Array.isArray(p)||p.length>32768||p.some(a=>!Number.isInteger(a)||Math.abs(a)>20000))return false
  let i=0
  while(i<p.length){
    const n=Math.abs(p[i])
    if(n<3)return false
    i+=2+2*n
  }
  return i===p.length
}

export function nauticalSheets(shores:RecordSet,cottages:Structures){
  const pages=new Map<string,Sheet>()
  for(const key of new Set([...Object.keys(shores),...Object.keys(cottages)])){
    const [plan,places]=shores[key]??[[],[]],lots=cottages[key]??[]
    if(!ringValid(plan)||!ringValid(lots)||!Array.isArray(places))continue
    const pins=places.filter(p=>p && Number.isFinite(p.x+p.z) && typeof p.name==='string')
    pages.set(key,{plan:Int16Array.from(plan.concat(lots)),places:pins})
  }
  return pages
}

/** Optional map detail. A lost or delayed chart must never stall the car
 * or cause replacement of a loaded and drivable public road. */
export class CoastalMap {
  private pages?:Map<string,Sheet>
  private pending?:AbortController
  revision=0
  get(id:TileId){return this.pages?.get(id.x+'/'+id.y)}
  prepare(){
    if(this.pending)return
    const request=this.pending=new AbortController()
    const load=async(url:string)=>{
      try{
        const bytes=await readPacked(url,request.signal,460_000)
        return JSON.parse(new TextDecoder().decode(bytes))
      }catch{return {}}
    }
    void Promise.all([load(coast),load(villages)]).then(([base,roofs])=>{
      if(request.signal.aborted)return
      this.pages=nauticalSheets(base,roofs)
      this.revision++
    }).catch(()=>{})
  }
  clear(){
    this.pending?.abort()
    if(this.pages)this.revision++
    this.pages=this.pending=undefined
  }
}
