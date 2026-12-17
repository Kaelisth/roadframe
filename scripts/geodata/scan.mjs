/** Bake small measurement-derived meshes. Only the authoring tool uses
 * meshoptimizer, ImageMagick and the Poly Haven CC0 source assets. */
import { execFileSync } from 'node:child_process'
import { writeFile, mkdir } from 'node:fs/promises'
import { MeshoptSimplifier as opt } from 'meshoptimizer'
import { asset } from './polyhaven.mjs'

const cache=process.argv[2],out='src/data/scans/'
if(!cache)throw Error('Specify a cache directory outside the repository')
await mkdir(out,{recursive:true})
await opt.ready
const image=(path,n=1024)=>execFileSync('magick',[path,'-resize',n+'x'+n+'!','-depth','8','rgb:-'],{maxBuffer:8*1024**2})
const clamp=n=>Math.round(Math.max(0,Math.min(255,n)))

// Explicit, little-endian input format checks keep the recipe small.
// Unpick UV seams before simplification; retain original diffuse samples.
async function source(id,mesh=0){
  const item=await asset(cache,id),{gltf,binary}=await item.model()
  const diffuse=image(await item.texture('Diffuse'))
  function stream(i){
    const a=gltf.accessors[i],b=gltf.bufferViews[a.bufferView]
    const ArrayType={5126:Float32Array,5125:Uint32Array,5123:Uint16Array}[a.componentType]
    const offset=binary.byteOffset+(b.byteOffset||0)+(a.byteOffset||0)
    const d={VEC2:2,VEC3:3,SCALAR:1}[a.type]
    if(b.byteStride || !ArrayType || !d || a.sparse)throw Error('Unexpected scan layout')
    return new ArrayType(binary.buffer,offset,a.count*d)
  }
  const p=gltf.meshes[mesh].primitives[0]
  const v=stream(p.attributes.POSITION),uv=stream(p.attributes.TEXCOORD_0)
  const a=gltf.accessors[p.attributes.POSITION]
  const remap=new Uint32Array(a.count),unique=new Map(),pts=[],tints=[]
  const ext=a.max.map((x,i)=>x-a.min[i])
  for(let i=0;i<a.count;i++){
    let key=0
    for(let k=0;k<3;k++)key=key*65536+Math.round((v[3*i+k]-a.min[k])/ext[k]*65535)
    let j=unique.get(key)
    if(j==null){
      j=unique.size
      unique.set(key,j)
      for(let k=0;k<3;k++)pts.push(v[3*i+k])
      const u=Math.floor(uv[2*i]*1024)&1023,w=Math.floor(uv[2*i+1]*1024)&1023
      for(let k=0;k<3;k++)tints.push(diffuse[(u+w*1024)*3+k])
    }
    remap[i]=j
  }
  const faces=Uint32Array.from(stream(p.indices),j=>remap[j])
  return {id,ext,min:a.min,faces,positions:new Float32Array(pts),tints}
}

// Each scan is split into near / distant LODs at most once. Quantise
// AFTER simplification, never across the full scene's world coordinates.
function bake({id,ext,min,faces,positions,tints},budget) {
  const [selected,error]=opt.simplify(faces,positions,3,budget*3,.35)
  const [remap,n]=opt.compactMesh(selected)
  if(n>=65535||!n||selected.length/3>budget*1.25)throw Error('Unusable LOD for '+id)
  const result=Buffer.alloc(4+n*9+2*selected.length)
  result.writeUInt16LE(n)
  result.writeUInt16LE(selected.length/3,2)
  let average=0
  for(let i=0;i<remap.length;i++)if(remap[i]<n)average+=tints[3*i+1]/n
  // High-contrast scan lighting would fight the app's sun position.
  // Keep small differences in mineral colour, with a dark buried base.
  for(let i=0;i<remap.length;i++){
    const j=remap[i]
    if(j>=n)continue
    const u=(positions[3*i+1]-min[1])/ext[1]
    for(let k=0;k<3;k++){
      const p=2*(positions[3*i+k]-min[k])/ext[k]-1
      result.writeInt16LE(Math.round(32760*p),4+6*j+2*k)
      const grit=.52+.52*tints[3*i+k]/average
      result[4+n*6+3*j+k]=clamp(128*grit*(.34+.86*Math.min(1,1.14*u)))
    }
  }
  selected.forEach((index,i)=>result.writeUInt16LE(index,4+n*9+2*i))
  console.log(id,'triangles',faces.length/3,'→',selected.length/3,'vertices',n,'QEM',error.toFixed(5))
  return result
}

const models=[]
for(const [id,tiers] of [
  ['boulder_01',[116,936]],['rock_07',[102,816]],['rock_face_01',[410,1450]],['coast_rocks_03',[1550]],
]){
  const input=await source(id)
  for(const budget of tiers)models.push(bake(input,budget))
}
await writeFile(out+'rocks.bin',Buffer.concat(models))
await writeFile(out+'gravel.bin',bake(await source('sand_rocks_small_01'),385))

// JPEG luma carries albedo. Two signed, mean-centred chroma residuals
// carry the tangent-plane gradient. Mipmaps and bilinear sampling work
// directly on the encoding. Geographic tint still comes from the survey.
async function finish(id,name,n,quality){
  const item=await asset(cache,id)
  const diffuse=image(await item.texture('Diffuse'),n),normal=image(await item.texture('nor_gl'),n)
  const luma=i=>.299*diffuse[i]+.587*diffuse[i+1]+.114*diffuse[i+2]
  let avg=0,m2=0,tx=0,ty=0
  for(let i=0;i<diffuse.length;i+=3){
    avg+=luma(i)
    m2+=luma(i)**2
    tx+=normal[i]
    ty+=normal[i+1]
  }
  const count=n*n
  avg/=count;tx/=count;ty/=count
  const gain=21/Math.sqrt(m2/count-avg**2)
  const buffer=Buffer.alloc(diffuse.length)
  for(let i=0;i<buffer.length;i+=3){
    const y=128+(luma(i)-avg)*gain
    const u=(normal[i]-tx)*1.17,v=(normal[i+1]-ty)*1.17
    buffer[i]=clamp(y+u)
    buffer[i+1]=clamp(y-(.299*u+.114*v)/.587)
    buffer[i+2]=clamp(y+v)
  }
  execFileSync('magick',['-size',n+'x'+n,'-depth','8','rgb:-','-strip','-sampling-factor','4:2:0',
    '-quality',String(quality),out+name+'.jpg'],{input:buffer})
}
await finish('cliff_side','strata',1024,78)
await finish('rock_face_03','granite',768,79)
await finish('aerial_ground_rock','aggregate',512,77)
await finish('trident_maple_bark','bark',512,77)
await finish('asphalt_04','bitumen',768,77)

// Slate courses: retain physical relief at a second, independent resolution.
// Geometry users can load a 2 KiB height field without decoding any image.
// Use robust contrast limits and match the OpenGL texture's lower-left origin.
await finish('castle_wall_slates','courses',1024,86)
const masonry=await asset(cache,'castle_wall_slates')
const heights=execFileSync('magick',[await masonry.texture('Displacement'),'-resize','48x48!',
  '-flip','-contrast-stretch','1%x1%','-depth','8','gray:-'])
if(heights.length!==48*48)throw Error('Unexpected masonry displacement layout')
await writeFile(out+'courses.bin',heights)
