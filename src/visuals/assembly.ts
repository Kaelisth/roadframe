import { BufferAttribute,BufferGeometry,type TypedArray } from 'three'
import { partition,preparePages } from './pages'
import type { Crowd } from './harbour/spectators'
import type { Structure } from './structure'
import { readPacked } from '../map/archive'

export interface Job<P extends string> { part:P;bytes?:ArrayBuffer }
interface GeometryRecord {
  channels:{name:string;array:TypedArray;itemSize:number;normalized:boolean}[]
  partition:ReturnType<typeof partition>
}
interface Kit<G> {
  meshes:G[]
  components?:ReturnType<Structure['components']>
  trees?:Int16Array
  shore?:Uint8Array<ArrayBuffer>
  seats?:ReturnType<Crowd['seats']>
}
export type Assembly=Kit<BufferGeometry>
export type Packet=Kit<GeometryRecord>
export type Answer<P extends string>={part:P;value?:Packet}

/** Partition the indices in the worker. No scene references, DOM images
 * or three.js prototypes pass through the channel. Original small survey
 * buffers stay available if a browser disallows workers or a job fails. */
export function pack(g:BufferGeometry,size:number):GeometryRecord{
  const channels=Object.entries(g.attributes).map(([name,a])=>({
    name,array:a.array,itemSize:a.itemSize,normalized:a.normalized,
  }))
  return {channels,partition:partition(g,size)}
}
export function buffers(packet:Packet){
  const transfer=new Set<ArrayBuffer>()
  for(const {channels,partition:{grid,pages}} of packet.meshes){
    for(const a of channels)transfer.add(a.array.buffer as ArrayBuffer)
    transfer.add(grid.buffer)
    transfer.add(pages.buffer as ArrayBuffer)
  }
  if(packet.shore)transfer.add(packet.shore.buffer)
  if(packet.trees)transfer.add(packet.trees.buffer as ArrayBuffer)
  if(packet.components){
    for(const part of Object.values(packet.components)){
      transfer.add(part.matrix.buffer)
      transfer.add(part.color.buffer)
      transfer.add(part.finish.buffer)
    }
  }
  return [...transfer]
}

export function unpack(packet:Packet):Assembly {
  const meshes=packet.meshes.map(({channels,partition})=>{
    const geometry=new BufferGeometry()
    for(const a of channels)geometry.setAttribute(a.name,new BufferAttribute(a.array,a.itemSize,a.normalized))
    // The index starts in page order. It becomes a reusable, compact
    // list of visible triangles when the camera first visits this mesh.
    geometry.setIndex(new BufferAttribute(partition.pages.slice(),1))
    preparePages(geometry,partition)
    return geometry
  })
  return {...packet,meshes}
}

type Ticket<P extends string>={job:Job<P>;resolve:(value:Assembly)=>void;reject:()=>void}

/** One short-lived worker for independent survey parts. Terminate on
 * the last decode, not only when leaving the city. A short CSP failure
 * or worker error can replay the retained inputs on the main thread. */
export class AssemblyLine<P extends string> {
  private fetches=new AbortController()
  private worker?:Worker
  private queue=new Map<P,Ticket<P>>()
  private timer?:number
  constructor(launch:()=>Worker,private readonly make:(job:Job<P>)=>Packet){
    try{
      const worker=this.worker=launch()
      worker.onmessage=({data:{part,value}}:MessageEvent<Answer<P>>)=>{
        const item=this.queue.get(part)
        this.queue.delete(part)
        if(!item)return
        if(value)item.resolve(unpack(value))
        else item.reject()
      }
      worker.onerror=e=>{e.preventDefault();this.replay()}
      worker.onmessageerror=()=>this.replay()
      this.timer=window.setTimeout(()=>this.replay(),30000)
    }catch{this.replay()}
  }
  private stop(){
    clearTimeout(this.timer)
    this.worker?.terminate()
    this.worker=undefined
  }
  private fallback(item:Ticket<P>){
    try{item.resolve(unpack(this.make(item.job)))}
    catch{item.reject()}
  }
  private replay(){
    this.stop()
    for(const item of this.queue.values())this.fallback(item)
    this.queue.clear()
  }
  async build(part:P,url?:string){
    const signal=this.fetches.signal
    const bytes=url?await readPacked(url,signal):undefined
    if(signal.aborted)throw signal.reason
    return new Promise<Assembly>((resolve,reject)=>{
      const item:Ticket<P>={resolve,reject,job:{part,bytes}}
      if(!this.worker){this.fallback(item);return}
      this.queue.set(part,item)
      try{this.worker.postMessage(item.job)}
      catch{this.replay()}
    })
  }
  dispose(){
    this.stop()
    this.fetches.abort()
    for(const v of this.queue.values())v.reject()
    this.queue.clear()
  }
}
