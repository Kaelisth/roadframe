export type WildId='bixby'|'iroha'
type Inset={x:number;z:number;width:number;height:number;levels:Int16Array}
export type Relief={
  id:WildId; road:Float32Array; floor:Float32Array
  clearance:Uint8Array; range:Float32Array; inset?:Inset
}
const cells=513*513,far=177*177
const minimum=cells*5+far*2

/** Georeferenced arrays, decoded once when entering the district. Decimetre
 * street archives and colour textures are not involved in height sampling. */
export function decodeRelief(id:WildId,buffer:ArrayBuffer):Relief {
  const length=minimum+(id==='bixby'?0:8+2*1184*576)
  if(buffer.byteLength!==length)throw Error('Invalid terrain length')
  const view=new DataView(buffer)
  let k=0
  function rows(n:number,unit:number){
    const values=new Float32Array(n*n)
    let h=0
    for(let i=0;i<n*n;i++){
      if(i%n===0)h=0
      h+=view.getInt16(k,true)
      k+=2
      values[i]=h*unit
      if(Math.abs(values[i])>4096)throw Error('Invalid terrain height')
    }
    return values
  }
  const road=rows(513,1/16)
  const floor=id==='bixby'?road.slice():road
  for(let i=0;i<cells;i++){
    floor[i]+=view.getInt16(k,true)/16
    k+=2
  }
  // Isolate the byte range so a worker message never retains the entire
  // decompression buffer, including unrelated distant-scenery data.
  const clearance=new Uint8Array(buffer.slice(k,k+cells))
  k+=cells
  const range=rows(177,.5)
  let inset:Inset|undefined
  if (id==='iroha'){
    const x=view.getInt16(k,true),z=view.getInt16(k+2,true)
    const width=view.getUint16(k+4,true),height=view.getUint16(k+6,true)
    if(x!==-176 || z!==-320 || width!==1184 || height!==576)throw Error('Invalid switchback inset')
    k+=8
    const levels=new Int16Array(width*height)
    for(let j=0;j<levels.length;j++,k+=2)levels[j]=view.getInt16(k,true)
    inset={x,z,width,height,levels}
  }
  return {id,road,floor,clearance,range,inset}
}
