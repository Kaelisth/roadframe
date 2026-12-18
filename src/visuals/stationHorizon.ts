import type { IUniform } from 'three'
import { LocalFrame } from '../core/geo'
import { Grade } from '../map/grade'
import { readPacked } from '../map/archive'
import { skylineBatch, type Block } from './borough'
import canopy from '../data/city/harajuku.bin?url&inline'
import source from '../data/city/shibuya-skyline.bin?url'

/** A much lighter cut of the same public PLATEAU mesh. No photo charts,
 * interiors or shop fixtures are needed at a distance of 400+ metres. */
export async function stationHorizon(uniforms:Record<string,IUniform>,abort:AbortSignal) {
  const bytes=await readPacked(source,abort,2_000_000)
  if(!abort.aborted)return wardSkyline(bytes,uniforms,abort)
}

export async function wardSkyline(source:ArrayBuffer,uniforms:Record<string,IUniform>,abort:AbortSignal){
  const header=new DataView(source)
  if(header.getUint32(0)!==0x53425931)throw Error('Unknown valley survey')
  const count=header.getUint32(4,true),points=header.getUint32(8,true),faces=header.getUint32(12,true)
  if(!count||!points||!faces||count>10_000||points>185_000||faces>310_000)throw Error('Invalid district size')
  const grade=Grade.at(new LocalFrame(),true)!
  const tree=atob(canopy.slice(canopy.indexOf(',')+1)),groups=tree.length/6
  if(!Number.isInteger(groups)||groups>12_000)throw Error('Invalid forest sample')
  const attributes=new Int16Array((points+8*groups)*6),indices=new Uint32Array((faces+12*groups)*3)
  const runs:Block[]=[]
  const words=new Uint16Array(source),signed=new Int16Array(source)
  let p=8,base=0,cursor=0,start=performance.now()
  for(let i=0;i<count;i++){
    if(abort.aborted)return
    const cx=signed[p++],cz=signed[p++],n=words[p++],tris=words[p++],height=words[p++],flags=words[p++]
    if(!n||!tris||!height||p+3*n>words.length||base+n>points||cursor+3*tris>faces*3)
      throw Error('Incomplete station district')
    const x=cx/8,z=cz/8,datum=Math.round(grade.elevation(x,z)*8)
    let dx=0,dz=0
    for(let j=0;j<n;j++){
      const k=(base+j)*6,y=signed[p+j+n]
      const a=signed[p+j],b=signed[p+j+2*n]
      dx=Math.max(dx,Math.abs(a));dz=Math.max(dz,Math.abs(b))
      attributes[k]=cx+a
      // A sunken skirt prevents light leaks on the downhill side. The
      // upper envelope, including all sloping roofs, stays level.
      attributes[k+1]=datum+y-(y<3?51:0)
      attributes[k+2]=cz+b
      attributes[k+3]=height
      attributes[k+4]=flags>>12
      attributes[k+5]=flags&4095
    }
    p+=n*3
    const block=n<=256?new Uint8Array(source,p*2,tris*3):new Uint16Array(source,p*2,tris*3)
    p+=Math.ceil(block.byteLength/2)
    const first=cursor
    for(let j=0;j<block.length;j++){
      if(block[j]>=n)throw Error('Broken tower index')
      indices[cursor++]=base+block[j]
    }
    base+=n
    const y=height/16
    runs.push({x,z,dx:dx/8,dz:dz/8,y:y+datum/8,start:first,end:cursor,radius:Math.hypot(dx/8,dz/8,y+7)})
    if((i&127)===127 && performance.now()-start>3){
      await new Promise<void>(resume=>setTimeout(resume,0))
      start=performance.now()
    }
  }
  if(p!==words.length||base!==points||cursor!==faces*3)throw Error('Truncated skyline')
  if(abort.aborted)return
  appendGroves(tree,grade,attributes,indices,runs,base,cursor)
  return skylineBatch(attributes,indices,runs,uniforms,'Shibuya')
}

/** The aerial survey measures forest cover, not individual trunks. Each
 * six-byte sample reconstructs an irregular mound with a sunlit crown.
 * Bins of 88 metres share a visibility check and an index run. */
function appendGroves(raw:string,grade:Grade,attributes:Int16Array,indices:Uint32Array,
    blocks:Block[],base:number,first:number){
  const byte=(i:number)=>raw.charCodeAt(i)
  const coordinate=(i:number)=>((byte(i)|byte(i+1)<<8)<<16>>16)*.25
  let a=NaN,b=NaN,group:Block
  for(let p=0;p<raw.length;p+=6){
    const x=coordinate(p),z=coordinate(p+2),r=byte(p+4)/8,h=byte(p+5)/8
    const i=Math.floor(x/88),j=Math.floor(z/88)
    if(i!==a||j!==b){
      a=i;b=j
      group={x:i*88+44,z:j*88+44,dx:63,dz:63,y:grade.elevation(x,z)+9,
        start:first,end:first,radius:96,trees:true}
      blocks.push(group)
    }
    const y=grade.elevation(x,z),seed=Math.floor(Math.abs(137*x+119*z))%4096
    let q=6*base
    const point=(dx:number,dy:number,dz:number)=>{
      attributes[q++]=Math.round(8*(x+dx))
      attributes[q++]=Math.round(8*(y+dy))
      attributes[q++]=Math.round(8*(z+dz))
      attributes[q++]=Math.round(h*8)
      attributes[q++]=5
      attributes[q++]=seed
    }
    const phase=seed*.00238
    point(.19*r*Math.cos(phase),h,.19*r*Math.sin(phase))
    point(0,-4,0)
    for(let t=0;t<6;t++){
      const k=base+2+t,l=base+2+(t+1)%6
      const angle=phase+Math.PI/3*t
      const size=r*(.95+.101*Math.sin(phase*7+2.3*t))
      point(Math.cos(angle)*size,h*(.58+.129*Math.sin(phase*3+t*2.55)),Math.sin(angle)*size)
      indices[first++]=base;indices[first++]=l;indices[first++]=k
      indices[first++]=base+1;indices[first++]=k;indices[first++]=l
    }
    base+=8
    group!.end=first
  }
}
