// Build a small, separately licensed ODbL extract of streets, topography and
// facades. Public OpenMapTiles tags only. No map imagery or styling is stored.
// Run once per data update. A normal client does not fetch tiles in bulk.
import { createServer } from 'vite'
import Pbf from 'pbf'
import { VectorTile } from '@mapbox/vector-tile'
import { mkdir, writeFile } from 'node:fs/promises'
import { gzipSync } from 'node:zlib'
import { parent } from './source.mjs'
import { join } from 'node:path'

if (!process.argv[2]) throw Error('Supply a cache directory')
const cache=process.argv[2]
const output='src/data/atlas'
await mkdir(output,{recursive:true})
await mkdir(cache,{recursive:true})
const app=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,ws:false},
  optimizeDeps:{noDiscovery:true,include:[]}})
const {OSM_DISTRICTS}=await app.ssrLoadModule('/src/core/cities.ts')
const {LocalFrame}=await app.ssrLoadModule('/src/core/geo.ts')
const {firstRow,atlasRadius,lastColumn}=await app.ssrLoadModule('/src/map/archive.ts')
const {roadClasses}=await app.ssrLoadModule('/src/map/types.ts')
const props={
  building:['render_height','height','render_min_height','min_height','hide_3d'],
  transportation:['class','subclass','highway','motorcar','motor_vehicle','vehicle','access','lanes','width',
    'oneway','ramp','brunnel','bridge','tunnel','layer','name','name:en'],
  transportation_name:['class','layer','name','name:en','ref'],
  landcover:['class','subclass'],park:['class'],water:['class'],
  poi:['name','name:en','class','subclass','level','access'],
}
const group=new Set(roadClasses)
function add(dictionary,k) {
  if (!dictionary.has(k)) dictionary.set(k,dictionary.size)
  return dictionary.get(k)
}
function encodeValue(v,w) {
  if (typeof v==='string') w.writeStringField(1,v)
  else if (typeof v==='boolean') w.writeBooleanField(7,v)
  else if (Number.isSafeInteger(v)) w.writeSVarintField(6,v)
  else w.writeDoubleField(3,v)
}

const zigzag=v=>(v<<1)^(v>>31)
function feature({type,tags,shape},writer) {
  writer.writePackedVarint(2,tags)
  writer.writeVarintField(3,type)
  const commands=[]
  let x=0,y=0
  function next(p) { commands.push(zigzag(p.x-x),zigzag(p.y-y));x=p.x;y=p.y }
  if (type===1) {
    commands.push((shape.length<<3)+1)
    shape.forEach(s=>next(s[0]))
  } else {
    for (const ring of shape) {
      const n=ring.length-(type===3?1:0)
      if (n<2) continue
      commands.push(9)
      next(ring[0])
      commands.push(((n-1)<<3)+2)
      for (let i=1;i<n;i++) next(ring[i])
      if (type===3) commands.push(15)
    }
  }
  writer.writePackedVarint(4,commands)
}

function layer(data,writer) {
  const {name,extent,values,keys,features}=data
  writer.writeVarintField(15,2)
  writer.writeStringField(1,name)
  for (const f of features) writer.writeMessage(2,feature,f)
  for (const k of keys.keys()) writer.writeStringField(3,k)
  for (const v of values.keys()) writer.writeMessage(4,encodeValue,v)
  writer.writeVarintField(5,extent)
}

function derive(bytes,frame,p,home,first,radiusTiles,east,city) {
  const tile=new VectorTile(new Pbf(bytes)), writer=new Pbf()
  const pose=frame.tilePosition(p)
  const span=frame.tileSize(14)
  const corner=frame.tilePosition(home), side=span/2
  for (const [name,fields] of Object.entries(props)) {
    const src=tile.layers[name]
    if (!src) continue
    const keys=new Map(), values=new Map(), features=[]
    const m=span/src.extent
    for (let i=0;i<src.length;i++) {
      const f=src.feature(i), attributes=f.properties
      if (name.startsWith('transportation') && (!group.has(attributes.class)||f.type!==2)) continue
      if (name==='poi' && (!attributes.name || f.type!==1)) continue
      if (name==='building' && attributes.hide_3d) continue
      const [l,u,r,d]=f.bbox()
      const x0=pose.x+l*m, x1=pose.x+r*m, z0=pose.z+u*m, z1=pose.z+d*m
      if (x0>corner.x+(1+east)*side+9 || z0>corner.z+(1+radiusTiles)*side+9 || x1<corner.x-radiusTiles*side-9 || z1<corner.z+first*side-9) continue
      // Include the Manhattan landing as well as DUMBO, keeping fine
      // building detail concentrated at the two ends of the river spans.
      const distance=(x,z)=>Math.hypot(Math.max(x0-x,0,x-x1),Math.max(z0-z,0,z-z1))
      const radius=city==='brooklyn'?Math.min(distance(0,0),distance(378,28),distance(-177,-882)):
        city==='monaco'?Math.min(distance(0,0),distance(477,-495)):distance(0,0)
      if (name==='poi' && radius>855 && radiusTiles===1) continue
      if (radiusTiles===1 && name==='building' && radius>690 && Math.max(x1-x0,z1-z0)<(radius>1120?85:30)
        && (attributes.render_height||0)<(radius>1120?65:27)) continue
      const shape=f.loadGeometry()
      if (!shape.length) continue
      const tags=[]
      for (const k of fields) {
        const value=attributes[k]
        if (value!==undefined) tags.push(add(keys,k),add(values,value))
      }
      features.push({type:f.type,tags,shape})
    }
    if (features.length) writer.writeMessage(3,layer,{name,extent:src.extent,keys,values,features})
  }
  if (!writer.length && !writer.pos) {
    writer.writeMessage(3,layer,{name:'water',extent:4096,keys:new Map(),values:new Map(),features:[]})
  }
  return Buffer.from(writer.finish())
}

try {
  for (const city of OSM_DISTRICTS) {
    if (process.argv.length>3 && !process.argv.slice(3).includes(city.id))continue
    const frame=new LocalFrame(city.lon,city.lat),home=frame.tileAt(0,0)
    const tiles=new Map(), parts=[]
    const r=atlasRadius(city.id),first=Math.min(-r,firstRow(city.id))
    for (let dz=first;dz<=r;dz++) for (let dx=-r;dx<=lastColumn(city.id);dx++) {
      const x=(home.x+dx)>>1,y=(home.y+dz)>>1
      tiles.set(x+','+y,{x,y,z:14})
    }
    for (const p of tiles.values()) {
      const mvt=derive(await parent(cache,p),frame,p,home,first,r,lastColumn(city.id),city.id)
      const head=Buffer.alloc(8)
      head.writeUInt16LE(p.x,0);head.writeUInt16LE(p.y,2);head.writeUInt32LE(mvt.length,4)
      parts.push(head,mvt)
    }
    const archive=gzipSync(Buffer.concat(parts),{level:9})
    await writeFile(join(output,city.id+'.bin'),archive)
    console.log(city.id,archive.length)
  }
} finally {
  await app.close()
}
