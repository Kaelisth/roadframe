import test,{after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},
  appType:'custom',logLevel:'error',optimizeDeps:{noDiscovery:true,include:[]}})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {Grade}=await load('map/grade')
const {LocalFrame}=await load('core/geo')
const {gate,gateAxis,gateCrown,gateMedian,gateStretch,decodeMarin,installMarin,marinGround}=await load('map/marin')
const {elevated}=await load('map/eastRiver')
const {roadSurfaceY}=await load('map/roadSurface')
const {RoadIndex}=await load('map/roadIndex')
const {RoadConstraint}=await load('vehicle/roadConstraint')
const {unpackDistrict}=await load('map/archive')
const {buildLive}=await load('workers/decode')
const raw=sub=>Uint8Array.from(gunzipSync(readFileSync('src/data/'+sub+'/gate.bin'))).buffer
const packed=raw('relief'),survey=decodeMarin(packed)
installMarin(survey)
const c=Math.cos(gate.yaw),s=Math.sin(gate.yaw)
const at=(r,t)=>({x:c*r+s*t,z:c*t-s*r})

test('Marin · reject incomplete charts, keep the coast below the measured crown and rebase both charts',()=>{
  assert.throws(()=>decodeMarin(packed.slice(0,-4)))
  const invalid=packed.slice(0)
  new DataView(invalid).setInt16(8+60*2,30000,true)
  assert.throws(()=>decodeMarin(invalid))
  assert.equal(survey.crown.length,121)
  assert.ok(survey.trees.length>24000&&survey.trees.length<=32000)
  const frame=new LocalFrame(gate.lon,gate.lat)
  const samples=[]
  for(let t=-1412;t<1310;t+=8.7){
    const {x,z}=at(gateMedian(t),t)
    const surface=gateCrown(survey,t)+roadSurfaceY('motorway',1)
    const ground=marinGround(survey,x,z)
    assert.ok(surface-ground>.34)
    if(Math.abs(t)<490)assert.ok(ground<-60&&surface>16)
    samples.push({...frame.toGeo(x,z),ground})
  }
  frame.rebaseIfNeeded(1102,-1737)
  const grade=Grade.at(frame,false,true)
  for(const {lon,lat,ground} of samples){
    const p=frame.toLocal(lon,lat)
    assert.ok(Math.abs(grade.elevation(p.x,p.z)-ground)<1e-5)
  }
})

test('Marin · adjoining ways and perpendicular crossings do not inherit the motorway crown',()=>{
  const f=new LocalFrame(gate.lon,gate.lat),tile=f.tileAt(0,0)
  const pose=f.tileTransform(tile),match=gateAxis(tile,f.tileGroundSize(tile))
  const point=(r,t)=>{
    const {x,z}=at(r,t)
    return {x:(x-pose.x)/pose.scale,z:(z-pose.z)/pose.scale}
  }
  assert.ok(match([point(4,0),point(4,12)])?.gate)
  assert.equal(match([point(4,0),point(7,0)]),undefined)
  assert.equal(match([point(4,0),point(26,20)]),undefined)
  assert.equal(match([point(-25,0),point(-25,40)]),undefined)
})

test('Marin · both traffic directions clear the girders, barrier and lamp standards',async t=>{
  const {goldenGate}=await load('visuals/bridges')
  const {Structure}=await load('visuals/structure')
  const structure=new Structure()
  goldenGate(structure,survey)
  let members=0
  for(const {matrix:m} of Object.values(structure.components())){
    for(let i=0;i<m.length;i+=16){
      members++
      // Sample the section corners as well as the midpoint. A diagonal
      // passing through a carriageway can have two clear endpoints.
      for(const u of [-.5,0,.5])for(const v of [-.5,0,.5])for(const w of [-.5,0,.5]){
        const at=j=>m[i+12+j]+u*m[i+j]+v*m[i+4+j]+w*m[i+8+j]
        const station=at(2)
        if(station< -1298||station>1218)continue
        const r=Math.abs((at(0)-gateMedian(station))/gateStretch(station))
        if(r<.17||r>9.02)continue
        const h=at(1)-gateCrown(survey,station)
        assert.ok(h<.417||h>5.6,'member '+i/16+' intrudes at '+[station,r,h])
      }
    }
  }
  t.diagnostic(members+' members')
})

// A vertical ray against only the 8.88 m asphalt. Index by northing to
// avoid testing thousands of unrelated triangles on every wheel sample.
function asphalt(tiles){
  const rows=new Map()
  for(const {tile,pose} of tiles){
    const {positions:p,indices,roadInfo:info}=tile.meshes.roads
    const vertex=k=>[pose.x+pose.scale*p[k],p[k+1],pose.z+pose.scale*p[k+2]]
    for(let i=0;i<indices.length;i+=3){
      const k=indices[i]*3
      if(info[k+2]!==0||Math.abs(info[k]-8.88)>.001)continue
      const a=vertex(k),b=vertex(indices[i+1]*3),c=vertex(indices[i+2]*3)
      const dx=b[0]-a[0],dz=b[2]-a[2],ex=c[0]-a[0],ez=c[2]-a[2]
      const det=dx*ez-dz*ex
      if(Math.abs(det)<1e-6)continue
      const high=Math.max(a[2],b[2],c[2])+.002
      for(let row=Math.floor((Math.min(a[2],b[2],c[2])-.002)/8);row*8<=high;row++){
        if(!rows.has(row))rows.set(row,[])
        rows.get(row).push({a,b,c,dx,dz,ex,ez,det})
      }
    }
  }
  return (x,z,y)=>{
    let gap=Infinity
    for(const {a,b,c,dx,dz,ex,ez,det} of rows.get(Math.floor(z/8))||[]){
      const u=((x-a[0])*ez-(z-a[2])*ex)/det
      const v=((z-a[2])*dx-(x-a[0])*dz)/det
      if(u<-.0002||v<-.0002||u+v>1.0002)continue
      gap=Math.min(gap,Math.abs(y-a[1]-(b[1]-a[1])*u-(c[1]-a[1])*v))
    }
    return gap
  }
}

test('US 101 · both approaches meet the road mesh, including inside the two terrain blends',t=>{
  const f=new LocalFrame(gate.lon,gate.lat)
  const grade=Grade.at(f,false,true),arc=unpackDistrict(raw('atlas'))
  const tiles=new Map()
  for(let station=-1430;station<1340;station+=12)for(const side of [-20,0,20]){
    const {x,z}=at(gateMedian(station)+side,station),id=f.tileAt(x,z),key=id.x+'/'+id.y
    if(tiles.has(key))continue
    const size=f.tileGroundSize(id),sourceId={x:id.x>>1,y:id.y>>1,z:14}
    const bytes=arc.get((sourceId.y<<14)+sourceId.x).slice().buffer
    const tile=buildLive({id,size,marine:true,source:'archive',sourceId,bytes})
    tiles.set(key,{tile,id,pose:f.tileTransform(id)})
  }
  const gap=asphalt(tiles.values())
  const index=new RoadIndex({onCenterlines(cb){
    for(const {tile,id} of tiles.values())cb({type:'load',tile:id,source:'archive',lines:tile.centerlines})
    return ()=>{}
  }},f)
  t.after(()=>index.dispose())
  const level=(h,x,z)=>grade.elevation(x,z)+elevated(h.crossing,x,z)+roadSurfaceY(h.line.roadClass,h.line.layer)
  let worst=0,slope=0,count=0,total=0
  for(const h of index.segments()){
    if(!h.crossing?.gate)continue
    total+=h.length
    assert.ok(h.length<5.02)
    let last
    for(let j=0;j<=10;j++){
      const x=h.ax+(h.bx-h.ax)*j/10,z=h.az+(h.bz-h.az)*j/10
      const y=level(h,x,z)
      if(j)slope=Math.max(slope,10*Math.abs(y-last)/h.length)
      last=y
      for(const bias of [-3.2,-.95,0,.95,3.2]){
        const u=x+bias*h.tz,v=z-bias*h.tx
        worst=Math.max(worst,gap(u,v,level(h,u,v)))
        count++
      }
    }
  }
  t.diagnostic(JSON.stringify({worst,slope,total,count}))
  assert.ok(total>5400&&count>59000)
  assert.ok(slope<.045&&worst<.007)
  for(const side of [-1,1]){
    const road=new RoadConstraint(index,1.12)
    const heading=side===1?-gate.yaw:Math.PI-gate.yaw
    const p=at(4.6*side,side*920)
    let q=road.step({...p,heading,vx:0,vz:0},0)
    const speed=412/3.6
    for(let i=0;i<7600;i++){
      q=road.step({...q,vx:-s*side*speed,vz:-c*side*speed},.27/speed)
      assert.ok(road.road?.crossing?.gate&&!q.sliding)
      assert.ok(Math.abs(Math.hypot(q.vx,q.vz)-speed)<.001)
    }
    assert.ok(Math.hypot(q.x-p.x,q.z-p.z)>2051.9)
  }
})
