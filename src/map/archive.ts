import { LocalFrame } from '../core/geo'
import { DEPARTURES } from '../core/cities'
import type { SourceMode, TileId } from './types'

const files=import.meta.glob<string>('../data/atlas/*.bin',{query:'?url',import:'default',eager:true})

export function hasDistrict(city:string) {return city==='atlantic'||!!files['../data/atlas/'+city+'.bin']}
export function preferArchive(city:string,mode:SourceMode) {
  return mode!=='mock' && hasDistrict(city)
}

/** Golden Gate's north anchorage lies outside the initial 3x3. Keep a
 * further pair of rows in the file, independent of the streaming window. */
export function firstRow(city:string) { return city==='san-francisco'?-5:city==='gate'?-3:city==='brooklyn'||city==='monaco'?-2:-1 }

export function lastColumn(city:string) { return city==='san-francisco'?9:city==='brooklyn'||city==='monaco'?2:atlasRadius(city) }

/** Keep more offline road coverage for longer routes and the desert sprint.
 * The renderer still holds only the nine immediate tiles. */
export function atlasRadius(city:string) { return city==='monument'||city==='furka'?4:city==='tokyo'||city==='bixby'||city==='iroha'||city==='fuji'||city==='san-francisco'?2:1 }

function key(x:number,y:number) {return (y<<14)+x}

/** One small independently licensed OSM extract, not a cache of arbitrary
 * player locations. Its compressed bytes belong to the app, never an API key. */
export function unpackDistrict(buffer:ArrayBuffer) {
  const dv=new DataView(buffer), parents=new Map<number,Uint8Array>()
  let at=0
  while (at<buffer.byteLength) {
    if (at+8>dv.byteLength || parents.size>=25) throw Error('Invalid district header')
    const x=dv.getUint16(at,true), y=dv.getUint16(at+2,true)
    const n=dv.getUint32(at+4,true)
    at+=8
    if (!n || n>6_000_000 || n>dv.byteLength-at || x>=16384 || y>=16384 || parents.has(key(x,y)))
      throw Error('Invalid district entry')
    parents.set(key(x,y),new Uint8Array(buffer,at,n))
    at+=n
  }
  return parents
}

/** Network inactivity is different from time spent compiling shaders,
 * decoding a local survey or resuming a background tab. Finish reading
 * the bounded, compressed body before starting the untimed CPU work.
 * A single interrupted transfer may be recovered from HTTP / PWA cache. */
async function download(url:string,signal:AbortSignal,limit:number){
  await Promise.resolve()
  for(let attempt=0; ;attempt++){
    if(signal.aborted)throw signal.reason
    const request=new AbortController()
    const cancel=()=>request.abort()
    signal.addEventListener('abort',cancel,{once:true})
    const arm=()=>setTimeout(cancel,attempt?11500:6700)
    let timer=arm()
    try{
      const response=await fetch(url,{signal:request.signal})
      if(!response.ok||!response.body)throw Error('Missing street data')
      const reader=response.body.getReader(),chunks:Uint8Array<ArrayBuffer>[]=[]
      let size=0
      for(;;){
        const {value,done}=await reader.read()
        if(signal.aborted)throw signal.reason
        if(done)break
        size+=value.byteLength
        if(size>limit+65536){
          await reader.cancel()
          throw Error('Invalid compressed district size')
        }
        chunks.push(value)
        clearTimeout(timer)
        timer=arm()
      }
      return new Blob(chunks).stream()
    }catch(e){
      if(signal.aborted||!request.signal.aborted||attempt)throw e
    }finally{
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
    }
  }
}

export async function readPacked(url:string,signal:AbortSignal,limit=12_000_000) {
  if (signal.aborted) throw signal.reason
  let stream:ReadableStream<Uint8Array<ArrayBuffer>>
  if (url.startsWith('data:') && url.includes(';base64,')) {
    // A bundled map is already in memory. It needs neither a request nor
    // a network deadline when a slow device is compiling its first frame.
    const bytes=atob(url.slice(url.indexOf(',')+1))
    const raw=new Uint8Array(bytes.length)
    for (let i=0;i<bytes.length;i++) raw[i]=bytes.charCodeAt(i)
    stream=new Blob([raw]).stream()
  } else {
    stream=await download(url,signal,limit)
  }
  const reader=stream.pipeThrough(new DecompressionStream('gzip')).getReader()
  const chunks:Uint8Array[]=[]
  let size=0
  for (;;) {
    const {value,done}=await reader.read()
    if (done) break
    size+=value.byteLength
    if (signal.aborted || size>limit) { await reader.cancel();throw Error('Invalid district size') }
    chunks.push(value)
  }
  const bytes=new Uint8Array(size)
  let at=0
  for (const chunk of chunks) { bytes.set(chunk,at); at+=chunk.length }
  return bytes.buffer
}

export async function readAtlas(url:string,signal:AbortSignal) {
  return unpackDistrict(await readPacked(url,signal))
}

export class DistrictArchive {
  private file?: {id:string; ctrl:AbortController; promise:Promise<Map<number,Uint8Array>|undefined>}
  async get(city:string,id:TileId) {
    if (city==='atlantic' || !hasDistrict(city) || id.z!==15 || typeof DecompressionStream==='undefined') return
    const departure=DEPARTURES.find(d=>d.id===city)
    if (!departure) return
    const center=new LocalFrame(departure.lon,departure.lat).tileAt(0,0)
    const r=atlasRadius(city)
    if (center.x-id.x>r || id.x-center.x>lastColumn(city) || id.y-center.y<Math.min(-r,firstRow(city)) || id.y-center.y>r) return
    if (!this.file || this.file.id!==city) {
      this.clear()
      const ctrl=new AbortController()
      const url=files['../data/atlas/'+city+'.bin']
      this.file={id:city,ctrl,promise:readAtlas(url,ctrl.signal)
        .catch(()=>undefined)}
    }
    const sourceId={z:14,x:id.x>>1,y:id.y>>1}
    const bytes=(await this.file.promise)?.get(key(sourceId.x,sourceId.y))
    if (bytes) return {sourceId,bytes:bytes.slice().buffer}
  }
  clear() {this.file?.ctrl.abort();this.file=undefined}
}
