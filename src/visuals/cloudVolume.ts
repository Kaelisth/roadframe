import {
  Data3DTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGFormat, Vector2, Vector3,
} from 'three'
import { readPacked } from '../map/archive'
import url from '../data/sky/cumulus.bin?url'

const width=160,height=32
export const weatherSize=10900
type Eye={x:number;y:number;z:number}
type Reader=(url:string,signal:AbortSignal,cap:number)=>Promise<ArrayBuffer>

/** Two-channel liquid density and upper-hemisphere access in a periodic
 * volume, no RGB sky photographs. The small binary is requested only on
 * High. Keep decoded bytes across quality changes, never two GPU copies. */
export class CloudVolume{
  readonly uniforms={
    vapour:{value:null as Data3DTexture|null},skyEye:{value:new Vector3()},glide:{value:new Vector2()},
    massMix:{value:0},
  }
  private loader?:AbortController
  private bytes?:Uint8Array<ArrayBuffer>
  private failed=false
  private active=false
  private released=false
  private east=0
  private south=0
  constructor(private readonly read:Reader=readPacked){}
  private upload(){
    if(!this.active||!this.bytes||this.uniforms.vapour.value||this.released)return
    const map=new Data3DTexture(this.bytes,width,width,height)
    map.name='Maritime cumulus · water and optical depth'
    map.format=RGFormat
    map.unpackAlignment=1
    map.wrapS=map.wrapT=RepeatWrapping
    map.minFilter=LinearMipmapLinearFilter
    map.magFilter=LinearFilter
    map.generateMipmaps=true
    map.needsUpdate=true
    this.uniforms.vapour.value=map
  }
  private retire(){
    this.uniforms.massMix.value=0
    this.uniforms.vapour.value?.dispose()
    this.uniforms.vapour.value=null
  }
  update(active:boolean,dt:number){
    if(this.released)return
    const u=this.uniforms
    this.active=active
    if(!active){
      if(u.vapour.value)this.retire()
      return
    }
    if(this.bytes){
      this.upload()
      u.massMix.value=Math.min(1,u.massMix.value+Math.max(0,Math.min(.16,dt))*2.78)
      return
    }
    if(this.failed||this.loader||typeof DecompressionStream==='undefined')return
    const job=this.loader=new AbortController()
    const size=width*width*height*2
    void this.read(url,job.signal,size).then(body=>{
      if(this.released||job.signal.aborted)return
      if(body.byteLength!==size)throw Error('Invalid density volume')
      this.bytes=new Uint8Array(body)
      this.upload()
    }).catch(()=>{this.failed=true}).finally(()=>{this.loader=undefined})
  }
  /** Subtract the same local displacement used by the camera. Reduce in
   * double precision before sending any value to the GPU. */
  shift(x:number,z:number){
    this.east-=x;this.south-=z
  }
  reset(){this.east=this.south=0}
  observer(p:Eye){
    const period=(n:number)=>n/weatherSize-Math.floor(n/weatherSize)
    this.uniforms.glide.value.set((this.east+p.x)/weatherSize,(this.south+p.z)/weatherSize)
    this.uniforms.skyEye.value.set(period(this.east+p.x),period(this.south+p.z),Math.max(740,1830-p.y))
  }
  dispose(){
    this.released=true
    this.loader?.abort()
    this.bytes=undefined
    this.retire()
  }
}
