/** Decode archived z15 road lines exactly once per acceptance district. */
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},
  appType:'custom',logLevel:'error',optimizeDeps:{noDiscovery:true,include:[]}})
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {departureByName}=await load('core/cities')
const {RoadIndex}=await load('map/roadIndex')
const {RoadConstraint}=await load('vehicle/roadConstraint')
const {unpackDistrict,firstRow,lastColumn,atlasRadius}=await load('map/archive')
const {buildLive}=await load('workers/decode')
const defaults=['tokyo','san-francisco','brooklyn','paris','new-york','tokyo-tower','gate',
  'eiffel','monaco','furka','iroha','bixby','fuji','monument']

function displayTiles(city){
  const place=departureByName(city),frame=new LocalFrame(place.lon,place.lat)
  const base=frame.tileAt(0,0),r=atlasRadius(city)
  const archive=readFileSync('src/data/atlas/'+city+'.bin')
  const raw=unpackDistrict(Uint8Array.from(gunzipSync(archive)).buffer)
  const map=new Map()
  for(let j=Math.min(-r,firstRow(city));j<=r;j++)for(let i=-r;i<=lastColumn(city);i++){
    const id={z:15,x:base.x+i,y:base.y+j},sourceId={x:id.x>>1,y:id.y>>1,z:14}
    const bytes=raw.get((sourceId.y<<14)+sourceId.x)?.slice().buffer
    if(!bytes)continue
    const size=frame.tileGroundSize(id)
    const data=buildLive({id,size,valley:place.id==='tokyo',source:'archive',sourceId,bytes,planOnly:true})
    map.set(i+','+j,{type:'load',tile:id,source:'archive',lines:data.centerlines})
  }
  return {map,frame,base}
}

export {RoadIndex,RoadConstraint,displayTiles,defaults,server}
