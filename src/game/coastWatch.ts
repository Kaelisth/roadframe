export const coastWatchKey='roadframe.coastwatch.v1'
export type WatchStorage=Pick<Storage,'getItem'|'setItem'>
export class CoastWatch {
  private mask=0
  constructor(private store?:WatchStorage){
    this.mask=this.read()
  }
  private read(){
    try{
      const stored=Number(this.store?.getItem(coastWatchKey))
      if(Number.isInteger(stored)&&stored>=0&&stored<=7)return stored
    }catch{ /* The current drive still counts. */ }
    return 0
  }
  seen(index:number){return !!(this.mask&(1<<index))}
  get complete(){return this.mask===7}
  get count(){return Number(this.seen(0))+Number(this.seen(1))+Number(this.seen(2))}
  record(index:number){
    if(!Number.isInteger(index)||index<0||index>2||this.seen(index))return false
    this.mask|=this.read()|(1<<index)
    try{this.store?.setItem(coastWatchKey,String(this.mask))}catch{ /* memory only */ }
    return true
  }
}
