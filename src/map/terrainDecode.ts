export type WildId='bixby'|'iroha'|'monument'|'furka'|'fuji'
export type HeadlandMesh={vertices:Float32Array;indices:Uint16Array|Uint32Array}
type Inset={x:number;z:number;width:number;height:number;levels:Int16Array;pages?:Uint16Array}
export type Relief={
  id:WildId; road:Float32Array; floor:Float32Array
  clearance:Uint8Array; range:Float32Array; ecology:Uint8Array; inset?:Inset; coast?:HeadlandMesh; mesas?:HeadlandMesh;alps?:HeadlandMesh; volcano?:HeadlandMesh; lakeshore?:Uint8Array
}
const cells=513*513,far=177*177
export const FIELD_SIZE=768
const pixels=FIELD_SIZE**2
const minimum=cells*5+far*2+2*pixels

/** Nonlinear spacing preserves the road verge while covering a 12 km
 * square. Coordinates are in the survey frame, not the rebased scene. */
export function vegetationAt(data:Relief,x:number,z:number) {
  const pick=(p:number)=>Math.min(FIELD_SIZE-1,Math.max(0,Math.floor((Math.asinh(p/480)/6.48+.5)*FIELD_SIZE)))
  return data.ecology[(pick(x)+pick(z)*FIELD_SIZE)*4]/255
}

/** Georeferenced arrays, decoded once when entering the district. Decimetre
 * street archives and colour textures are not involved in height sampling. */
export function decodeRelief(id:WildId,buffer:ArrayBuffer):Relief {
  if(buffer.byteLength<minimum+8)throw Error('Invalid terrain length')
  const view=new DataView(buffer)
  const mesh=id!=='iroha',desert=id==='monument',alpine=id==='furka',lake=id==='fuji'
  const n=mesh?view.getUint32(minimum,true):0
  const faces=mesh?view.getUint32(minimum+4,true):0
  const length=minimum+8+(mesh?6*(n+faces):2*1184*576)
  const invalid=lake?buffer.byteLength!==length+4*1024**2||n>170000||faces>340000:
    alpine?buffer.byteLength<length+4||n>145000||faces>290000:
    buffer.byteLength!==length||n>65535||faces>131072
  if(invalid || (mesh && (n<256||faces<256)))throw Error('Invalid terrain length')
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
  const floor=id==='bixby'||lake?road.slice():road
  for(let i=0;i<cells;i++){
    floor[i]+=view.getInt16(k,true)/16
    k+=2
  }
  // Isolate the byte range so a worker message never retains the entire
  // decompression buffer, including unrelated distant-scenery data.
  const clearance=new Uint8Array(buffer.slice(k,k+cells))
  k+=cells
  const range=rows(177,.5)
  // RG carries measured greenness and local tone. BA is the fraction
  // of sun visible over the terrain at noon and at sunset respectively.
  const ecology=new Uint8Array(4*pixels)
  const bytes=new Uint8Array(buffer,k,2*pixels)
  for(let i=0;i<pixels;i++){
    const a=bytes[i],b=bytes[i+pixels]
    ecology[4*i]=(a&63)*255/63+.5
    ecology[4*i+1]=(b&63)*255/63+.5
    ecology[4*i+2]=(a>>>6)*85
    ecology[4*i+3]=(b>>>6)*85
  }
  k+=2*pixels
  let inset:Inset|undefined,coast:HeadlandMesh|undefined
  if(mesh){
    k+=8
    const vertices=new Float32Array(n*3),indices=alpine||lake?new Uint32Array(faces*3):new Uint16Array(faces*3)
    for(const axis of [0,2,1]){
      let value=0
      for(let i=0;i<n;i++,k+=2){
        value+=view.getInt16(k,true)
        if(alpine || lake || (desert && axis!==1))value=(value<<16)>>16
        if(Math.abs(value)>(axis===1?32767:lake?27900:desert||alpine?20480:2048))throw Error('Invalid relief vertex')
        const height=lake && value>16384 ? (value-8192)/8 : value/(alpine||lake?16:32)
        vertices[i*3+axis]=axis===1?height:value
      }
    }
    let a=0
    for(let i=0;i<faces;i++,k+=2){
      a+=view.getUint16(k,true)
      const b=a+view.getUint16(k+2*faces,true),c=a+view.getUint16(k+4*faces,true)
      if(b>=n||c>=n||a===b||a===c||b===c)throw Error('Invalid cliff triangle')
      indices[3*i]=a
      indices[3*i+1]=b
      indices[3*i+2]=c
    }
    coast={vertices,indices}
    if(alpine)inset=unpackVerges(view,length)
  }else{
    const x=view.getInt16(k,true),z=view.getInt16(k+2,true)
    const width=view.getUint16(k+4,true),height=view.getUint16(k+6,true)
    if(x!==-176 || z!==-320 || width!==1184 || height!==576)throw Error('Invalid switchback inset')
    k+=8
    const levels=new Int16Array(width*height)
    for(let j=0;j<levels.length;j++,k+=2)levels[j]=view.getInt16(k,true)
    inset={x,z,width,height,levels}
  }
  let lakeshore:Uint8Array|undefined
  if(lake){
    // The summit snow and three valley fields have different cartographic
    // extents. Interleave them into one GPU sampler without a second copy.
    const n=1024**2,source=new Uint8Array(buffer,length,n*4)
    lakeshore=new Uint8Array(n*4)
    for(let i=0;i<n;i++){
      lakeshore[i*4]=source[i]
      lakeshore[i*4+1]=source[n+i]
      lakeshore[i*4+2]=source[2*n+i]
      lakeshore[i*4+3]=source[3*n+i]
    }
  }
  return {id,road,floor,clearance,range,ecology,inset,coast:desert||alpine||lake?undefined:coast,
    volcano:lake?coast:undefined,lakeshore,
    mesas:desert?coast:undefined,alps:alpine?coast:undefined}
}

// A dense 2049² height grid would cost 8 MiB per worker despite 98% of
// the cells having no road. A 16×16 page can be addressed in constant
// time. Missing values fall through to the coarse 12 m grid.
const pageSide=129
const pageKey=(i:number,j:number)=>(i>>4)+(j>>4)*pageSide
export function vergeIndex(pages:Uint16Array,i:number,j:number) {
  return (pages[pageKey(i,j)]<<8)+(i&15)+((j&15)<<4)
}
function unpackVerges(view:DataView,k:number):Inset {
  const pages=new Uint16Array(pageSide*pageSide)
  const spans=view.getUint32(k,true)
  if(!spans||spans>16384)throw Error('Invalid verge index')
  const side=2049
  let write=0
  let levels:Int16Array|undefined
  for(let pass=0;pass<2;pass++) {
    let cursor=k+4,last=0
    for(let i=0;i<spans;i++){
      const offset=view.getUint32(cursor,true),count=view.getUint16(cursor+4,true)
      cursor+=6
      if(!count||offset<last||offset+count>side*side)throw Error('Invalid verge extent')
      last=offset+count
      for(let p=offset;p<last;p++,cursor+=2){
        const x=p%side,z=(p/side)|0
        if(!levels) {
          const cell=pageKey(x,z)
          if(!pages[cell])pages[cell]=++write
        }else levels[vergeIndex(pages,x,z)]=view.getInt16(cursor,true)
      }
    }
    if(cursor!==view.byteLength)throw Error('Invalid verge data')
    if(!levels)levels=new Int16Array((write+1)*256).fill(-32768)
  }
  return {x:-1024,z:-1024,width:side,height:side,levels:levels!,pages}
}
