import {after,test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom',
  optimizeDeps:{noDiscovery:true,include:[]}})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {departureByName}=await load('core/cities')
const {unpackDistrict}=await load('map/archive')
const {buildLive}=await load('workers/decode')
const {Grade,installRelief}=await load('map/grade')
const {decodeRelief}=await load('map/terrainDecode')
const {elevated,separated}=await load('map/eastRiver')
const {RoadIndex}=await load('map/roadIndex')
const {roadSurfaceY}=await load('map/roadSurface')
const {sectionGap}=await load('map/streetJoint')
const read=name=>Uint8Array.from(gunzipSync(readFileSync('src/data/'+name+'.bin'))).buffer

function display(t,city,x,z,planOnly=false){
  const p=departureByName(city),frame=new LocalFrame(p.lon,p.lat)
  if(city==='iroha'||city==='furka')installRelief(decodeRelief(city,read('relief/'+city)))
  const id=frame.tileAt(x,z),sourceId={x:id.x>>1,y:id.y>>1,z:14}
  const size=frame.tileGroundSize(id),pose=frame.tileTransform(id)
  const archive=unpackDistrict(read('atlas/'+city))
  const bytes=archive.get((sourceId.y<<14)+sourceId.x).slice().buffer
  const {centerlines,meshes}=buildLive({id,sourceId,source:'archive',bytes,planOnly,size})
  const index=new RoadIndex({onCenterlines(emit){
    emit({type:'load',source:'archive',tile:id,lines:centerlines})
    return ()=>{}
  }},frame)
  t.after(()=>index.dispose())
  return {index,frame,meshes,pose,grade:Grade.at(frame)}
}

test('Gletsch · the station drive bends around the surveyed outbuilding, including in the map view',async t=>{
  const {huts}=await load('workers/chalets')
  const house=huts().find(h=>h.vertices.some(v=>Math.hypot(v.x+2063,v.z-1584)<3))
  const loop=house.rings[0].map(i=>house.vertices[i])
  let previous
  for(const plan of [true,false]){
    const {index}=display(t,'furka',-2063,1584,plan)
    const arms=index.query(-2063,1584,32).filter(h=>h.line.roadClass==='service')
    assert.ok(arms.length>=12)
    if(previous)assert.deepEqual(arms.map(h=>h.line.points),previous)
    previous=arms.map(h=>h.line.points)
    for(const h of arms)for(let i=0;i<loop.length;i++){
      const a=loop[i],b=loop[(i+1)%loop.length]
      const d=sectionGap(h.ax,h.az,h.bx,h.bz,a.x,a.z,b.x,b.z)
      assert.ok(d>(h.width/2+.43)**2,'shed overlaps the driving lane')
    }
  }
})

test('Nikkō · over-road walkway has a continuous soffit above the uphill asphalt',t=>{
  const x=-1360.2153,z=466.292
  const {meshes,pose,grade}=display(t,'iroha',x,z)
  const {positions:p,uvs}=meshes.buildings
  let ceiling=Infinity
  for(let i=0;i<p.length/3;i++){
    if(uvs[i*2+1]!==-49)continue
    const dx=pose.x+p[i*3]*pose.scale-x,dz=pose.z+p[i*3+2]*pose.scale-z
    if(Math.hypot(dx,dz)<31)ceiling=Math.min(ceiling,p[3*i+1])
  }
  assert.ok(Number.isFinite(ceiling))
  const clearance=ceiling-grade.elevation(x,z)-roadSurfaceY('tertiary',0)
  assert.ok(clearance>4.8&&clearance<9,clearance+' m')
})

// Intersect a vertical ray with actual road triangles. Exclude paint,
// rails, other decks and curbs, even when they overlap in plan view.
function surface(mesh,pose){
  const {positions:p,indices:ids,roadInfo:info}=mesh
  const tris=[]
  for(let i=0;i<ids.length;i+=3){
    const a=ids[i]*3,b=ids[i+1]*3,c=ids[i+2]*3
    if(info[a+2]!==0||Math.abs(info[a]-4.36)>.001)continue
    const dx=p[b]-p[a],dz=p[b+2]-p[a+2],ex=p[c]-p[a],ez=p[c+2]-p[a+2]
    const det=dx*ez-dz*ex
    if(Math.abs(det)>1e-6)tris.push({a,b,c,dx,dz,ex,ez,det})
  }
  return (x,z,y)=>{
    x=(x-pose.x)/pose.scale
    z=(z-pose.z)/pose.scale
    let error=Infinity
    for(const {a,b,c,dx,dz,ex,ez,det} of tris){
      const u=((x-p[a])*ez-(z-p[a+2])*ex)/det
      if(u<-.0002||u>1.0002)continue
      const v=(dx*(z-p[a+2])-dz*(x-p[a]))/det
      if(v<-.0002||u+v>1.0002)continue
      error=Math.min(error,Math.abs(y-(p[a+1]*(1-u-v)+p[b+1]*u+p[c+1]*v)))
    }
    return error
  }
}

test('Yerba Buena · four ramp profiles share the wheel line, the deck at each fork and the island landing',async t=>{
  const {index,meshes,grade,pose}=display(t,'san-francisco',3525.9728,-2506.6661)
  const {bayST}=await load('map/bayBridge')
  const {envelope}=await load('visuals/bayIsland')
  const terrain=envelope()
  t.after(()=>terrain.g.dispose())
  const error=surface(meshes.roads,pose)
  const height=(h,x,z)=>roadSurfaceY(h.line.roadClass,h.line.layer)+grade.elevation(x,z)+elevated(h.crossing,x,z)
  const merges=new Set(),landings=new Set(),lengths=[0,0,0,0]
  let gap=0,slope=0
  for(const h of index.segments()){
    const n=h.crossing?.bayRamp?.island
    if(n===undefined)continue
    lengths[n]+=h.length
    for(let i=0;i<=8;i++){
      const x=h.ax+(h.bx-h.ax)*i/8,z=h.az+(h.bz-h.az)*i/8,y=height(h,x,z)
      gap=Math.max(gap,error(x,z,y))
      slope=Math.max(slope,Math.abs(height(h,x+.25*h.tx,z+.25*h.tz)-height(h,x-.25*h.tx,z-.25*h.tz))*2)
      for(const offset of [-1.99,0,1.99]){
        const X=x+offset*h.tz,Z=z-offset*h.tx,{u,t}=bayST(X,Z)
        const level=height(h,X,Z)
        assert.ok(level>Math.max(grade.elevation(X,Z),terrain.surface(u,t))+.24)
        const main=index.query(X,Z,9).find(q=>q.crossing?.bay===h.crossing.bay&&!q.crossing.bayRamp)
        if(!main)continue
        assert.ok(Math.abs(height(main,X,Z)-level)<.002)
        assert.ok(!separated(main.crossing,h.crossing,X,Z))
        merges.add(n)
      }
      if(i===0&&h.startNode||i===8&&h.endNode){
        for(const street of index.query(x,z,.05))if(!street.crossing){
          assert.ok(Math.abs(height(street,x,z)-y)<.025)
          assert.ok(!separated(street.crossing,h.crossing,x,z))
          landings.add(n)
        }
      }
    }
  }
  assert.ok(lengths.every(n=>n>190))
  assert.equal(merges.size,4)
  assert.equal(landings.size,4)
  assert.ok(gap<.009,'deck error '+gap)
  assert.ok(slope<.115,'slope '+slope)
})

test('I-80 · the long eastern feeder and through road agree across the entire shared entry',t=>{
  const x=562.86295,z=899.56524
  const {index}=display(t,'san-francisco',x,z,true)
  const choices=index.query(x,z,.07)
  const deck=choices.find(h=>h.crossing?.bay==='east'&&!h.crossing.bayRamp)
  const link=choices.find(h=>h.crossing?.bayRamp)
  assert.ok(deck&&link)
  for(let i=0;i<25;i++){
    const X=x-link.tx*i,Z=z-link.tz*i
    assert.ok(!separated(link.crossing,deck.crossing,X,Z))
    assert.ok(Math.abs(elevated(link.crossing,X,Z)-elevated(deck.crossing,X,Z))<.005)
  }
})
