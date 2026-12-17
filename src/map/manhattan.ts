
import { readPacked } from './archive'
import type { TileId } from './types'
import downtown from '../data/city/downtown.bin?url'
import midtown from '../data/city/midtown.bin?url'

const key=(x:number,y:number)=>y*32768+x
export function districtOf({x,y,z}:TileId){
  if(z!==15)return
  if(y>=12313&&y<=12315&&x>=9648&&x<=9650)return 'midtown'
  if(y>=12319&&y<=12321&&x>=9646&&x<=9649)return 'downtown'
}

/** Ranges within one decompressed survey, indexed by the original OSM
 * child tile. Only the requested section is copied into worker ownership. */
export function blocksOf(buffer:ArrayBuffer) {
  const view=new DataView(buffer)
  if(view.getUint32(0,false)!==0x4e594331)throw Error('Unknown building survey')
  const packets=new Map<number,Uint8Array<ArrayBuffer>>()
  let cursor=4
  while(cursor<buffer.byteLength) {
    const id=key(view.getUint16(cursor,true),view.getUint16(cursor+2,true))
    const length=view.getUint32(cursor+4,true)
    cursor+=8
    if(length<2||cursor+length>buffer.byteLength||packets.has(id))throw Error('Damaged building index')
    packets.set(id,new Uint8Array(buffer,cursor,length))
    cursor+=length
  }
  return packets
}

export class Manhattan {
  private request?:{area:string;ctrl:AbortController;pending:Promise<ReturnType<typeof blocksOf>|undefined>}
  async district(area:'midtown'|'downtown') {
    if(!this.request||this.request.area!==area){
      this.clear()
      const ctrl=new AbortController()
      const pending=readPacked(area==='midtown'?midtown:downtown,ctrl.signal,3_600_000)
        .then(blocksOf).catch(()=>undefined)
      this.request={area,ctrl,pending}
    }
    const request=this.request
    const blocks=await request.pending
    if(!request.ctrl.signal.aborted)return blocks
  }
  async get(tile:TileId){
    const area=districtOf(tile)
    if(!area)return
    const block=(await this.district(area))?.get(key(tile.x,tile.y))
    if(block)return block.slice().buffer
  }
  clear(){
    this.request?.ctrl.abort()
    this.request=undefined
  }
}
