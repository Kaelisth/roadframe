import WorkerFactory from '../../workers/harbourWorker.ts?worker&inline'
import { make,unpack,type Job,type Part,type Answer,type Assembly } from './fabrication'
import { readPacked } from '../../map/archive'

type Ticket={job:Job;resolve:(value:Assembly)=>void;reject:()=>void}

/** One short-lived worker for the five independent parts. Terminate on
 * the last decode, not only when leaving the city. A short CSP failure
 * or worker error can replay the retained inputs on the main thread. */
export class Paddock {
  private fetches=new AbortController()
  private worker?:Worker
  private queue=new Map<Part,Ticket>()
  private timer?:number
  constructor(){
    try{
      const worker=this.worker=new WorkerFactory()
      worker.onmessage=({data:{part,value}}:MessageEvent<Answer>)=>{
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
  private fallback(item:Ticket){
    try{item.resolve(unpack(make(item.job)))}
    catch{item.reject()}
  }
  private replay(){
    this.stop()
    for(const item of this.queue.values())this.fallback(item)
    this.queue.clear()
  }
  async build(part:Part,url?:string){
    const signal=this.fetches.signal
    const bytes=url?await readPacked(url,signal):undefined
    if(signal.aborted)throw signal.reason
    return new Promise<Assembly>((resolve,reject)=>{
      const item:Ticket={resolve,reject,job:{part,bytes}}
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
