import {after,test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},
  optimizeDeps:{noDiscovery:true,include:[]},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {buildLive,buildMock}=await load('workers/decode')
const {boundaries}=await load('map/seams')
const close=(a,b,e=.001)=>assert.ok(Math.abs(a-b)<=e,`${a} should be within ${e} of ${b}`)

test('a neighbouring shoulder clears the generated block without inventing another junction',async()=>{
  const frame=new LocalFrame(139.7004,35.6595)
  const id=frame.tileAt(0,0),size=t=>frame.tileGroundSize(t),span=size(id)
  const make=fronts=>buildMock({id,source:'mock',size:span,fronts})
  const plain=make()
  for(const [side,dx,dy] of [[0,-1,0],[1,0,-1],[2,1,0],[3,0,1]]){
    const other={x:id.x+dx,y:id.y+dy,z:id.z}
    const n=size(other),w=22
    // A clipped link in a neighbouring grid stays parallel to our
    // boundary. Its centre is one metre away, its verge is on our side.
    const edge=side<2?n-1:1
    const points=new Float32Array(side%2?[0,edge,n,edge]:[edge,0,edge,n])
    const line={points,width:w,id:'',gridLink:true,oneWay:0,layer:0,roadClass:'primary',access:'unspecified',brunnel:''}
    const read=tile=>tile.x===other.x&&tile.y===other.y?{id:other,source:'mock',centerlines:[line]}:undefined
    const fronts=boundaries(id,read,size)
    assert.equal(fronts.length,1)
    const [f]=fronts
    assert.equal(f.side,side)
    assert.equal(f.bufferOnly,true)
    assert.equal(f.entries.length,0)
    assert.equal(f.shoulders.length,1)
    assert.equal(boundaries(id,read,size,fronts),fronts)
    assert.equal(boundaries(id,()=>undefined,size,fronts),fronts)
    const grid=make(fronts)
    assert.deepEqual(grid.centerlines,plain.centerlines)
    const distance=(x,z)=>[x,z,span-x,span-z][side]
    const hits=data=>{
      const {wallStarts,positions:p}=data.meshes.buildings
      const inward=(w/2-1)*span/n
      let count=0
      for(const v of wallStarts)for(const k of [v*3,v*3+6]){
        if(distance(p[k],p[k+2])<inward)count++
      }
      return count
    }
    assert.equal(hits(grid),0)
    if(!side)assert.ok(hits(plain)>0,'the fixture must exercise clipping')
    for(const key of ['lamps','shrubs','trees','signs','crossings']){
      const stride=key==='signs'?6:4,arr=grid.furniture[key]
      for(let k=0;k<arr.length;k+=stride)
        assert.ok(distance(arr[k],arr[k+1])>=(w/2-1)*span/n,key)
    }
    const real=boundaries(id,q=>{
      const data=read(q)
      if(data)return {...data,source:'archive',centerlines:[{...line,id:''}]}
    },size)
    assert.equal(real[0].entries.length,0)
    assert.deepEqual(real[0].shoulders,f.shoulders)
    assert.equal(hits(make(real)),0)
  }
})

test('a glancing San Francisco service road turns away from the last real storefront',async()=>{
  const id={z:15,x:5252,y:12664}
  const size=new LocalFrame().tileGroundSize(id)
  const dx=.07723367,dz=-Math.sqrt(1-dx*dx)
  const entry={fraction:212.7664/size,dx,dz,width:4/size,roadClass:'service',layer:0,brunnel:'',oneWay:0}
  const data=buildMock({id,source:'mock',size,planOnly:true,fronts:[{side:0,entries:[entry]}]})
  const p=data.centerlines.find(l=>l.outlet).points
  close(p[0],0)
  close(p[1],212.7664)
  close(p[2]/Math.hypot(p[2],p[3]-p[1]),dx)
  const z=195.08
  const i=p.findIndex((v,i)=>i%2===1&&v<z)
  assert.ok(i>=3)
  const x=p[i-3]+(p[i-1]-p[i-3])*(z-p[i-2])/(p[i]-p[i-2])
  assert.ok(x>=2.45,'four metre connector across the real wall: '+x)
})

test('Shibuya: seven vehicles leave the elevated road and take the first crossing without a jolt',async t=>{
  const {unpackDistrict}=await load('map/archive')
  const {RoadIndex}=await load('map/roadIndex')
  const {RoadConstraint}=await load('vehicle/roadConstraint')
  const {linkedNetwork}=await load('vehicle/junction')
  const {garage,topSpeed}=await load('vehicle/garage')
  const {TestCar,CAR_HALF_WIDTH}=await load('vehicle/testCar')
  const frame=new LocalFrame(139.6692,35.6412)
  const real={x:29097,y:12907,z:15}
  const grid={...real,x:real.x-1},next={...grid,y:grid.y+1}
  const sourceId={x:real.x>>1,y:real.y>>1,z:14}
  const atlas=unpackDistrict(Uint8Array.from(gunzipSync(readFileSync('src/data/atlas/tokyo.bin'))).buffer)
  const bytes=atlas.get((sourceId.y<<14)+sourceId.x).slice().buffer
  const size=id=>frame.tileGroundSize(id)
  const job=id=>({id,size:size(id),planOnly:true,valley:true,source:'mock'})
  const city=buildLive({...job(real),source:'archive',sourceId,bytes})
  const fronts=boundaries(grid,id=>id.x===real.x&&id.y===real.y?city:undefined,size)
  const links=buildMock({...job(grid),fronts})
  const index=new RoadIndex({onCenterlines(emit){
    for(const data of [city,links,buildMock(job(next))])
      emit({type:'load',tile:data.id,source:data.source,lines:data.centerlines})
    return ()=>{}
  }},frame)
  t.after(()=>index.dispose())
  const link=[...index.segments(grid)].find(h=>
    h.line.outlet&&h.line.roadClass==='motorway'&&h.line.layer===2&&h.line.oneWay===1)
  assert.ok(link)
  const entry=[...index.segments(real)].find(h=>linkedNetwork(h,link))
  assert.ok(entry)
  const original=[globalThis.window,globalThis.document]
  globalThis.window=new EventTarget()
  globalThis.document=Object.assign(new EventTarget(),{createElement:()=>({getContext:()=>({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},
  })})})
  let car
  t.after(()=>{
    car?.dispose()
    for(const [i,k] of ['window','document'].entries()){
      if(original[i])globalThis[k]=original[i]
      else delete globalThis[k]
    }
  })
  car=new TestCar()
  const {tx,tz}=link
  const stats={runs:0,steps:0,maxSpeedLoss:0,maxDeflection:0}
  for(const model of Object.keys(garage))for(const hz of [20,60])for(const side of [-2.6,0,2.6]){
    const speed=topSpeed(model)/3.6
    const heading=Math.atan2(tx,-tz)+.0018
    const x=link.ax-tx*5-tz*side,z=link.az-tz*5+tx*side
    const wall=new RoadConstraint(index,CAR_HALF_WIDTH)
    assert.notEqual(wall.restore({x,z,heading,key:entry.key,source:'archive',layer:2}),undefined)
    car.configure(model,1)
    car.reset(heading)
    car.position.set(x,0,z)
    car.vx=Math.sin(heading)*speed
    car.vz=-Math.cos(heading)*speed
    car.speed=speed
    car.setInput('forward',true)
    const label=`${model} ${hz} Hz, ${side} m`
    let layers=0
    const probe={
      get road(){return wall.road},
      step(m,dt){
        const before=wall.currentLayer
        const q=wall.step(m,dt),h=wall.road
        assert.ok(!q.braking&&!wall.recovering&&h,label)
        if(before!==wall.currentLayer){
          assert.ok(before===2&&wall.currentLayer===0,label)
          layers++
        }
        assert.ok(!h.line.oneWay||h.directionX*q.vx+h.directionZ*q.vz>=0,label)
        assert.ok(Math.hypot(q.x-m.x,q.z-m.z)<=Math.hypot(m.vx,m.vz)*dt+.00003,label)
        const angle=Math.abs(Math.atan2(m.vx*q.vz-m.vz*q.vx,m.vx*q.vx+m.vz*q.vz))*180/Math.PI
        stats.maxDeflection=Math.max(stats.maxDeflection,angle)
        const loss=(speed-Math.hypot(q.vx,q.vz))*3.6
        stats.maxSpeedLoss=Math.max(stats.maxSpeedLoss,loss)
        assert.ok(loss<7&&angle<3,label+' loss '+loss+' yaw '+angle)
        stats.steps++
        return q
      }
    }
    for(let i=0;i<315/speed*hz;i++)car.update(1/hz,probe)
    assert.equal(layers,1)
    assert.ok(wall.road.source==='mock'&&!wall.road.line.gridLink&&wall.road.tz>.999,label)
    assert.ok(car.position.z>z+234,label)
    stats.runs++
  }
  t.diagnostic(JSON.stringify(stats))
})

async function verifyRoundTrip(t,frame,data,next,fronts,tx,tz){
  const {RoadIndex}=await load('map/roadIndex')
  const {RoadConstraint}=await load('vehicle/roadConstraint')
  const {linkedNetwork}=await load('vehicle/junction')
  assert.equal(fronts.flatMap(f=>f.entries).length,1)
  const grid=buildMock({id:next,source:'mock',size:frame.tileGroundSize(next),fronts,planOnly:true})
  const index=new RoadIndex({onCenterlines(send){
    for(const d of [data,grid])send({type:'load',tile:d.id,source:d.source,lines:d.centerlines})
    return ()=>{}
  }},frame)
  t.after(()=>index.dispose())
  const entry=[...index.segments(data.id)].find(h=>h.line.oneWay)
  const links=[...index.segments(next)].filter(h=>linkedNetwork(h,entry))
  assert.equal(links.length,1)
  const g=links[0]
  close(g.tx,tx)
  close(g.tz,tz)
  close(g.width,entry.width)
  assert.equal(g.line.oneWay,1)
  const wall=new RoadConstraint(index,1.12)
  const heading=Math.atan2(tx,-tz)
  let p=wall.step({x:g.ax-4*tx,z:g.az-4*tz,heading,vx:0,vz:0},0)
  for(const sign of [1,-1]){
    for(let i=0;i<40;i++){
      const old=p
      p=wall.step({...p,vx:20*tx*sign,vz:20*tz*sign,steering:.15},.01)
      assert.ok(!p.sliding&&!p.braking&&!wall.recovering)
      close(Math.hypot(p.x-old.x,p.z-old.z),.2)
    }
    assert.equal(wall.road.source,sign===1?'mock':'archive')
  }
}

test('a clipped road through the exact four-tile corner has one diagonal exit with a matched tangent',async t=>{
  const {TileBuilder}=await load('workers/geometry')
  const frame=new LocalFrame(139.7004,35.6595)
  const tile=frame.tileAt(0,0),size=t=>frame.tileGroundSize(t),span=size(tile)
  for(const dx of [-1,1])for(const dy of [-1,1])for(const reverse of [false,true]){
    const x=dx>0?span:0,z=dy>0?span:0
    const tx=dx*3/Math.sqrt(73),tz=dy*8/Math.sqrt(73)
    const points=[-20,20].map(d=>({x:x+tx*d,z:z+tz*d}))
    const b=new TileBuilder(span,undefined,true)
    b.road(reverse?points.reverse():points,{class:'service',oneWay:reverse?-1:1,width:4})
    const data=b.finish(tile,'archive')
    const read=q=>q.x===tile.x&&q.y===tile.y?data:undefined
    const at=(i,j)=>({z:15,x:tile.x+i,y:tile.y+j})
    for(const other of [at(0,dy),at(dx,0)]){
      const edges=boundaries(other,read,size)
      assert.equal(edges.flatMap(f=>f.entries).length,0)
    }
    const next=at(dx,dy),fronts=boundaries(next,read,size)
    assert.ok(fronts.some(f=>f.corner>=4&&f.entries.length===1))
    await verifyRoundTrip(t,frame,data,next,fronts,tx,tz)
  }
})

test('near-tangent cuts have one exit while an uncut road along the seam has none',async t=>{
  const {TileBuilder}=await load('workers/geometry')
  const frame=new LocalFrame(139.7004,35.6595)
  const tile=frame.tileAt(0,0),size=t=>frame.tileGroundSize(t),span=size(tile)
  for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]])for(const sign of [1,-1]){
    const b=new TileBuilder(span,undefined,true)
    // One z14 vector-tile unit of lateral travel in 128 units. The
    // direction is almost parallel but the endpoints straddle the cut.
    const p=(along,cross)=>({x:(.5+dx*.5)*span+dx*cross-dy*along,
      z:(.5+dy*.5)*span+dy*cross+dx*along})
    b.road([p(-64*sign,-.5),p(64*sign,.5)],{class:'minor',width:5,oneWay:1})
    b.road([p(80,0),p(120,0)],{class:'minor',width:5})
    const data=b.finish(tile,'archive')
    const next={z:15,x:tile.x+dx,y:tile.y+dy}
    const fronts=boundaries(next,q=>q.x===tile.x&&q.y===tile.y?data:undefined,size)
    const norm=Math.hypot(1,128)
    await verifyRoundTrip(t,frame,data,next,fronts,(dx-dy*sign*128)/norm,(dy+dx*sign*128)/norm)
  }
})
