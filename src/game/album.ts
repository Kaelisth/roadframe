import type { LightingPreset, WeatherKind } from '../visuals/atmosphere'
import type { VehicleModel } from '../vehicle/garage'
import type { Finish } from '../vehicle/coupe'

export const albumCapacity=24
export const albumSpace=64*1024*1024
export interface ShotInfo {
  place:string; model:VehicleModel; finish:Finish; light:LightingPreset; weather:WeatherKind
  wet:boolean; stars:number; width:number; height:number; created:number
}
export interface Slide extends ShotInfo {id:string; thumb:Blob; bytes:number}
export type SaveResult='kept'|'session'|'full'|'unavailable'

const tooMany=(rows:Slide[],extra:number)=>rows.length>=albumCapacity ||
  rows.reduce((n,s)=>n+s.bytes,extra)>albumSpace
const newestFirst=(a:Slide,b:Slide)=>b.created-a.created
const meta='previews'
const full='prints'

/** Opt-in, origin-local album. The gallery reads only small JPEGs. The PNG
 * never has to be decoded to list, count or delete photos. No LRU eviction:
 * refuse the next print on overflow and let the photographer choose. */
export class Album {
  private opening?:Promise<IDBDatabase|undefined>
  private readonly temporary=new Map<string,{slide:Slide;png:Blob}>()
  private closed=false
  private db?:IDBDatabase
  private closeOpen?:()=>void
  constructor(private readonly factory=()=>globalThis.indexedDB) {}
  get volatile() {return !this.db}
  dispose() {
    this.closed=true
    this.closeOpen?.()
    this.db?.close()
    this.db=undefined
    this.temporary.clear()
  }
  private open() {
    if(this.closed)return Promise.resolve(undefined)
    return this.opening??=new Promise<IDBDatabase|undefined>(resolve=>{
      let finished=false
      const done=(db?:IDBDatabase)=>{
        if(finished || this.closed) {db?.close();db=undefined}
        if(finished)return
        finished=true
        clearTimeout(timer)
        this.closeOpen=undefined
        this.db=db
        if(db) db.onversionchange=()=>{db.close();this.db=undefined;this.opening=undefined}
        resolve(db)
      }
      this.closeOpen=()=>done()
      const timer=setTimeout(this.closeOpen,3000)
      try {
        const op=this.factory().open('roadframe.album',1)
        op.onupgradeneeded=()=>{
          op.result.createObjectStore(meta,{keyPath:'id'})
          op.result.createObjectStore(full)
        }
        op.onblocked=op.onerror=()=>done()
        op.onsuccess=()=>done(op.result)
      } catch {done()}
    })
  }
  private async get<T>(store:string,id:string|undefined,backup:()=>T) {
    const db=await this.open()
    if(!db)return backup()
    return new Promise<T>((resolve,reject)=>{
      const tx=db.transaction(store)
      const table=tx.objectStore(store)
      const read=id===undefined?table.getAll():table.get(id)
      tx.oncomplete=()=>resolve(read.result)
      tx.onabort=()=>reject(new Error('Album unavailable'))
    })
  }
  async list() {
    const rows=await this.get<Slide[]>(meta,undefined,()=>Array.from(this.temporary.values(),v=>v.slide))
    return rows.filter(r=>r && typeof r.id==='string' && r.thumb instanceof Blob &&
      r.thumb.type==='image/jpeg' && Number.isFinite(r.created)).sort(newestFirst)
  }
  async print(id:string) {
    const png=await this.get<Blob|undefined>(full,id,()=>this.temporary.get(id)?.png)
    if(png instanceof Blob && png.type==='image/png')return png
  }
  async keep(info:ShotInfo,thumb:Blob,png:Blob):Promise<SaveResult> {
    if(thumb.type!=='image/jpeg'||png.type!=='image/png'||!png.size||!thumb.size)return 'unavailable'
    const db=await this.open()
    if(this.closed)return 'unavailable'
    const id=info.created.toString(36)+'-'+Math.random().toString(36).slice(2,12)
    // Only copy the public fields. In particular never persist a HudState,
    // request URLs, provider keys, radio information or a raw vehicle pose.
    const {place,model,finish,light,weather,wet,stars,width,height,created}=info
    const bytes=thumb.size+png.size
    const slide:Slide={id,place,model,finish,light,weather,wet,stars,width,height,created,thumb,bytes}
    if(!db) {
      const rows=Array.from(this.temporary.values(),v=>v.slide)
      if(tooMany(rows,bytes))return 'full'
      this.temporary.set(id,{slide,png})
      return 'session'
    }
    // Count and insert inside a single transaction, including across tabs.
    return new Promise<SaveResult>((resolve)=>{
      const tx=db.transaction([meta,full],'readwrite')
      const table=tx.objectStore(meta)
      const read=table.getAll()
      let status:SaveResult='unavailable'
      read.onsuccess=()=>{
        try {
          if(tooMany(read.result,bytes)){status='full';return}
          table.add(slide)
          tx.objectStore(full).add(png,id)
          status='kept'
        } catch {tx.abort()}
      }
      tx.oncomplete=()=>resolve(status)
      tx.onabort=()=>resolve(tx.error?.name==='QuotaExceededError'?'full':'unavailable')
    }).catch(()=>'unavailable' as const)
  }
  async remove(id:string) {
    const db=await this.open()
    if(this.closed)return false
    if(!db)return this.temporary.delete(id)
    return new Promise<boolean>(resolve=>{
      const tx=db.transaction([meta,full],'readwrite')
      tx.objectStore(meta).delete(id)
      tx.objectStore(full).delete(id)
      tx.onabort=()=>resolve(false)
      tx.oncomplete=()=>resolve(true)
    }).catch(()=>false)
  }
}
