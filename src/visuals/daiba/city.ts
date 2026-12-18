import { BufferAttribute,BufferGeometry } from 'three'

/** Keep the indexed roof, plant and setback faces as surveyed. Colour and
 * finish are per building. Normals come from the uncompressed view position
 * derivatives, so hard edges don't require three copies of every vertex. */
export function buildings(bytes:ArrayBuffer){
  const data=new DataView(bytes)
  if(data.getUint32(0)!==0x54594f31)throw Error('Unknown building model')
  const n=data.getUint32(4,true)
  let at=8,count=0,total=0
  for(let i=0;i<n;i++){
    const vertices=data.getUint16(at+8,true),faces=data.getUint16(at+10,true)
    count+=vertices;total+=3*faces
    at+=20+vertices*6+faces*(vertices>=256?6:3)
  }
  if(at!==data.byteLength)throw Error('Incomplete city model')
  const position=new Float32Array(3*count),paint=new Uint8Array(4*count),top=new Uint16Array(count)
  const idx=count>=65536?new Uint32Array(total):new Uint16Array(total)
  let p=0,c=0
  at=8
  for(let i=0;i<n;i++){
    const x=data.getInt32(at,true),z=data.getInt32(at+4,true)
    const vertices=data.getUint16(at+8,true),faces=data.getUint16(at+10,true)
    const high=data.getUint16(at+12,true)
    const r=data.getUint8(at+14),g=data.getUint8(at+15),b=data.getUint8(at+16)
    const code=(data.getUint8(at+17)&63)+data.getUint8(at+18)*64
    at+=20
    for(let j=0;j<vertices;j++,at+=6){
      const k=p+j
      position[3*k]=(x+data.getInt16(at,true))/32
      position[3*k+1]=data.getInt16(at+2,true)/32
      position[3*k+2]=(z+data.getInt16(at+4,true))/32
      paint[4*k]=r;paint[4*k+1]=g;paint[4*k+2]=b;paint[4*k+3]=code
      top[k]=high
    }
    for(let j=0;j<3*faces;j++){
      const id=vertices<256?data.getUint8(at++):data.getUint16(at,true)
      if(vertices>=256)at+=2
      if(id>=vertices)throw Error('Bad building index')
      idx[c++]=p+id
    }
    p+=vertices
  }
  const shell=new BufferGeometry()
  shell.setAttribute('position',new BufferAttribute(position,3))
  shell.setAttribute('tint',new BufferAttribute(paint,4))
  shell.setAttribute('crest',new BufferAttribute(top,1))
  shell.setIndex(new BufferAttribute(idx,1))
  return shell
}
