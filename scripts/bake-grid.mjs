/** Bake distant cars from the same authored panels as the workshop.
 * No model downloads. Run from the repository root after changing the
 * bodywork. Meshoptimizer runs at authoring time only. */
import { createServer } from 'vite'
import { MeshoptSimplifier as reduce } from 'meshoptimizer'
import { writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
const stream=[Buffer.from('GRID2')]
// At 35 metres the tyre shoulder is subpixel. Use the original crown
// and rim samples but skip the expensive tread, hub screws and sidewall.
function rolling(p,n){
  const ring=(x,r)=>{
    let best=Infinity,j=0
    const row=[]
    for(let step=0;step<16;step++){
      best=Infinity
      const a=step*Math.PI/8
      for(let i=0;i<n;i++){
        const d=(p[i*3]-x)**2+(p[i*3+1]-r*Math.cos(a))**2+(p[i*3+2]-r*Math.sin(a))**2
        if(d<best){best=d;j=i}
      }
      row.push(j)
    }
    return row
  }
  const rings=[ring(-.11,.365),ring(.11,.365),ring(.137,.28),ring(.135,.231),ring(.107,.216)]
  const out=[]
  for(let j=1;j<rings.length;j++){
    const a=rings[j-1],b=rings[j]
    for(let i=0;i<16;i++){
      const next=(i+1)%16
      out.push(a[i],b[i],a[next],a[next],b[i],b[next])
    }
  }
  for(const r of [rings[0],rings.at(-1)])for(let i=1;i<15;i++)out.push(r[0],r[i],r[i+1])
  const bytes=Buffer.alloc(out.length*2)
  out.forEach((f,i)=>bytes.writeUInt16LE(f,i*2))
  return bytes
}
function distant(packet,n,faces,budget){
  // A second index buffer, no new vertices. Weld duplicated hard edges
  // in the reduced surface before fitting the distant silhouette.
  const positions=new Float32Array(n*3)
  const remap=new Uint32Array(n),rows=new Map()
  for(let i=0;i<n;i++){
    let key=0
    for(let k=0;k<3;k++){
      const q=packet.readInt16LE(10+i*12+k*2)
      positions[3*i+k]=q/8192
      key=key*8192+Math.round(q/9)
    }
    if(!rows.has(key))rows.set(key,i)
    remap[i]=rows.get(key)
  }
  if(budget===0)return rolling(positions,n)
  const idx=faces.map(j=>remap[j])
  const [few]=reduce.simplify(idx,positions,3,Math.min(budget*3,idx.length),.056,['Prune'])
  const out=Buffer.alloc(2*few.length)
  few.forEach((f,i)=>out.writeUInt16LE(f,i*2))
  return out
}
function write(g,budget,target,error=.00105){
  const {position,normal,color}=g.attributes
  const idx=new Uint32Array(g.index.array)
  const [faces]=reduce.simplify(idx,position.array,3,Math.min(idx.length,3*budget),error)
  const [map,n]=reduce.compactMesh(faces)
  if(n>65535 || n<3 || faces.length%3)throw Error('Invalid car mesh')
  const packet=Buffer.alloc(10+n*12+faces.length*2)
  packet.writeUInt16LE(n)
  packet.writeUInt32LE(faces.length,2)
  for(let i=0;i<position.count;i++){
    if(map[i]===undefined || map[i]===0xffffffff)continue
    const base=10+map[i]*12
    for(let k=0;k<3;k++){
      packet.writeInt16LE(Math.round(position.array[3*i+k]*8192),base+k*2)
      packet.writeInt8(Math.round(normal.array[3*i+k]*127),base+6+k)
      // Nonlinear storage keeps low luminance tyre and black trim shades.
      packet.writeUInt8(Math.round(Math.sqrt(color.array[3*i+k])*255),base+9+k)
    }
  }
  faces.forEach((f,i)=>packet.writeUInt16LE(f,10+n*12+i*2))
  const far=distant(packet,n,faces,target)
  packet.writeUInt32LE(far.length/2,6)
  stream.push(packet,far)
  g.dispose()
  return [faces.length/3,far.length/6]
}

// Only the outer brake disc and spokes are visible inside a wheel well.
// Keep the whole tyre barrel, discard the duplicate hub facing the chassis.
// The loader rotates this wheel 180 degrees for the left side of the car.
function outer(wheel){
  const keep=[]
  const at=wheel.index.array,p=wheel.attributes.position
  for(let i=0;i<at.length;i+=3){
    const a=at.subarray(i,i+3)
    if(a.every(j=>p.getX(j)<-.06 && Math.hypot(p.getY(j),p.getZ(j))<.228))continue
    keep.push(...a)
  }
  return wheel.setIndex(keep)
}

try {
  await reduce.ready
  reduce.useExperimentalFeatures=true
  const {makeBodywork,wheelGeometry}=await server.ssrLoadModule('/src/vehicle/coachwork.ts')
  const {numbered}=await server.ssrLoadModule('/src/vehicle/competitionPlates.ts')
  for(const [id,model] of ['s72','r4','apex'].entries()){
    const body=makeBodywork(model,1,false)
    body.trim=numbered(body.trim,id)
    const panels=Object.entries({paint:4800,glass:900,trim:4300,metal:2000,head:610,rear:820})
    const targets=[1310,310,980,510,210,240]
    const counts=panels.map(([type,budget],i)=>write(body[type],budget,targets[i]))
    const wheel=write(outer(wheelGeometry(model)),900,0,.011)
    console.log(model,counts,wheel,[0,1].map(i=>counts.reduce((a,b)=>a+b[i],0)+wheel[i]*4))
  }
  const bytes=gzipSync(Buffer.concat(stream),{level:9})
  await writeFile('src/data/grid.bin',bytes)
  console.log(bytes.length,'bytes')

  // A single mesh serves all three open-wheel competitors. Their front
  // tyres are visible from both sides and the helmet remains exposed.
  stream.length=0
  stream.push(Buffer.from('GRIDF'))
  const formula=makeBodywork('f6',1,true)
  const targets=[1250,160,1410,380,62,170]
  const budget={paint:5780,glass:503,trim:5660,metal:1440,head:96,rear:248}
  const counts=Object.entries(budget).map(([k,n],i)=>write(formula[k],n,targets[i],.00192))
  const tyres=write(wheelGeometry('f6'),1220,0,.013)
  const open=gzipSync(Buffer.concat(stream),{level:9})
  await writeFile('src/data/formula.bin',open)
  console.log('f6',counts,tyres,[0,1].map(i=>counts.reduce((a,b)=>a+b[i],0)+tyres[i]*4),open.length,'bytes')
}finally {await server.close()}
