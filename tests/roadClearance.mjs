/** Optional whole-district check: node tests/roadClearance.mjs [--all|--mixed] [tokyo paris ...]
 * Decode the entire window before probing. A shop on a buffered street must
 * also clear the next tile's clipped continuation. No network or renderer. */
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'
import assert from 'node:assert/strict'

const server=await createServer({
  server:{middlewareMode:true,hmr:false,ws:false},appType:'custom',logLevel:'error',
  optimizeDeps:{noDiscovery:true,include:[]},
})
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {departureByName}=await load('core/cities')
const {blocksOf,districtOf}=await load('map/manhattan')
const {unpackDistrict,atlasRadius,firstRow,lastColumn}=await load('map/archive')
const {boundaries}=await load('map/seams')
const {buildMock,buildLive}=await load('workers/decode')
const {Grade,installRelief}=await load('map/grade')
const {decodeMarin,installMarin}=await load('map/marin')
const {decodeRelief}=await load('map/terrainDecode')
const {elevated}=await load('map/eastRiver')
const {roadSurfaceY}=await load('map/roadSurface')
const read=name=>Uint8Array.from(gunzipSync(readFileSync('src/data/'+name+'.bin'))).buffer
const districts={shibuya:'shibuya-shells',bay:'downtown-sf',midtown:'midtown',downtown:'downtown'}
const surveys=new Map()

// Independent reference, including crossings where both endpoints of
// the wall are clear of the road. Return the closest pair in ground m.
function project(p,a,b){
  const x=b.x-a.x,z=b.z-a.z
  const t=Math.min(1,Math.max(0,((p.x-a.x)*x+(p.z-a.z)*z)/(x*x+z*z||1)))
  return {x:a.x+x*t,z:a.z+z*t}
}
function closest(a,b,c,d){
  const x=b.x-a.x,z=b.z-a.z,p=d.x-c.x,q=d.z-c.z
  const t=(c.x-a.x)*q-(c.z-a.z)*p,u=(c.x-a.x)*z-(c.z-a.z)*x,s=x*q-z*p
  if(s&&t/s>=0&&t/s<=1&&u/s>=0&&u/s<=1)return {x:a.x+x*t/s,z:a.z+z*t/s,h:0}
  let best
  function test(a,b){
    const h=Math.hypot(a.x-b.x,a.z-b.z)
    if(!best||h<best.h)best={...b,h}
  }
  test(a,project(a,c,d));test(b,project(b,c,d))
  test(project(c,a,b),c);test(project(d,a,b),d)
  return best
}
function visit(a,b,margin,accept){
  for(let i=Math.floor((Math.min(a.x,b.x)-margin)/24);i<=Math.floor((Math.max(a.x,b.x)+margin)/24);i++)
    for(let j=Math.floor((Math.min(a.z,b.z)-margin)/24);j<=Math.floor((Math.max(a.z,b.z)+margin)/24);j++)
      accept(i*10000+j)
}

function check(city){
  const place=departureByName(city),frame=new LocalFrame(place.lon,place.lat)
  const rural=['furka','iroha','fuji','bixby','monument'].includes(city)
  const marine=city==='gate'
  if(marine)installMarin(decodeMarin(read('relief/gate')))
  if(rural)installRelief(decodeRelief(city,read('relief/'+city)))
  const base=frame.tileAt(0,0),raw=unpackDistrict(read('atlas/'+place.id))
  const bins=new Map(),objects=[],count={},overlap={},examples=[]
  let tiles=0,roads=0
  const r=whole?atlasRadius(city):1
  const first=whole?Math.min(-r,firstRow(city)):-1,last=whole?lastColumn(city):1
  // At a district edge we need both the outer ring of the atlas and
  // its generated neighbours, including the diagonal corners. Construct
  // the paths first, as if the final neighbour arrived one request late.
  const ring=[],grid=[],edges=new Map()
  const tag=id=>id.x+(id.y<<15)
  const label=key=>edges.get(key)?.source==='mock'?'grid':'map'
  const front=id=>boundaries(id,d=>edges.get(tag(d)),t=>frame.tileGroundSize(t))
  const margin=mixed?1:0
  for(let j=first-margin;j<=r+margin;j++)for(let i=-r-margin;i<=last+margin;i++){
    const id={z:15,x:base.x+i,y:base.y+j}
    if(i< -r||i>last||j<first||j>r)grid.push(id)
    else if(!mixed||i===-r||i===last||j===first||j===r)ring.push(id)
  }
  const valley=place.id==='tokyo'
  function snapshot(data){
    const {id,source,centerlines}=data
    edges.set(tag(id),{id,source,centerlines})
  }
  for(const id of ring){
    const sourceId={x:id.x>>1,y:id.y>>1,z:14}
    const bytes=raw.get((sourceId.y<<14)+sourceId.x)?.slice().buffer
    assert.ok(bytes,`${city} missing ${id.x}/${id.y}`)
    const key=tag(id),district=districtOf(id)
    if(district&&!surveys.has(district))surveys.set(district,blocksOf(read('city/'+districts[district])))
    const buildings=surveys.get(district)?.get(key)?.slice().buffer
    const data=buildLive({id,size:frame.tileGroundSize(id),valley,marine,source:'archive',sourceId,bytes,buildings})
    if(mixed)snapshot(data)
    addRoads(data)
    collect(data)
  }
  const jobs=grid.map(id=>({id,size:frame.tileGroundSize(id),valley,marine,source:'mock',fronts:front(id)}))
  for(const job of jobs){
    const plan=buildMock({...job,planOnly:true})
    snapshot(plan)
    addRoads(plan)
  }
  // The road set is now complete. Scan further buildings one tile at
  // a time; an alpine boundary can add millions of individual surfaces.
  scan()
  for(const job of jobs){
    const data=buildMock({...job,fronts:front(job.id)})
    assert.deepEqual(data.centerlines,edges.get(tag(job.id)).centerlines,'a scenery update changed road geometry')
    collect(data)
    scan()
  }
  function addRoads(tile){
    const id=tile.id,key=tag(id),size=frame.tileGroundSize(id)
    const {x:X,z:Z,scale}=frame.tileTransform(id),grade=Grade.tile(id,size,valley,marine)
    const placeAt=(x,z)=>({x:x*scale+X,z:z*scale+Z})
    tiles++
    for(const line of tile.centerlines){
      if(line.access==='no'||line.access==='private')continue
      const points=line.points
      for(let k=2;k<points.length;k+=2){
        const a=placeAt(points[k-2],points[k-1]),b=placeAt(points[k],points[k+1])
        const y=roadSurfaceY(line.roadClass,line.layer),half=line.width*.5*scale
        const level=(x,z)=>{
          const u=(x-X)/scale,v=(z-Z)/scale
          return y+elevated(line.crossing,u,v)+(grade?.elevation(u,v)??0)
        }
        const road={a,b,half,level,key,id:line.id,kind:line.roadClass,brunnel:line.brunnel}
        visit(a,b,half,n=>{
          if(!bins.has(n))bins.set(n,[])
          bins.get(n).push(road)
        })
        roads++
      }
    }
  }
  function collect(tile){
    const id=tile.id,key=tag(id),size=frame.tileGroundSize(id)
    const {x:X,z:Z,scale}=frame.tileTransform(id),grade=Grade.tile(id,size,valley,marine)
    const placeAt=(x,z)=>({x:x*scale+X,z:z*scale+Z})
    const mesh=tile.meshes.buildings
    if(mesh&&rural){
      // Rural houses use explicit wall, door and railing triangles,
      // outside the storefront ranges. Check the XZ span of tall upright
      // faces too. These are samples, not a unique building count.
      const p=mesh.positions,indices=mesh.indices,n=mesh.normals
      const dist=(p,q)=>(p.x-q.x)**2+(p.z-q.z)**2
      for(let k=0;k<indices.length;k+=3){
        const i=indices[k]*3,j=indices[k+1]*3,l=indices[k+2]*3
        if(Math.abs(n[i+1])>.08)continue
        const bottom=Math.min(p[i+1],p[j+1],p[l+1]),top=Math.max(p[i+1],p[j+1],p[l+1])
        if(top-bottom<.72)continue
        const a=placeAt(p[i],p[i+2]),b=placeAt(p[j],p[j+2]),c=placeAt(p[l],p[l+2])
        const u=dist(a,b),v=dist(a,c),w=dist(b,c)
        if(Math.max(u,v,w)<.09)continue
        const ends=u>=v&&u>=w?[a,b]:v>=w?[a,c]:[b,c]
        objects.push({kind:'uprights',a:ends[0],b:ends[1],bottom,top,key})
      }
    }
    if(mesh?.wallStarts){
      const p=mesh.positions
      for(const [index,vertex] of mesh.wallStarts.entries()){
        const k=vertex*3,bottom=p[k+1],top=p[k+4]
        if(!rural&&bottom-(mesh.footings?.[index]||0)>4)continue
        const a=placeAt(p[k],p[k+2]),b=placeAt(p[k+6],p[k+8])
        objects.push({kind:'facade',a,b,bottom,top,key})
      }
    }
    // Solid bases, measured at the anchor. No claim about a light beam,
    // overhanging foliage or a traffic signal suspended above a lane.
    for(const kind of ['lamps','crossings','trees','shrubs','signs']){
      const data=tile.furniture?.[kind]??[],stride=kind==='signs'?6:4
      for(let k=0;k<data.length;k+=stride){
        const x=data[k],z=data[k+1],a=placeAt(x,z)
        const ground=grade?.elevation(x,z)??0
        const bottom=ground+(kind==='signs'?data[k+2]:kind==='trees'||kind==='shrubs'?0:data[k+3])
        objects.push({kind,a,b:a,bottom,top:bottom+(kind==='shrubs'?1:kind==='signs'?data[k+4]:5.4),key})
      }
    }
  }
  function scan(){
    for(const {kind,a,b,bottom,top,key} of objects){
      count[kind]=(count[kind]??0)+1
      let issue
      visit(a,b,0,n=>{
        for(const s of bins.get(n)??[]){
          const {x,z,h}=closest(a,b,s.a,s.b)
          if(h>=s.half-.005)continue
          const y=s.level(x,z)
          if(y+.16>top||bottom>y+3.1)continue
          issue={kind:mixed?`${label(key)}/${label(s.key)}/${kind}`:kind,key,other:s.key,x,z,road:s.id,roadClass:s.kind,brunnel:s.brunnel,metres:s.half-h,sameTile:s.key===key}
        }
      })
      if(issue){
        overlap[issue.kind]=(overlap[issue.kind]??0)+1
        if(examples.length<5)examples.push(issue)
      }
    }
    objects.length=0
  }
  console.log(JSON.stringify({city,tiles,roads,count,overlap,examples}))
  return {tiles,overlap}
}
const mixed=process.argv.includes('--mixed')
const whole=mixed||process.argv.includes('--all')
const names=process.argv.slice(2).filter(x=>x!=='--all'&&x!=='--mixed')
const districtsToCheck=['tokyo','new-york','paris','san-francisco','brooklyn','tokyo-tower','eiffel','gate']
if(whole)districtsToCheck.push('monaco','furka','iroha','bixby','fuji','monument')
try{
  const rows=(names.length?names:districtsToCheck).map(check)
  if(whole&&!names.length)assert.equal(rows.reduce((n,row)=>n+row.tiles,0),mixed?576:441)
  for(const row of rows){
    assert.ok(row.tiles>=9)
    assert.deepEqual(row.overlap,{})
  }
}finally{await server.close()}
