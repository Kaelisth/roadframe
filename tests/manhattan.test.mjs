import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { gunzipSync } from 'node:zlib'
import { readFileSync } from 'node:fs'
import { PerspectiveCamera,Scene } from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=n=>server.ssrLoadModule('/src/'+n+'.ts')
const {LocalFrame}=await load('core/geo')
const {DEPARTURES}=await load('core/cities')
const {blocksOf,districtOf}=await load('map/manhattan')
const {readBlocks}=await load('workers/manhattan')
const {PlotIndex}=await load('workers/plotIndex')
const {unpackDistrict}=await load('map/archive')
const {assemble}=await load('workers/assemble')
const {skylineMesh,Horizon}=await load('visuals/horizon')
const {buildBorough}=await load('visuals/borough')
const read=file=>Uint8Array.from(gunzipSync(readFileSync('src/data/'+file+'.bin'))).buffer
const surveys=['midtown','downtown'].map(id=>blocksOf(read('city/'+id)))
const frames=['new-york','brooklyn'].map(name=>{
  const {lon,lat}=DEPARTURES.find(d=>d.id===name)
  return new LocalFrame(lon,lat)
})

test('city tiles preserve elevations, eaves, stair steps, courtyards and the same corners across boundaries',()=>{
  const buildings=new Map()
  let repeats=0,roofHoles=0,walls=0
  for(const [i,blocks] of surveys.entries()){
    const frame=frames[i]
    for(const [key,bytes] of blocks){
      const id={z:15,x:key%32768,y:key>>15}
      assert.equal(districtOf(id),i?'downtown':'midtown')
      const t=frame.tileTransform(id)
      readBlocks(bytes.slice().buffer,frame.tileGroundSize(id),b=>{
        const {vertices:v,bin,top,eave,sides,plots}=b
        const a=v[0],x=t.x+a.x*t.scale,z=t.z+a.z*t.scale
        const previous=buildings.get(bin)
        if(previous){
          assert.ok(Math.hypot(x-previous.x,z-previous.z)<.045)
          assert.equal(top,previous.top)
          repeats++
          return
        }
        buildings.set(bin,{x,z,top,measured:b.measured,design:b.modelled,points:v.length,finishes:b.finishes})
        assert.ok(eave>0 && eave<=top)
        for(const plot of plots)roofHoles+=plot.length-1
        if(b.measured||b.modelled)assert.equal(Math.max(...v.map(p=>p.y)),top)
        for(let j=0;j<sides.length;j+=2){
          assert.ok(v[sides[j]].y<v[sides[j+1]].y)
          walls++
        }
      })
    }
  }
  // Brooklyn and the old survey overlap by one building. Preserve
  // every Manhattan BIN and make sure the carousel remains separate.
  assert.equal(buildings.size,6891)
  assert.equal([...buildings.keys()].filter(b=>b>3000000).length,1248)
  assert.ok(!buildings.has(3413769))
  assert.equal([...buildings.values()].filter(b=>b.measured).length,6466)
  assert.ok(roofHoles>=5&&repeats>200&&walls>161000)
  const freedom=buildings.get(1088469)
  assert.ok(freedom.design&&Math.abs(freedom.top-541.3)<.02&&freedom.points>700)
  assert.deepEqual([...new Set(freedom.finishes)].sort(),[1,2,3,5])
  assert.equal(buildings.get(1036156).measured,true) // Chrysler
  assert.equal(buildings.get(1090825).top,427)
  assert.ok(buildings.get(1023728).points>120)
  assert.ok(!buildings.has(1015862)) // separately modelled Empire State
})

test('footprint replacement leaves the interior court and neighbouring parcels intact',()=>{
  const index=new PlotIndex(930)
  const ring=(x,z,l,w=l)=>[{x,z},{x:x+l,z},{x:x+l,z:z+w},{x,z:z+w}]
  index.add([ring(12,53,91),ring(20,70,36)])
  assert.equal(index.replaces([ring(11.23,52.4,92)]),true)
  assert.equal(index.replaces([ring(21,71,32)]),false)
  assert.equal(index.replaces([ring(101,55,20)]),false)
  index.add([ring(-34,803,40)])
  assert.equal(index.replaces([ring(0,805,6,35)]),true)
  assert.throws(()=>blocksOf(Uint8Array.of(1,1,1,1).buffer))
  assert.throws(()=>readBlocks(new Uint16Array([1,1,1,1994,3]).buffer,900,()=>{}))
})

test('the actual Times Square road graph survives a damaged optional 3D section and the good section carries all facade eras',()=>{
  const frame=frames[0],id=frame.tileAt(0,0),sourceId={z:14,x:id.x>>1,y:id.y>>1}
  const bytes=unpackDistrict(read('atlas/new-york')).get((sourceId.y<<14)+sourceId.x).slice().buffer
  const buildings=surveys[0].get(id.y*32768+id.x).slice().buffer
  const job={id,sourceId,source:'archive',size:frame.tileGroundSize(id),bytes,buildings}
  const tile=assemble(job)
  assert.ok(tile.surveyCount>900)
  const mesh=tile.meshes.buildings
  assert.ok(mesh.indices.length>200000)
  assert.ok(mesh.positions.every(Number.isFinite))
  assert.ok(mesh.indices.every(i=>i*3<mesh.positions.length))
  const ages=new Set()
  for(let i=3;i<mesh.facade.length;i+=4)ages.add(mesh.facade[i]>>>14)
  assert.equal(ages.size,4)
  const fallback=assemble({...job,buildings:buildings.slice(0,-2)})
  assert.ok(!fallback.surveyCount&&fallback.meshes.buildings.positions.length)
  assert.deepEqual(tile.centerlines,fallback.centerlines)
  // Pavement clips change with the new building outlines. The centre lines
  // and driving permissions must be identical even where a pavement narrows.
  assert.ok(fallback.meshes.roads.indices.length>10000)
  assert.equal(tile.source,'archive')
})

test('the river view shares the city download, suppresses the old WTC box, culls behind the camera and releases both buffers',async()=>{
  const old=skylineMesh('brooklyn'),frame=frames[1],abort=new AbortController()
  const tower=await buildBorough(frame,surveys[1],old.material.uniforms,abort.signal)
  const {mesh}=tower
  const pos=frame.toLocal(-74.013174,40.713009)
  assert.ok(tower.covers(pos.x,pos.z,541))
  assert.ok(!tower.covers(0,0,43))
  assert.equal(tower.blocks.length,487)
  const geometry=mesh.geometry,attr=geometry.getAttribute('position')
  assert.ok(attr.count>80000)
  assert.ok(geometry.index.array.every(i=>i<attr.count))
  const camera=new PerspectiveCamera(63,1.75,.3,2050)
  camera.position.set(0,20,0)
  camera.lookAt(pos.x,140,pos.z)
  camera.updateMatrixWorld()
  mesh.updateMatrixWorld()
  tower.prepare(camera)
  const front=geometry.drawRange.count
  assert.ok(front>130000)
  const firstView=new Set(geometry.index.array.subarray(0,front))
  camera.lookAt(-pos.x,100,-pos.z)
  camera.updateMatrixWorld()
  tower.prepare(camera)
  // Facing away from Manhattan now reveals the Brooklyn bank. The
  // geometry seen in the first direction must still disappear.
  const opposite=geometry.index.array.subarray(0,geometry.drawRange.count)
  assert.ok(opposite.length>8000)
  assert.ok(opposite.filter(i=>firstView.has(i)).length<front*.02)
  let disposed=0
  for(const resource of [geometry,mesh.material])resource.addEventListener('dispose',()=>disposed++)
  tower.dispose()
  assert.equal(disposed,2)
  abort.abort()
  assert.equal(await buildBorough(frame,surveys[1],old.material.uniforms,abort.signal),undefined)
  old.dispose();old.geometry.dispose();old.material.dispose()
})

test('an asynchronous skyline cannot resurrect the previous city after teleport',async()=>{
  const scene=new Scene()
  let resolve
  const district=()=>new Promise(f=>{resolve=f})
  const horizon=new Horizon(scene,frames[1],{district})
  horizon.update('brooklyn',0,0,'night','clear')
  assert.equal(scene.children.length,1)
  const request=horizon.building
  horizon.update('',0,0,'day','clear')
  assert.ok(request.signal.aborted)
  resolve(surveys[1])
  await new Promise(r=>setTimeout(r,10))
  assert.equal(scene.children.length,0)
  horizon.dispose()
})

test('shared Brooklyn grade applies to both carriages, never to Water Street, and follows origin shifts',async()=>{
  const {RoadIndex}=await load('map/roadIndex')
  const {elevated,riseAt,crossingIn,separated}=await load('map/eastRiver')
  const {buildLive}=await load('workers/decode')
  const city=DEPARTURES.find(d=>d.id==='brooklyn')
  const frame=new LocalFrame(city.lon,city.lat)
  const home=frame.tileAt(0,0)
  const archive=unpackDistrict(read('atlas/brooklyn'))
  let update
  const index=new RoadIndex({onCenterlines(fn){update=fn;return ()=>{}}},frame)
  let lines=0
  for(let x=home.x-1;x<=home.x+1;x++)for(let y=home.y-1;y<=home.y+1;y++){
    const id={x,y,z:15},sourceId={x:x>>1,y:y>>1,z:14}
    const bytes=archive.get((sourceId.y<<14)+sourceId.x).slice().buffer
    const tile=buildLive({id,size:frame.tileGroundSize(id),bytes,source:'archive',sourceId,planOnly:true})
    for(const line of tile.centerlines)if(line.crossing){
      if(line.crossing.deck){
        assert.equal(line.name,'Manhattan Bridge')
        continue
      }
      assert.equal(line.name,'Brooklyn Bridge')
      lines++
    }
    update({tile:id,type:'load',source:'archive',lines:tile.centerlines})
  }
  assert.ok(lines>=20)
  const hits=index.query(-11,-11,20)
  const street=hits.find(h=>h.line.name==='Water Street')
  const bridge=hits.filter(h=>h.crossing)
  assert.ok(street&&bridge.length>=2)
  for(const h of bridge){
    assert.ok(separated(h.crossing,street.crossing,h.x,h.z))
    assert.ok(elevated(h.crossing,h.x,h.z)>21)
  }
  const a=bridge[0]
  const geo=frame.toGeo(a.x,a.z)
  frame.rebaseIfNeeded(2400,-364)
  // The new reference latitude changes the metres-per-Mercator factor.
  const p=frame.toLocal(geo.lon,geo.lat)
  const b=index.resolve(a.key,p.x,p.z)
  assert.ok(Math.abs(elevated(a.crossing,a.x,a.z)-elevated(b.crossing,b.x,b.z))<.001)
  index.dispose()
  assert.equal(riseAt(-845),0)
  assert.ok(Math.abs(riseAt(0)+.515+5-41.99)<.01)
  assert.equal(riseAt(759),0)
  assert.ok(!crossingIn({z:15,x:10,y:11290},936))
  for(let u=-900;u<900;u++){
    assert.ok(Math.abs(riseAt(u+1)-riseAt(u))<.071)
    assert.ok(Math.abs(riseAt(u-1)+riseAt(u+1)-2*riseAt(u))<.001)
  }
})

test('time-trial tapes keep the bridge altitude and uphill pitch within the existing 12 bytes per sample',async()=>{
  const {Recorder,TapeShelf}=await load('game/shadowRun')
  const first={x:400,z:11,deck:24.2,heading:Math.PI/2,steering:0,braking:false,model:'r4'}
  const recorder=new Recorder(first)
  for(let i=1;i<=40;i++)recorder.take(i*.05,{...first,x:first.x+i,deck:first.deck+.05*i},first)
  const tape=recorder.finish('East River',[1,2])
  assert.equal(tape.data.length,25*16)
  const shelf=new TapeShelf()
  shelf.replace('East River',tape)
  const p=shelf.rival('East River',2).sample(1.55,first)
  assert.ok(Math.abs(p.y-25.75)<.002)
  assert.ok(Math.abs(Math.tan(p.pitch)-.05)<.002)
})

test('Manhattan Bridge · every beam clears the three drivable corridors, including the taper at the anchorages',async()=>{
  // Intersect horizontal scan lines with the three slabs of each oriented
  // member, in its inverse instance transform. A cylinder is conservatively
  // tested as its enclosing prism. Sample to 3.6 m above the tarmac.
  const THREE=await import('three')
  const {eastSide,bridgeLane}=await load('visuals/eastSide')
  const {manhattanRiseAt}=await load('map/eastRiver')

  const port=new THREE.Group()
  const part=eastSide(port)
  const bad=[]
  const {Matrix4}=THREE
  const m=new Matrix4(),inv=new Matrix4()
  let members=0
  for(const o of port.children[0].children){
   if(!o.isInstancedMesh||o.name.startsWith('East River'))continue
   members+=o.count
   for(let i=0;i<o.count;i++){
    o.getMatrixAt(i,m)
    const a=m.elements,ext=(j)=>(Math.abs(a[j])+Math.abs(a[j+4])+Math.abs(a[j+8]))*.5
    const z0=a[14]-ext(2),z1=a[14]+ext(2)
    if(a[13]-ext(1)>44||a[13]+ext(1)<.43)continue
    const e=inv.copy(m).invert().elements
    element:for(const deck of ['lower','east','west']){
     const x0=deck==='lower'?0:deck==='east'?12:-11
     if(Math.abs(a[12]-x0)>ext(0)+8)continue
     const y0=deck==='lower'?.464:.514
     const hi=deck==='lower'?871:deck==='east'?872:914
     const lo=deck==='lower'?-844:deck==='east'?-839:-849
     if(z0>hi||z1<lo)continue
     const pitch=Math.max(1,Math.ceil((z1-z0)/.35))
     for(let p=0;p<pitch;p++){
      const z=z0+(z1-z0)*(p+.5)/pitch
      if(z>hi||z<lo)continue
      const y=y0+manhattanRiseAt(z,deck)
      if(a[13]-ext(1)>y+3.61||a[13]+ext(1)<y)continue
      const x=bridgeLane(z,deck)
      const d=deck==='lower'?5.22:3.94
      height:for(let q=0;q<=12;q++){
       const eye=y+.3*q
       let left=x-d,right=x+d
       for(let k=0;k<3;k++){
         const h=e[k+4]*eye+e[k+8]*z+e[k+12],w=e[k]
         if(Math.abs(w)<1e-8){
           if(Math.abs(h)>.5)continue height
         }else {
           const g=-h/w,half=.5/Math.abs(w)
           left=Math.max(left,g-half)
           right=Math.min(right,g+half)
           if(left>=right)continue height
         }
       }
       bad.push([deck,i,[a[12],a[13],a[14],ext(0),ext(1),ext(2),left,right,z,eye-y].map(v=>+v.toFixed(2))])
       break element
      }
     }
    }
   }
  }
  const consist=port.getObjectByName('East River · two stainless steel trains')
  part.update(.05,.7,true,140)
  assert.ok(consist.count>=10)
  const route=consist.instanceMatrix.array.slice()
  part.update(1,.7,true,140)
  assert.notDeepEqual(route,consist.instanceMatrix.array)
  part.update(.1,.6,false,400)
  assert.equal(consist.visible,false)
  assert.equal(consist.parent.children[0].userData.coarse,true)
  part.dispose()
  assert.equal(port.children.length,0)
  assert.ok(members>8000)
  assert.deepEqual(bad,[])
})

test('three one-way streams stay on their own decks through a scale-changing rebase',async()=>{
  const {RoadIndex}=await load('map/roadIndex')
  const {elevated,separated,manhattanRiseAt}=await load('map/eastRiver')
  const {buildLive}=await load('workers/decode')
  const frame=new LocalFrame(-73.99046114,40.70696374)
  const id=frame.tileAt(0,0),sourceId={z:14,x:id.x>>1,y:id.y>>1}
  const bytes=unpackDistrict(read('atlas/brooklyn')).get(sourceId.y*16384+sourceId.x).slice().buffer
  const raw=buildLive({id,sourceId,bytes,size:frame.tileGroundSize(id),source:'archive',planOnly:true})
  const index=new RoadIndex({onCenterlines(fn){
    fn({tile:id,source:'archive',lines:raw.centerlines,type:'load'})
    return ()=>{}
  }},frame)
  const decks=new Map(index.query(0,0,16).filter(h=>h.crossing?.deck).map(h=>[h.crossing.deck,h]))
  assert.deepEqual([...decks.keys()].sort(),['east','lower','west'])
  assert.equal(decks.get('lower').width.toFixed(2),'10.56')
  const under=decks.get('lower').crossing
  assert.ok(separated(under,decks.get('east').crossing,0,0))
  assert.ok(separated(under,decks.get('west').crossing,0,0))
  const gps=frame.toGeo(0,0)
  frame.rebaseIfNeeded(2892,2306)
  const p=frame.toLocal(gps.lon,gps.lat)
  for(const [d,h]of decks){
    assert.ok(h.line.oneWay)
    const after=index.resolve(h.key,p.x,p.z)
    assert.equal(after.crossing.deck,d)
    assert.ok(Math.abs(elevated(after.crossing,p.x,p.z)-(d==='lower'?39.7996:45.8649))<1e-4)
    assert.equal(manhattanRiseAt(-851,d),0)
    assert.equal(manhattanRiseAt(915,d),0)
    for(let z=-860;z<920;z++)assert.ok(Math.abs(manhattanRiseAt(z+1,d)-manhattanRiseAt(z,d))<.094)
  }
  index.dispose()
})

test('riverfront paving follows both banks and the two city tree charts use their own surveyed centres',async()=>{
  const {quayDeck}=await load('visuals/quays')
  const {inventory}=await load('visuals/avenueTrees')
  const {boroughWoods}=await load('map/woodland')
  for(const [i,area] of boroughWoods.entries()){
    const data=readFileSync(`src/data/atlas/canopy/${area.id}.bin`).toString('base64')
    const trees=inventory({...area,data})
    assert.equal(trees.length,[5411,1473][i])
    assert.ok(trees.every(t=>Math.hypot(t.x,t.z)<=area.radius+.1 && t.r>0 && t.height>1))
  }
  const {geometry,posts,length}=quayDeck()
  assert.ok(length>5610&&length<5700)
  assert.ok(posts>1100)
  const {position,apron,normal}=geometry.attributes
  assert.equal(position.count,apron.count)
  assert.ok(normal.array.every(Number.isFinite)&&position.array.every(Number.isFinite))
  assert.ok(geometry.index.array.every(i=>i<position.count))
  const kinds=new Set(apron.array)
  assert.equal(kinds.size,10)
  geometry.computeBoundingBox()
  assert.ok(geometry.boundingBox.min.y<-5&&geometry.boundingBox.max.y>.1)
  geometry.dispose()
})

test('museum fleet and carousel animate at the waterfront, simplify at a distance and release every mesh',async()=>{
  const {museumShip}=await load('visuals/seaport')
  const {carousel}=await load('visuals/carousel')
  const {quays}=await load('visuals/quays')
  const port=new Scene(),ride=carousel(port),deck=quays(port)
  const ships=[true,false].map(long=>museumShip(port,long))
  const horse=port.getObjectByName('Forty-eight painted horses')
  const frigate=port.getObjectByName('Wavertree · 1885')
  assert.equal(horse.count,48)
  const resources=new Set()
  port.traverse(o=>{
    if(o.isMesh){
      resources.add(o.material)
      resources.add(o.geometry)
      if(o.isInstancedMesh)resources.add(o)
    }
  })
  for(const r of resources)r.addEventListener('dispose',()=>resources.delete(r))
  const step=(dt,high,distance)=>{
    for(const part of [ride,...ships])part.update(dt,.88,high,distance)
    deck.update(.88,high,distance)
  }
  step(.5,true,181)
  assert.ok(horse.visible&&horse.instanceMatrix.array.every(Number.isFinite))
  const transforms=horse.instanceMatrix.array.slice(),firstTide=frigate.position.y
  step(.3,true,181)
  assert.notDeepEqual(transforms,horse.instanceMatrix.array)
  assert.notEqual(frigate.position.y,firstTide)
  const triangles=horse.geometry.index.count
  step(.1,false,181)
  assert.ok(horse.visible&&horse.geometry.index.count<triangles*.25)
  step(.1,false,400)
  assert.equal(horse.visible,false)
  step(.1,false,915)
  assert.equal(frigate.visible,false)
  for(const part of [ride,deck,...ships])part.dispose()
  assert.equal(port.children.length,0)
  assert.equal(resources.size,0)
})

test('bridge lights retain both their arm and pole in Fast, distant and reflection views',async()=>{
  const {eastSide}=await load('visuals/eastSide')
  const root=new Scene(),camera=new PerspectiveCamera()
  const part=eastSide(root)
  const [bars,pipes]=root.children[0].children
  const full=bars.count+pipes.count
  const points=o=>{
    const list=[]
    for(let i=0;i<o.count;i++){
      const a=o.instanceMatrix.array,n=i*16
      list.push({x:a[n+12],y:a[n+13],z:a[n+14],height:a[n+5],glow:o.geometry.attributes.lampAndStone.getX(i)})
    }
    return list
  }
  for(const [layer,high,r]of [[0,false,20],[0,true,492],[0,false,810],[1,true,45]]){
    camera.layers.set(layer)
    part.update(.02,1,high,r)
    for(const mesh of [bars,pipes])mesh.onBeforeRender(null,null,camera)
    const beam=points(bars),post=points(pipes)
    const bulbs=beam.filter(p=>Math.abs(p.glow-4.36)<.01)
    assert.ok(bulbs.length>=80)
    for(const p of bulbs){
      assert.ok(post.some(q=>q.z===p.z&&Math.abs(Math.abs(q.x-p.x)-2.58)<.001&&q.height>6))
      assert.ok(beam.some(q=>q.z===p.z&&Math.abs(Math.abs(q.x-p.x)-1.575)<.001&&Math.abs(q.height-1.61)<.01))
    }
    assert.ok(bars.count+pipes.count<full)
    for(const mesh of [bars,pipes])mesh.onAfterRender()
    assert.equal(bars.count+pipes.count,full)
  }
  part.dispose()
})
