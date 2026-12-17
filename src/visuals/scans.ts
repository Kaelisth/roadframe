import { BufferAttribute,BufferGeometry } from 'three'
import scree from '../data/scans/gravel.bin?url&inline'
import stones from '../data/scans/rocks.bin?url&inline'

export const rockTypes=['Boulder','Boulder · detail','Skittle','Skittle · detail','Crag','Crag · detail','Reef'] as const

/** Meshoptimizer LODs from authoring time. Vertex colours include
 * photographic mineral variation and burial AO. No glTF loader, network
 * request or geometry cache remains behind when a player leaves the area. */
export function rockKit(coast:boolean) {
  return meshesFrom(stones,coast?rockTypes:rockTypes.slice(0,4))
}

export function gravel(){return meshesFrom(scree,['Gravel fan'])[0]}

function meshesFrom(src:string,names:readonly string[]) {
  const bytes=Uint8Array.from(atob(src.slice(src.indexOf(',')+1)),c=>c.charCodeAt(0))
  const view=new DataView(bytes.buffer)
  const meshes:BufferGeometry[]=[]
  let offset=0
  for(const title of names){
    const n=view.getUint16(offset,true),m=view.getUint16(offset+2,true)
    const positions=new Float32Array(3*n),colors=new Float32Array(3*n),triangles=new Uint16Array(3*m)
    offset+=4
    for(let i=0;i<positions.length;i++,offset+=2)positions[i]=view.getInt16(offset,true)/32760
    for(let i=0;i<colors.length;i++,offset++)colors[i]=bytes[offset]/128
    for(let i=0;i<triangles.length;i++,offset+=2)triangles[i]=view.getUint16(offset,true)
    const mesh=new BufferGeometry()
    mesh.name=title
    mesh.setAttribute('position',new BufferAttribute(positions,3))
    mesh.setAttribute('color',new BufferAttribute(colors,3))
    mesh.setIndex(new BufferAttribute(triangles,1))
    mesh.computeVertexNormals()
    meshes.push(mesh)
  }
  return meshes
}
