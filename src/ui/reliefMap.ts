import type { Grade } from '../map/grade'
import type { Relief } from '../map/terrainDecode'
import { datum } from '../game/roadbook'

const side=769,mid=384
const clamp=(a:number)=>Math.max(0,Math.min(1,a))

/** Cached highland chart, lit from the north-west. Use both grids to extend
 * the background beyond the stream window without loading any extra tile. */
export function reliefPixels(survey:Relief) {
  const {floor,range,id}=survey,base=datum[id]
  const step=id==='monument'?16:id==='furka'?12:8
  const outer=step/(id==='monument'?128:96)
  const heights=new Float32Array(side*side)
  const pixels=new Uint8ClampedArray(side*side*4)
  const interval=id==='monument'?30:id==='bixby'?40:50
  for(let j=-mid;j<=mid;j++)for(let i=-mid;i<=mid;i++){
    const r=Math.max(Math.abs(i),Math.abs(j))
    let y=r>256?0:floor[(j+256)*513+i+256]
    if(r>236){
      const x=i*outer+88,z=j*outer+88,a=Math.floor(x),b=Math.floor(z),u=x-a,v=z-b,k=b*177+a
      const far=(range[k]*(1-u)+range[k+1]*u)*(1-v)+(range[k+177]*(1-u)+range[k+178]*u)*v
      y+=(far-y)*clamp((r-236)/20)
    }
    heights[(j+mid)*side+i+mid]=y
  }
  for(let j=1;j<side-1;j++)for(let i=1;i<side-1;i++){
    const k=j*side+i,m=4*k,y=heights[k]
    const a=(heights[k+1]-heights[k-1])/(2*step),b=(heights[k+side]-heights[k-side])/(2*step)
    const slope=Math.sqrt(a*a+b*b)
    const dot=(.51+a*.54+b*.67)/Math.sqrt(1+slope*slope)
    const light=clamp(dot*.81+.26)
    const lines=(y+base)/interval,closest=Math.round(lines)
    const dist=Math.abs(lines-closest)*interval
    const line=clamp(1-dist/Math.max(.12,step*slope*.89))*clamp(slope*14)*(closest%5===0?1:.51)
    const peak=clamp(y/(id==='monument'?275:680)+.35)
    const coast=id==='bixby' && y<-.5
    pixels[m]=coast?13:6+light*34+line*38+peak*19
    pixels[m+1]=coast?42:20+light*56+line*47+peak*19
    pixels[m+2]=coast?64:32+light*60+line*48+peak*17
    pixels[m+3]=255*clamp((mid-Math.max(Math.abs(i-mid),Math.abs(j-mid)))/86)
  }
  return pixels
}

export class ReliefMap {
  private survey?:Relief
  private tile?:HTMLCanvasElement
  draw(ctx:CanvasRenderingContext2D,grade:Grade) {
    const data=grade.relief
    if(!data)return
    if(this.survey!==data || !this.tile){
      this.clear()
      const c=this.tile=document.createElement('canvas')
      c.width=c.height=side
      const g=c.getContext('2d')!,r=g.createImageData(side,side)
      r.data.set(reliefPixels(data))
      g.putImageData(r,0,0)
      this.survey=data
    }
    const w=side*grade.step,dx=(grade.lowX+grade.highX-w)*.5,dz=(grade.lowZ+grade.highZ-w)*.5
    ctx.drawImage(this.tile,dx,dz,w,w)
  }
  clear(){
    if(this.tile)this.tile.width=this.tile.height=0
    this.tile=this.survey=undefined
  }
}
