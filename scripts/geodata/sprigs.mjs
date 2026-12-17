/** Preserve the Poly Haven woody skeleton. Replace flat foliage patches
 * with botanical growth sites, ready for explicit three-dimensional twigs.
 * No photograph, external material or opacity mask is needed at runtime. */
import { writeFile } from 'node:fs/promises'
import { asset } from './polyhaven.mjs'
import { Vector3 } from 'three'

const cache=process.argv[2]
if(!cache)throw Error('Supply a separate source directory')
const bush=await asset(cache,'wild_rooibos_bush')
const {gltf,binary}=await bush.model()
const read=i=>{
  const a=gltf.accessors[i],view=gltf.bufferViews[a.bufferView]
  const Type={5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[a.componentType]
  if(!Type||view.byteStride||a.sparse)throw Error('Unsupported plant geometry')
  return new Type(binary.buffer,binary.byteOffset+(a.byteOffset??0)+(view.byteOffset??0),a.count*(a.type==='VEC3'?3:1))
}
const prim=gltf.meshes.at(-1).primitives
const wood=prim.find(p=>gltf.materials[p.material].name==='wild_rooibos_bush')
const leaves=prim.find(p=>gltf.materials[p.material].name.endsWith('_leaves'))
const points=p=>{
  const src=read(p.attributes.POSITION)
  return Array.from({length:src.length/3},(_,i)=>new Vector3().fromArray(src,i*3))
}
const crowns=points(leaves)
const guide=read(leaves.indices)
const groups=new Map(),parent=crowns.map((_,i)=>i)
function root(j){
  while(parent[j]!==j)j=parent[j]
  return j
}
for(let i=0;i<guide.length;i+=3){
  const first=root(guide[i])
  parent[root(guide[i+1])]=first
  parent[root(guide[i+2])]=first
}
crowns.forEach((point,i)=>{
  const id=root(i)
  if(!groups.has(id))groups.set(id,[])
  groups.get(id).push(point)
})
const vertices=points(wood),index=read(wood.indices)
const origin=vertices.reduce((p,v)=>p.y<v.y?p:v)
const height=Math.max(...crowns.map(p=>p.y))-origin.y
const all=[]
function site(point){
  // Spread the crown to match the squat habit of a dry roadside shrub.
  const [x,y,z]=point.clone().sub(origin).multiplyScalar(1/height).toArray()
  all.push(Math.round(x*1.41*8192),Math.round(y*1.19*8192),Math.round(z*1.41*8192))
}
vertices.forEach(site)
for(const points of groups.values()) {
  // Split each connected leaf patch along its principal chord. The
  // shorter axis becomes a spray of needles instead of a flat patch.
  let a=points[0],b=a,d=-1
  for(const p of points)for(const q of points)if(p.distanceToSquared(q)>d){
    a=p;b=q;d=p.distanceToSquared(q)
  }
  const order=p=>p.y+.56*p.distanceTo(origin)
  if(order(a)>order(b))[a,b]=[b,a]
  site(a.clone().lerp(b,.076))
  site(b.clone().lerp(a,.125))
}
const data=[vertices.length,index.length,groups.size,...all,...index]
if(data.some(n=>n!==Math.trunc(n)||Math.abs(n)>32767))throw Error('Unexpected scale')
const bytes=Buffer.alloc(2*data.length)
data.forEach((v,i)=>bytes.writeInt16LE(v,2*i))
await writeFile('src/data/scans/sprigs.bin',bytes)
console.log(vertices.length,'stem vertices',groups.size,'leaf sites',bytes.length,'bytes')
