import { BufferAttribute, BufferGeometry } from 'three'
import { paving } from './apron'
import { cottages } from './cottages'
import { barriers } from './barriers'
import { boardwalk } from './boardwalk'
import { bridges } from './bridges'
import { roadSigns } from './signage'
import { Sheets } from '../harbour/fabric'
import { Structure } from '../structure'
import { pack, type Job, type Packet } from '../assembly'

export type Survey='islands'|'steel'|'village'|'paving'
export const shelfWidth=2048,shelfHeight=1024
const total=shelfWidth*shelfHeight
export const landCell=175

/** Unit-weight adjacent face normals keep one long underwater triangle
 * from shading an entire little rock. Also retain flat facets in the
 * material for the freshly exposed edges of a road cutting. */
function normals(p:Float32Array,index:Uint32Array){
  const v=new Float32Array(p.length)
  for(let i=0;i<index.length;i+=3){
    const a=index[i]*3,b=index[i+1]*3,c=index[i+2]*3
    const u=p[b]-p[a],w=p[b+1]-p[a+1],q=p[b+2]-p[a+2]
    const h=p[c]-p[a],j=p[c+1]-p[a+1],k=p[c+2]-p[a+2]
    const x=w*k-q*j,y=q*h-u*k,z=u*j-w*h
    const r=1/Math.sqrt(x*x+y*y+z*z+1e-12)
    for(let m=i;m<i+3;m++){
      const d=index[m]*3
      v[d]+=x*r;v[d+1]+=y*r;v[d+2]+=z*r
    }
  }
  const unit=new Int8Array(p.length)
  for(let i=0;i<p.length;i+=3){
    const x=v[i],y=v[i+1],z=v[i+2],r=127/Math.sqrt(x*x+y*y+z*z+1e-12)
    unit[i]=Math.round(x*r);unit[i+1]=Math.round(y*r);unit[i+2]=Math.round(z*r)
  }
  return unit
}

/** FVA1: one watertight mesh made from the 1/8/32 metre surveys.
 * The shoreline field shares its metre chart, not a tile UV origin. */
export function islands(bytes:ArrayBuffer) {
  if(bytes.byteLength<12)throw Error('Missing coastal terrain')
  const [magic,n,faces]=new Uint32Array(bytes,0,3)
  if(magic!==0x31415646||n<12||n>200000||faces<10||faces>400000||
      bytes.byteLength!==12+n*16+faces*12+2*total)throw Error('Invalid coastal terrain')
  const pos=new Float32Array(n*3),data=new Uint8Array(n*4)
  let offset=12
  function column(d:number,scale:number){
    const a=new Int32Array(bytes,offset,n)
    let next=0
    for(let i=0;i<n;i++){
      next+=a[i]
      pos[i*3+d]=next*scale
      if(Math.abs(pos[i*3+d])>(d===1?2200:42000))throw Error('Invalid coastal station')
    }
    offset+=n*4
  }
  column(0,1/32);column(2,1/32);column(1,1/64)
  const rgb=new Uint8Array(bytes,offset,n*4)
  for(let i=0;i<n;i++)for(let k=0;k<4;k++)data[i*4+k]=rgb[k*n+i]
  offset+=n*4
  const tri=new Uint32Array(faces*3)
  const values=new Uint32Array(bytes,offset,faces*3)
  let a=0,count=0
  for(let i=0;i<faces;i++){
    a+=values[i]
    const b=a+values[i+faces],c=a+values[i+2*faces]
    if(a>=n||b>=n||c>=n)throw Error('Invalid coastal face')
    if(Math.max(pos[a*3+1],pos[b*3+1],pos[c*3+1])<-.43)continue
    tri[count++]=a;tri[count++]=b;tri[count++]=c
  }
  const index=tri.subarray(0,count)
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(pos,3))
  g.setAttribute('normal',new BufferAttribute(normals(pos,index),3,true))
  g.setAttribute('habitat',new BufferAttribute(data,4,true))
  g.setIndex(new BufferAttribute(index,1))
  const field=new Uint8Array(bytes,offset+faces*12)
  const shore=new Uint8Array(2*total)
  for(let i=0;i<total;i++){
    shore[i*2]=field[i]
    shore[i*2+1]=field[total+i]
  }
  return {g,shore}
}
export function make(job:Job<Survey>):Packet{
  if(job.part==='islands'&&job.bytes){
    const {g,shore}=islands(job.bytes)
    return {meshes:[pack(g,landCell)],shore}
  }
  if(job.part==='village'&&job.bytes){
    const [g,a]=cottages(job.bytes)
    return {meshes:[pack(g,111),pack(a,36)]}
  }
  if(job.part==='paving'&&job.bytes)return {meshes:[pack(paving(job.bytes),93)]}
  if(job.part==='steel'){
    const shell=new Sheets(61536),trim=new Sheets(166848),fit=new Structure()
    bridges(shell,fit)
    boardwalk(trim,fit)
    barriers(trim,fit)
    roadSigns(trim,fit)
    return {meshes:[pack(shell.geometry(),84),pack(trim.geometry(),42)],components:fit.components()}
  }
  throw Error('Unknown coastal assembly')
}
