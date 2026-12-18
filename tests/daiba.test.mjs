import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'
import { Group,PerspectiveCamera,Vector3,Box3,Matrix4 } from 'three'
import { probe } from './visibility.mjs'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {BAY_CIRCUITS,departureByName}=await load('core/cities')
const {tokyoBay,alignment,circuitPair,datum}=await load('map/daiba')
const {CameraRig}=await load('core/cameraRig')
const {expressTile}=await load('workers/expressTile')
const {elevated,moveAxis,separated}=await load('map/eastRiver')
const {exposure}=await load('map/bayBridge')
const {bayTerrain}=await load('visuals/bayBasin')
const {buildings}=await load('visuals/daiba/city')
const {metro,platforms,gauge}=await load('visuals/daiba/transit')
const {Yurikamome,schedule}=await load('visuals/daiba/yurikamome')
const {spanModel,mainCable}=await load('visuals/daiba/suspension')
const {survey}=await load('visuals/daiba/ground')
const {make}=await load('visuals/daiba/build')
const {buffers,unpack}=await load('visuals/assembly')
const {roadSurfaceY}=await load('map/roadSurface')
const {rainbow,shibaura}=circuitPair()
const rail=metro()
const close=(a,b,err=.01)=>assert.ok(Math.abs(a-b)<err,a+' vs '+b)
const bytes=name=>Uint8Array.from(gunzipSync(readFileSync('src/data/atlas/daiba/'+name+'.bin'))).buffer

test('Tokyo Bay · the two signed circuits, train and suspension axes share their crown',()=>{
  for(const {circuit,lon,lat} of BAY_CIRCUITS){
    assert.equal(departureByName(circuit).driveSide,1)
    const course=circuitPair()[circuit],frame=new LocalFrame(lon,lat)
    const origin=datum(frame),first=course.rows[course.grid]
    close(origin.x+first.x*origin.scale,0,.023)
    close(origin.z+first.z*origin.scale,0,.023)
    assert.ok(course.at(course.length-1e-6).u>course.end-.01)
    for(const row of course.rows){
      close(row.s,course.station(row.u))
      close(1,Math.hypot(row.tx,row.tz))
      assert.ok(row.width>5.69&&Math.abs(row.slope)<.148)
    }
  }
  for(const u of [-285,0,285]){
    const p=rail.at(rail.station(u)),a=alignment(u)
    close(p.x,a.x,.017);close(p.z,a.z,.017)
    const top=rainbow.at(rainbow.station(1818+u))
    const opposite=rainbow.at(rainbow.station(11524-u))
    const low=shibaura.at(shibaura.station(1979+u))
    close(top.y,p.y+9.37,.134)
    close(top.y,opposite.y,.135)
    close(low.y,p.y,.14)
    assert.ok(mainCable(u)>top.y+4.91)
  }
})

test('Tokyo Bay · clipped station, width and travel stay aligned in two rebased frames',()=>{
  for(const [name,r] of Object.entries(circuitPair())){
    let count=0,fragments=0,paint=0
    const origin=tokyoBay.tileAt(0,0)
    const seen=new Set()
    for(let j=-5;j<=3;j++)for(let i=-3;i<=5;i++){
      const id={z:15,x:origin.x+i,y:origin.y+j},size=tokyoBay.tileGroundSize(id)
      const job={requestId:4,id,size}
      const g=expressTile(job,name)
      const plan=expressTile({...job,planOnly:true},name)
      const list=g.centerlines
      assert.deepEqual(plan.centerlines,list)
      assert.equal(plan.meshes.roads,undefined)
      if(g.meshes.roads){
        const data=g.meshes.roads
        assert.equal(data.roadInfo[1],74)
        assert.equal(data.uvs.length,data.positions.length*2/3)
        paint+=data.indices.length/6
      }
      const base=tokyoBay.tileTransform(id)
      for(const line of list){
        count++
        const axis=line.crossing,row=axis.viaduct
        assert.equal(line.id,name+'/'+row.phase)
        assert.equal(line.oneWay,1)
        if(!line.startNode||!line.endNode)fragments++
        seen.add(row.phase)
        const a=moveAxis(axis,base.x,base.z,base.scale)
        const P=r.rows[row.phase],Q=r.rows[(row.phase+1)%r.rows.length]
        close(P.y,elevated(a,P.x,P.z)+roadSurfaceY(line.roadClass,line.layer),.00008)
        close(Q.y,elevated(a,Q.x,Q.z)+roadSurfaceY(line.roadClass,line.layer),.00008)
        close(exposure(a,Q).compact,Q.compact,.00016)
        close(P.z*a.east-P.x*a.south+a.transverse,0,.001)
        const b=moveAxis(a,-2176,1990,1.00041)
        const x=Q.x*1.00041-2176,z=Q.z*1.00041+1990
        close(elevated(a,Q.x,Q.z),elevated(b,x,z),.00005)
        close(z*b.east-x*b.south+b.transverse,0,.001)
      }
    }
    assert.equal(paint,rainbow.rows.length+shibaura.rows.length)
    assert.equal(seen.size,r.rows.length)
    assert.ok(count>seen.size&&fragments>16)
    const axis=phase=>({viaduct:{phase,count:r.rows.length}})
    assert.equal(separated(axis(0),axis(r.rows.length-1),0,0),false)
    assert.equal(separated(axis(0),axis(2),0,0),true)
  }
})

test('Tokyo Bay · chase, cockpit and miniature cameras do not depend on the SF transverse offset',()=>{
  for(const line of [rainbow,shibaura]){
    const p=line.rows[line.grid]
    const cam=new PerspectiveCamera(55,1.6,.19,2190)
    const rig=new CameraRig(cam)
    for(const mode of ['chase','cockpit','tiltshift']){
      rig.setMode(mode)
      for(const a of [p,...line.rows.filter((_,i)=>i%8===0)]){
        // Without a transverse coordinate, an older cached centreline
        // must still be safe to inspect under an overhead structure.
        const axis={east:a.tx,south:a.tz,offset:-a.x*a.tx-a.z*a.tz,
          viaduct:{level:a.y,rise:a.slope,low:1,approach:0,shelter:a.covered,change:0}}
        const drive=b=>{
          rig.crossing=b
          const aim=Math.atan2(a.tx,-a.tz)
          rig.follow(new Vector3(a.x,a.y,a.z),aim,.05,true,17,1,a.width)
          assert.ok(Number.isFinite(cam.position.lengthSq()+cam.quaternion.w))
          assert.ok(cam.position.y-a.y>.08&&cam.position.y-a.y<6.41)
        }
        drive(axis)
        drive({...axis,transverse:a.x*a.tz-a.z*a.tx})
      }
    }
  }
})

test('Yurikamome · trains stop for platform release and change heading per coach',()=>{
  assert.equal(platforms.length,6)
  close(rail.length,7050,2)
  for(const dir of [-1,1]){
    const service=schedule(rail,dir)
    let time=0
    close(service.at(service.centre).s,rail.station(0))
    for(const leg of service.legs.slice(0,6)){
      const at=time+leg.run
      for(const time of [at+.1,at+8,at+15.89]){
        const stop=service.at(time)
        close(stop.s,leg.to)
        assert.equal(stop.speed,0)
        assert.equal(stop.doors,Math.abs(time-at-8)<.2?1:0)
        assert.ok(gauge(rail.at(stop.s).u)>2.53)
      }
      time=at+16
    }
    for(let t=0;t<service.time;t+=.11)assert.ok(service.at(t).speed<16.67)
  }
  const group=new Group(),cars=new Yurikamome(group,{value:.9})
  const cam=new PerspectiveCamera(87,1.58,.34,2300)
  cam.position.set(104,53,14)
  cam.lookAt(-200,50,-103)
  cam.updateMatrixWorld()
  let previous
  const mesh=group.children[0],matrix=new Matrix4(),origin=new Vector3()
  for(let i=0;i<16;i++){
    cars.update(1.5,true)
    cars.prepareView(cam)
    assert.ok(mesh.count>=3)
    mesh.getMatrixAt(0,matrix)
    const current=origin.setFromMatrixPosition(matrix).clone()
    if(previous)assert.ok(current.distanceTo(previous)>1)
    previous=current
  }
  cars.dispose()
  assert.equal(group.children.length,0)
})

test('Tokyo Bay · no punched-out anchor, exhibition hall or skyline data corruption',()=>{
  const raw=bytes('parkway')
  const {trees,roads,parking,quays}=survey(raw)
  assert.ok(trees.length>51000&&roads.length>39000&&parking.length>27000&&quays.length>4000)
  assert.throws(()=>survey(raw.slice(0,-12)))
  for(const name of ['streets','towers']){
    const raw=bytes(name)
    const shell=buildings(raw)
    assert.ok(shell.getAttribute('position').count>65000)
    assert.ok(shell.index.count>190000)
    assert.throws(()=>buildings(raw.slice(0,-10)))
    shell.dispose()
  }
  const g=bayTerrain(bytes('water'))
  const cast=probe(g)
  for(const line of [rainbow,shibaura]){
    for(let s=0;s<line.length;s+=13.91){
      const a=line.at(s)
      const hit=cast(a.x,301,a.z,0,-328,0)
      assert.ok(hit&&hit.point.y<0&&hit.point.y>=-4.39,'terrain across road at '+s)
    }
  }
  g.dispose()
})

/** Rigorous sweep through all three corridors. Group oriented supports
 * by plan cell, then transform each sample into the individual local
 * unit box. Testing world AABBs alone rejects many safe sloping beams. */
function volumes(matrices){
  const grid=new Map(),key=(x,z)=>Math.floor(x/18)*4096+Math.floor(z/18)
  const corners=new Box3(),mat=new Matrix4(),v=new Vector3()
  for(const matrix of matrices)for(let i=0;i<matrix.length;i+=16){
    mat.fromArray(matrix,i)
    assert.ok(Number.isFinite(mat.determinant())&&Math.abs(mat.determinant())>1e-10)
    corners.min.setScalar(-.5)
    corners.max.setScalar(.5)
    corners.applyMatrix4(mat)
    const box={inverse:mat.clone().invert(),low:corners.min.y,high:corners.max.y}
    for(let j=Math.floor(corners.min.x/18);j<=corners.max.x/18;j++)
      for(let k=Math.floor(corners.min.z/18);k<=corners.max.z/18;k++){
        const id=j*4096+k
        if(!grid.has(id))grid.set(id,[])
        grid.get(id).push(box)
      }
  }
  return (a,lateral,h)=>{
    const x=a.x-a.tz*lateral,z=a.z+a.tx*lateral,y=a.y+h
    for(const b of grid.get(key(x,z))??[]){
      if(y>b.high||y<b.low)continue
      v.set(x,y,z).applyMatrix4(b.inverse)
      if(Math.max(Math.abs(v.x),Math.abs(v.y),Math.abs(v.z))<.499){
        assert.fail('Obstruction at '+JSON.stringify([a.u,lateral,h,x,y,z]))
      }
    }
  }
}

test('Tokyo Bay · transferable deck, train gauge and car envelopes clear every bridge bent',t=>{
  const data=make({part:'decks',bytes:bytes('parkway')})
  const parts=buffers(data),original=data.components.prism.matrix
  const kit=unpack(structuredClone(data,{transfer:parts}))
  assert.equal(original.byteLength,0)
  const root=new Group(),frame=spanModel(root,{value:0})
  const elements=kit.components
  const fits=volumes([...root.children.map(o=>o.instanceMatrix.array),elements.prism.matrix,elements.pipe.matrix])
  const deck=kit.meshes.map(probe)
  let sampled=0
  for(const line of [rainbow,shibaura,rail]){
    const train=line===rail
    for(let s=0;s<line.length;s+=1.186){
      const a=line.at(s)
      const v=train?gauge(a.u)+1.239:a.width*.5-.182
      for(const h of train?[.463,1.416,3.48]:[.347,1.18,2.083,3.548]){
        for(const side of [-1,1]){
          for(let k=0;k<4;k++){
            fits(a,side*(train?v-k*.731:v*(1-k/3)),h)
            sampled++
          }
        }
        if(h<1&&train)continue
        for(const cast of deck){
          const hit=cast(a.x+a.tz*v,a.y+h,a.z-a.tx*v,-2*a.tz*v,0,2*a.tx*v)
          if(hit)assert.fail('Crossing at '+JSON.stringify([a.u,h,hit]))
        }
      }
    }
  }
  const cam=new PerspectiveCamera(57,1.7,.34,2400)
  cam.position.set(100,120,10);cam.lookAt(0,57,0);cam.updateMatrixWorld()
  root.updateMatrixWorld()
  frame.update(1,true)
  frame.prepareView(cam)
  assert.ok(root.children.every(o=>o.count>0))
  t.diagnostic('Cleared '+sampled+' positions against '+(elements.prism.matrix.length+elements.pipe.matrix.length)/16+' instances plus the main span')
  frame.dispose()
  assert.equal(root.children.length,0)
  for(const mesh of kit.meshes)mesh.dispose()
})

test('Port of Tokyo · full hull envelopes clear both caissons, the coast and all opposing lanes',async t=>{
  const {sailing,fairways,ships,shipping}=await load('visuals/daiba/shipping')
  const sea=bayTerrain(bytes('water'))
  const test=probe(sea)
  let near=Infinity,steps=0
  for(let i=0;i<ships.length;i++){
    const {lane,length,width}=ships[i],{r,near:north,far,speed}=fairways[lane]
    const lap=2*(far-north+Math.PI*r)/speed
    const start=sailing(i,0)
    assert.ok(start.sub(sailing(i,lap)).length()<1e-9)
    for(let time=0;time<lap;time+=2.37){
      const {x,y:z,z:dx,w:dz}=sailing(i,time)
      close(Math.hypot(dx,dz),1,1e-7)
      for(const fore of [-1,0,1])for(const port of [-1,1]){
        const a=x+.5*length*fore*dx+.5*width*port*dz
        const b=z+.5*length*fore*dz-.5*width*port*dx
        const h=test(a,6,b,0,-16,0)
        assert.ok(h&&Math.abs(h.point.y+4.37)<.05,JSON.stringify([a,b,h]))
        for(const [e,s] of [[-250.707,-167.44],[279.725,40.386]])near=Math.min(near,Math.hypot(e-a,s-b))
        steps++
      }
      for(let j=0;j<i;j++){
        const p=sailing(j,time)
        assert.ok(Math.hypot(x-p.x,z-p.y)>54)
      }
    }
  }
  assert.ok(near>56)
  const root=new Group(),v=shipping(root,{value:1})
  const camera=new PerspectiveCamera(65,1.6,.2,1250)
  camera.position.set(0,34,0)
  camera.lookAt(-93,0,-249)
  camera.updateMatrixWorld()
  v.update(0,true);v.prepareView(camera)
  const [mesh]=root.children
  assert.ok(mesh.visible&&mesh.geometry.index.count>4600)
  let events=0
  for(const obj of [mesh.material,mesh.geometry])obj.addEventListener('dispose',()=>events++)
  v.dispose()
  assert.equal(events,2)
  assert.equal(root.children.length,0)
  sea.dispose()
  t.diagnostic('Tide samples '+steps+' · closest to a tower centre '+near.toFixed(1)+' m')
})
