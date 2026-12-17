// OSM water contours in each elevation survey's Mercator chart.
import { writeFile,mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { VectorTile, classifyRings } from '@mapbox/vector-tile'
import Pbf from 'pbf'
import { parent } from './source.mjs'

const [cache,out]=process.argv.slice(2)
await mkdir(out,{recursive:true})
const riviera=process.argv[4]==='monaco'
const extents=riviera?[[11,-12500,23000,-14600,14800],[13,-4800,6300,-5400,4800]]:
  [[11,-16200,22400,-19980,15700],[14,-345,9340,-3880,1730]]
const lat=(riviera?43.7350269:37.7913)*Math.PI/180
const unit=40075016.68557849*Math.cos(lat)
const cx=(180+(riviera?7.4212652:-122.4014))/360,cy=(1-Math.asinh(Math.tan(lat))/Math.PI)*.5
const result=[]
for(const [z,sx,ex,sy,ey] of extents){
  const tiles=2**z,t=unit/tiles
  for(let y=Math.floor(cy*tiles+sy/t);y<=Math.floor(cy*tiles+ey/t);y++){
    for(let x=Math.floor(cx*tiles+sx/t);x<=Math.floor(cx*tiles+ex/t);x++){
      const layer=new VectorTile(new Pbf(await parent(cache,{x,y,z}))).layers.water
      const x0=(x-cx*tiles)*t,z0=(y-cy*tiles)*t
      const polygons=[]
      if(layer) {
        const k=t/layer.extent
        for(let i=0;i<layer.length;i++){
          const f=layer.feature(i)
          if(f.type!==3||f.properties.class!=='ocean')continue
          for(const shape of classifyRings(f.loadGeometry()))polygons.push(shape.map(ring=>ring.map(p=>[x0+k*p.x,z0+k*p.y])))
        }
      }
      console.log(z,x,y,polygons.length)
      result.push({z,bounds:[x0,z0,x0+t,z0+t],polygons})
    }
  }
}
await writeFile(join(out,'basin.json'),JSON.stringify(result))
