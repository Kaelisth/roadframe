import { Sheets } from '../harbour/fabric'

/** Flat and steep elements share the same 1/32 m, 1/64 m survey grid
 * as the terrain. Keep the four finishes at different depths at crossings.
 * No vertex of the playable FV64 ribbon is touched. */
export function paving(bytes:ArrayBuffer) {
  const cells=new Sheets(10400)
  const palette=[0x595954,0x73706a,0xa79d8b,0x656464]
  const heights=[.058,.037,.021,.049]
  const data=new DataView(bytes)
  let at=0
  function read(){at+=4;return data.getUint32(at-4,true)}
  for(let group=0;group<4;group++){
    const n=read(),tri=read()
    if(!n||!tri||(at+12*(n+tri)>bytes.byteLength))throw Error('Invalid paved area')
    const start=cells.vertices
    const coords=new Int32Array(bytes,at,3*n)
    let x=0,z=0,y=0
    at+=12*n
    for(let j=0;j<n;j++){
      x+=coords[j];z+=coords[n+j];y+=coords[n*2+j]
      cells.point([x/32,y/64+heights[group],z/32],[0,1,0],palette[group],x/32,z/32,15,group)
    }
    for(let j=0;j<tri*3;j++){
      const k=read()
      if(k>=n)throw Error('Invalid paved triangle')
      cells.index(start+k)
    }
  }
  if(at!==bytes.byteLength)throw Error('Invalid paving archive')
  return cells.geometry()
}
