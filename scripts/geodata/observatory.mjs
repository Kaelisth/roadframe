/** Authoring only. Convert NASA SVS celestial fields into a small angular
 * lookup, a point catalogue and a near-side lunar albedo lookup. */
import { createHash } from 'node:crypto'
import { mkdir,readFile,writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { FloatType } from 'three'
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js'

const cache=process.argv[2],out='src/data/sky'
if(!cache)throw Error('Supply a NASA data cache outside the working tree')
await mkdir(out,{recursive:true});await mkdir(cache,{recursive:true})
const sha=buf=>createHash('sha256').update(buf).digest('hex')
async function source(id,expected) {
  const path=join(cache,id.split('/').pop())
  try { if(sha(await readFile(path))===expected)return path }catch{}
  const url='https://assets.science.nasa.gov/content/dam/science/cds/svs/a000000/'+id
  execFileSync('curl',['--fail','--retry','2','-sSL','-o',path,url])
  if(sha(await readFile(path))!==expected)throw Error('The source dataset changed '+id)
  return path
}

const map=await source('a004800/a004851/starmap_2020_4k.exr','69b841cd048c2ef35543eb1c5819b322530e78aa4b0cab97ec1de3ef56a4ddcd')
const moon=await source('a004700/a004720/lroc_color_poles_2k.tif','13b797422e8c4b8607ff2b2623ac3a046a6da0132d567c2d272d92fad7052c4a')
const clamp=n=>Math.min(255,Math.max(0,Math.round(n)))
const save=(name,data,w,h,q)=>execFileSync('magick',['-size',w+'x'+h,'-depth','8','gray:-','-strip','-quality',q+'',join(out,name+'.webp')],{input:data})

// EXRLoader decodes from the south pole upward, with RA 0 in the middle.
const buf=await readFile(map)
const {data,width:w,height:h}=new EXRLoader().setDataType(FloatType).parse(buf.buffer.slice(buf.byteOffset,buf.byteOffset+buf.byteLength))
if(w!==4096||h!==2048||data.length!==w*h*4)throw Error('Unexpected star map')
const lum=new Float32Array(w*h)
for(let i=0;i<w*h;i++)lum[i]=.29*data[i*4]+.58*data[i*4+1]+.13*data[i*4+2]
const galaxy=Buffer.alloc(w*h/16)
const stars=[]
const sample=(x,y)=>lum[((x+w)%w)+Math.min(h-1,Math.max(0,y))*w]
for(let j=0;j<h;j+=4)for(let i=0;i<w;i+=4){
  let mass=0
  for(let z=j;z<j+4;z++)for(let x=i;x<i+4;x++){
    const k=z*w+x,flux=lum[k]
    mass+=Math.min(.163,flux)
    if(flux<.261 || z<2 || z>=h-2)continue
    // Non-maximum suppression in a neighbourhood of equal solid angle.
    let peak=true,energy=0,hot=0
    const width=Math.min(10,Math.round(1/Math.sin(Math.PI*(z+.5)/h)))
    for(let v=-1;v<=1;v++)for(let u=-width;u<=width;u++){
      const value=sample(x+u,z+v)
      if(value>flux||value===flux&&(v<0||v===0&&u<0))peak=false
      hot+=Math.max(0,value-.21)
      energy+=value
    }
    if(!peak)continue
    const spread=energy/(3*(width*2+1))
    if(flux-spread<.099)continue
    const mag=Math.sqrt(Math.max(.0001,hot/width))
    const tint=(data[k*4]-data[k*4+2])/Math.max(.05,flux)
    stars.push([x,z,clamp((mag-.224)*128),clamp(127+124*tint)])
  }
  const density=Math.max(0,(mass/16-.002)/.125)
  galaxy[i/4+(h/4-1-j/4)*w/4]=clamp(255*density**.62)
}
save('milky-way',galaxy,w/4,h/4,72)
const catalog=Buffer.alloc(stars.length*5)
for(let i=0;i<stars.length;i++){
  const [x,y,spectral,tint]=stars[i]
  catalog.writeUIntLE(x+y*w,i*5,3)
  catalog[i*5+3]=spectral
  catalog[i*5+4]=tint
}
await writeFile(join(out,'icrf.bin'),catalog)

// LROC WAC longitude zero at the central meridian. Store an orthographic
// disk. The shader computes incidence and the phase on the sphere.
const lunar=execFileSync('magick',[moon,'-depth','8','rgb:-'],{maxBuffer:7_000_000})
const r=192
const albedo=Buffer.alloc((2*r)**2)
for(let j=0;j<2*r;j++)for(let i=0;i<2*r;i++){
  const x=(i+.5)/r-1,y=1-(j+.5)/r
  const z=Math.sqrt(Math.max(0,1-x*x-y*y))
  const u=Math.min(2047,Math.floor(1024*(1+Math.atan2(x,z)/Math.PI)))
  const v=Math.min(1023,Math.floor(512-1024*Math.asin(y)/Math.PI))
  const k=3*(u+2048*v)
  albedo[j*r*2+i]=clamp(.34*lunar[k]+.54*lunar[k+1]+.12*lunar[k+2])
}
save('maria',albedo,2*r,2*r,81)
console.log(stars.length,'stars',catalog.length,'bytes')
