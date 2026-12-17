import { test,after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'
import { Scene,Group } from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {ROAD_TRIPS}=await load('core/cities')
const {LocalFrame}=await load('core/geo')
const {Grade,installRelief}=await load('map/grade')
const {decodeRelief,vegetationAt,FIELD_SIZE}=await load('map/terrainDecode')
const {atMile,Habitat}=await load('map/habitat')
const {landscapeY,Landscape,terrainRings}=await load('visuals/landscape')
const {stand}=await load('visuals/groves')
const {surfField,pacific}=await load('visuals/pacific')
const {viaduct}=await load('visuals/viaducts')
const {bendSigns}=await load('visuals/scenicSigns')
const near=(a,b,d=.001)=>assert.ok(Math.abs(a-b)<d,`${a} != ${b}`)
function chart(id) {
  const city=ROAD_TRIPS.find(d=>d.id===id)
  const frame=new LocalFrame(city.lon,city.lat)
  const buffer=Uint8Array.from(gunzipSync(readFileSync('src/data/relief/'+id+'.bin'))).buffer
  const relief=decodeRelief(id,buffer)
  installRelief(relief)
  const grade=Grade.at(frame),sheet=new Habitat(id)
  return {frame,relief,buffer,grade,sheet}
}
const coast=chart('bixby'),pass=chart('iroha')

test('terrain decoder rejects an incomplete chart, a bad delta and a displaced one-metre road inset',()=>{
  const {buffer,relief}=pass
  assert.equal(relief.inset.levels.length,1184*576)
  assert.equal(coast.relief.inset,undefined)
  assert.throws(()=>decodeRelief('iroha',buffer.slice(1)),/length/)
  const bad=buffer.slice(0)
  for(let k=0;k<10;k+=2)new DataView(bad).setInt16(k,32000,true)
  assert.throws(()=>decodeRelief('iroha',bad),/height/)
  const moved=buffer.slice(0)
  new DataView(moved).setInt16(moved.byteLength-8-2*1184*576,0,true)
  assert.throws(()=>decodeRelief('iroha',moved),/inset/)
})

test('calibrated ground fields share the centreline coordinates and both sun directions',()=>{
  for(const {relief} of [coast,pass]){
    assert.equal(relief.ecology.length,FIELD_SIZE**2*4)
    const levels=[new Set(),new Set(),new Set(),new Set()]
    for(let i=0;i<relief.ecology.length;i++)levels[i%4].add(relief.ecology[i])
    assert.equal(levels[0].size,64)
    assert.ok(levels[1].size>56)
    for(const id of [2,3]) assert.deepEqual([...levels[id]].sort((a,b)=>a-b),[0,85,170,255])
    for(const x of [-30000,0,8,99,6144,7000]){
      const green=vegetationAt(relief,x,-x)
      assert.ok(green>=0&&green<=1)
    }
  }
  // A dense patch of coastal vegetation, the adjoining turnout and
  // the open Pacific. The last must also lie below the water surface.
  assert.ok(vegetationAt(coast.relief,-40,-30)>.66)
  assert.ok(vegetationAt(coast.relief,0,0)<.48)
  near(vegetationAt(coast.relief,-540,300),0)
  assert.ok(coast.grade.ground(-540,300)<0)
})

test('terrain and road charts register across tile seams and floating origin changes',()=>{
  for(const {grade,frame,sheet} of [pass,coast]){
    for(const line of sheet.roads.filter(r=>r.main)){
      for(let m=0;m<line.length;m+=23.41){
        const {x,z}=atMile(line,m)
        if(Math.max(Math.abs(x),Math.abs(z))>1570)continue
        const id=frame.tileAt(x,z),tile=Grade.tile(id,frame.tileGroundSize(id))
        const t=frame.tileTransform(id)
        near(grade.elevation(x,z),tile.elevation((x-t.x)/t.scale,(z-t.z)/t.scale))
        near(landscapeY(grade,x,z),grade.ground(x,z))
      }
    }
    const f=new LocalFrame(frame.toGeo(0,0).lon,frame.toGeo(0,0).lat)
    const pin=f.toGeo(212.63,-119.65)
    f.rebaseIfNeeded(2045,410)
    const {x,z}=f.toLocal(pin.lon,pin.lat)
    near(Grade.at(f).elevation(x,z),grade.elevation(212.63,-119.65),1e-5)
  }
})

test('stitched DEM rings have a single oriented surface and no open edges except at the far boundary',()=>{
  for(const step of [1,4]){
    const n=16
    const {indices,vertices:p}=terrainRings(step,n)
    const edges=new Set()
    for(let i=0;i<indices.length;i+=3){
      const [a,b,c]=indices.slice(i,i+3).map(x=>x*2)
      assert.ok((p[b+1]-p[a+1])*(p[c]-p[a])>(p[b]-p[a])*(p[c+1]-p[a+1]))
      for (const [s,e] of [[a,b],[b,c],[c,a]]) {
        const k=65536*s+e
        if(!edges.delete(e*65536+s)) {
          assert.ok(!edges.has(k))
          edges.add(k)
        }
      }
    }
    assert.equal(edges.size,8*n)
    for(const k of edges) {
      const a=Math.floor(k/65536)
      assert.equal(Math.max(Math.abs(p[a]),Math.abs(p[a+1])),256*n)
    }
  }
})

test('moving the landscape does not rebuild its geometry or textures, reducing quality only replaces one mesh buffer',()=>{
  const scene=new Scene(),terrain=new Landscape(scene,pass.grade)
  terrain.update(0,0,true)
  const [mesh]=scene.children
  const seen=new Set(),watch=obj=>obj.addEventListener('dispose',()=>{assert.ok(!seen.has(obj));seen.add(obj)})
  const images=Object.values(terrain.maps.uniforms).map(u=>u.value).filter(x=>x?.isTexture)
  assert.equal(images.length,5)
  for(const r of [...images,mesh.geometry,mesh.material])watch(r)
  const count=mesh.geometry.index.count
  terrain.update(432,-174,true)
  assert.equal(seen.size,0)
  near(mesh.position.x,432,1e-7)
  terrain.update(432,-174,false,'dusk')
  assert.equal(terrain.maps.uniforms.uLightCycle.value,-1)
  assert.equal(terrain.maps.uniforms.uLandHigh.value,false)
  terrain.update(432,-174,false,'night')
  assert.equal(terrain.maps.uniforms.uLightCycle.value,0)
  assert.ok(mesh.geometry.index.count<count)
  assert.equal(seen.size,1)
  watch(mesh.geometry)
  terrain.dispose()
  assert.equal(seen.size,8)
  assert.equal(scene.children.length,0)
})

test('Highway 1 spans two open ravines, wave attenuation follows the DEM and viaducts release instance buffers',()=>{
  const {sheet,grade,relief}=coast
  const main=sheet.roads.filter(r=>r.main&&r.bridge)
  assert.equal(main.length,2)
  const root=new Group()
  const arches=main.map(line=>{
    const p=atMile(line,line.length*.5)
    assert.ok(grade.elevation(p.x,p.z)-grade.ground(p.x,p.z)>24)
    return viaduct(root,line,grade)
  })
  assert.equal(root.children.length,2)
  assert.ok(root.children.every(m=>m.isInstancedMesh && m.count>240))
  let freed=0
  const count=root.children.length
  for(const m of root.children)m.addEventListener('dispose',()=>freed++)
  for(const a of arches)a.dispose()
  assert.equal(freed,count)
  const shore=surfField(relief.floor)
  const bytes=shore.image.data
  for(let i=0;i<bytes.length;i+=19)assert.equal(bytes[i]===0,relief.floor[i]>.76)
  assert.ok(bytes.includes(4)&&bytes.includes(255))
  shore.dispose()
  const sea=pacific(root,grade)
  sea.update(1,.7,true,true)
  sea.dispose()
  assert.equal(root.children.length,0)
})

test('the 28 real Irohazaka markers are in order on the downhill lanes and every tree respects road clearance',()=>{
  const {sheet,grade}=pass
  const pins=bendSigns(sheet)
  assert.equal(pins.length,28)
  for(const [i,{b,pin,line}] of pins.entries()){
    assert.equal(b.number,i+21)
    assert.equal(line.oneWay,1)
    assert.ok(sheet.margin(pin.x,pin.z)>.52)
  }
  let sampled=0
  for(const [x,z] of [[0,0],[3,-4],[5,-3],[-2,-1],[7,0],[10,-1]]){
    const group=stand(sheet,grade,x,z)
    assert.deepEqual(group,stand(sheet,grade,x,z))
    for(const p of group){
      assert.ok(sheet.margin(p.x,p.z)>=p.r-.251)
      assert.ok(p.height>5)
      sampled++
    }
  }
  assert.ok(sampled>90)
})

test('all convex road mirrors share one lathed two-finish mesh, which releases its geometry and buffers',async()=>{
  const {bendMirrors,reflector}=await load('visuals/bendMirrors')
  const geometry=reflector(),{normal,polish,position}=geometry.attributes
  assert.ok(polish.array.includes(1)&&polish.array.includes(0))
  assert.ok(position.getZ(0)-position.getZ(288)>.09)
  for(let i=0;i<normal.count;i++)near(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i)),1)
  geometry.dispose()
  const root=new Group()
  const release=bendMirrors(root,bendSigns(pass.sheet).map(s=>({...s.pin,y:122,yaw:0,tilt:.1})))
  assert.equal(root.children.length,1)
  const [mesh]=root.children
  assert.equal(mesh.count,28)
  const freed=[]
  for(const o of [mesh,mesh.geometry,mesh.material])o.addEventListener('dispose',()=>freed.push(o))
  release.dispose()
  assert.equal(root.children.length,0)
  assert.equal(freed.length,3)
})

test('explicit Mock is a flat demo grid even with an already loaded mountain survey',async()=>{
  const {buildMock}=await load('workers/decode')
  const frame=pass.frame,id=frame.tileAt(0,0)
  const {centerlines,meshes}=buildMock({id,size:frame.tileGroundSize(id),source:'mock',flatGrid:true})
  assert.ok(centerlines.length>12)
  assert.ok(centerlines.some(line=>line.width===22))
  const y=meshes.roads.positions.filter((_,i)=>i%3===1)
  assert.ok(y.every(v=>Math.abs(v)<2))
})

test('close leaves are folded geometry and the distant canopy reuses one fixed-size batch',async()=>{
  const {twigs,treeLineShape}=await load('visuals/botany')
  const broad=twigs(),low=twigs(true),clump=treeLineShape()
  assert.ok(broad.index.count>3000*3&&low.index.count>250*3)
  assert.ok(clump.index.count<20*3)
  for(const item of [broad,low,clump]){
    const attrs=item.attributes,n=attrs.position.count
    for(const attr of Object.values(attrs)){
      assert.equal(attr.count,n)
      assert.ok(attr.array.every(Number.isFinite))
    }
    assert.ok(item.index.array.every(i=>i<n))
    item.dispose()
  }
  const {woodlandHorizon}=await load('visuals/treeLine')
  const {PerspectiveCamera,Texture}=await import('three')
  const parent=new Group(),eye=new PerspectiveCamera(),shared=new Texture()
  const ridge=woodlandHorizon(parent,pass.sheet,pass.grade,shared)
  ridge.prepareView(eye,true)
  const [mesh]=parent.children
  const matrix=mesh.instanceMatrix,n=mesh.count
  assert.ok(n>25&&n<=matrix.count)
  ridge.prepareView(eye,false)
  assert.equal(mesh.count,0)
  ridge.prepareView(eye,true)
  assert.equal(mesh.instanceMatrix,matrix)
  assert.equal(mesh.count,n)
  let disposed=0
  for(const r of [mesh,mesh.geometry,mesh.material])r.addEventListener('dispose',()=>disposed++)
  shared.addEventListener('dispose',()=>disposed++)
  ridge.dispose()
  assert.equal(disposed,3)
  assert.equal(parent.children.length,0)
  shared.dispose()
})

test('bolt heads and reciprocal reflectors stay outside the collision width in the graded road mesh',async()=>{
  const {TileBuilder}=await load('workers/geometry')
  for(const site of [pass,coast]){
    const id=site.frame.tileAt(0,0),size=site.frame.tileGroundSize(id)
    const tile=new TileBuilder(size,id)
    tile.road([{x:4,z:50},{x:107,z:50}],{class:site===coast?'primary':'trunk',width:8,lanes:2,id:'section'})
    const {meshes,centerlines}=tile.finish(id,'live')
    assert.deepEqual(Object.keys(meshes),['roads'])
    const {positions,roadInfo,normals}=meshes.roads
    let front=0,back=0
    for(let k=0;k<roadInfo.length;k+=3){
      if(roadInfo[k+2]!==4)continue
      assert.ok(Math.abs(positions[k+2]-50)>centerlines[0].width*.5+.3)
      if(normals[k]>.97)front++
      if(normals[k]<-.97)back++
    }
    assert.ok(front>=56)
    assert.equal(front,back)
  }
})

function southFaces(mesh){
  const {vertices:p,indices}=mesh,bins=new Map()
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3
    const x0=Math.min(p[a],p[b],p[c]),x1=Math.max(p[a],p[b],p[c])
    const z0=Math.min(p[a+2],p[b+2],p[c+2]),z1=Math.max(p[a+2],p[b+2],p[c+2])
    for(let j=z0>>5;j<=z1>>5;j++)for(let k=x0>>5;k<=x1>>5;k++){
      const id=256*j+k
      if(!bins.has(id))bins.set(id,[])
      bins.get(id).push(i)
    }
  }
  return (x,z)=>{
    for (const i of bins.get((x>>5)+(z>>5)*256)||[]){
      const a=indices[i]*3,b=indices[i+1]*3,c=indices[i+2]*3
      const ax=p[a],az=p[a+2],bx=p[b]-ax,bz=p[b+2]-az,cx=p[c]-ax,cz=p[c+2]-az
      const det=bx*cz-bz*cx
      const u=((x-ax)*cz-(z-az)*cx)/det,v=((z-az)*bx-(x-ax)*bz)/det
      if(u>=-1e-7 && v>=-1e-7 && u+v<=1.0000001)return p[a+1]*(1-u-v)+p[b+1]*u+p[c+1]*v
    }
    return Infinity
  }
}

test('the laser-derived coast joins its horizon without an open seam or a triangle above the carriageway',async()=>{
  const {headlands}=await load('visuals/landscape')
  const {grade,sheet,relief,buffer}=coast,mesh=relief.coast
  const g=headlands(mesh),pos=g.attributes.position,idx=g.index.array
  const edges=new Map()
  const add=(i,j)=>{
    const key=Math.min(i,j)*pos.count+Math.max(i,j)
    edges.set(key,(edges.get(key)||0)+1)
  }
  let area=0
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i],b=idx[i+1],c=idx[i+2]
    add(a,b);add(b,c);add(c,a)
    const det=(pos.getZ(b)-pos.getZ(a))*(pos.getX(c)-pos.getX(a))-(pos.getX(b)-pos.getX(a))*(pos.getZ(c)-pos.getZ(a))
    assert.ok(det>0)
    area+=det*.5
  }
  assert.equal(area,16384**2)
  for(const [key,n] of edges){
    if(n===2)continue
    assert.equal(n,1)
    const i=Math.floor(key/pos.count),j=key%pos.count
    assert.ok(Math.abs(pos.getX(i)+pos.getX(j))===16384||Math.abs(pos.getZ(i)+pos.getZ(j))===16384)
  }
  g.dispose()
  const sample=southFaces(mesh)
  let count=0,deep=0
  for(const line of sheet.roads.filter(l=>!l.tunnel)){
    for(let m=0;m<line.length;m+=1.75)for(const k of [-.996,0,.996]){
      const {x,z}=atMile(line,m,k*line.half)
      if(Math.max(Math.abs(x),Math.abs(z))>1560)continue
      const dy=sample(x,z)-grade.elevation(x,z)
      assert.ok(dy<.04)
      if(dy< -65)deep++
      count++
    }
  }
  assert.ok(count>21000&&deep>0)
  const corrupt=buffer.slice(0)
  new DataView(corrupt).setUint16(buffer.byteLength-2,65535,true)
  assert.throws(()=>decodeRelief('bixby',corrupt),/cliff triangle/)
  const scene=new Scene(),ground=new Landscape(scene,grade)
  ground.update(-10,46,true)
  const near=scene.children[0],a=near.position.clone()
  ground.update(410,115,true)
  assert.ok(a.equals(near.position))
  assert.equal(near.geometry.index.count,idx.length)
  ground.update(410,115,false)
  assert.ok(near.geometry.index.count<idx.length)
  assert.ok(a.distanceTo(near.position)>300)
  ground.dispose()
  assert.equal(scene.children.length,0)
})

test('High fidelity rock and tree anchors lie on the displayed survey, even between driving grid points',async()=>{
  const {foothold,onCliff}=await load('map/foothold')
  const {shelves}=await load('visuals/understory')
  const {grade,sheet,relief}=coast
  const mesh=relief.coast,v=mesh.vertices
  let inspected=0,gap=0
  for(let i=0;i<v.length;i+=3){
    const x=v[i],y=v[i+1],z=v[i+2]
    near(onCliff(mesh,x,z),y)
    if(Math.max(Math.abs(x),Math.abs(z))>1450)continue
    near(foothold(grade,x,z,true),y)
    near(foothold(grade,x,z,false),grade.ground(x,z))
    gap=Math.max(gap,Math.abs(y-grade.ground(x,z)))
    inspected++
  }
  assert.ok(inspected>35000&&gap>12)
  assert.equal(onCliff(mesh,2500,100),undefined)
  const hits=shelves(sheet,grade)
  for(const band of [7,9])assert.ok(hits.filter(p=>p.band===band).length>20)
  for(const p of hits){
    assert.ok(sheet.margin(p.x,p.z)>=12&&grade.clearance(p.x,p.z)>=21)
    assert.ok(Math.abs(foothold(grade,p.x,p.z,true)-p.y)<(p.band===9?3:p.h))
  }
  assert.deepEqual(shelves(pass.sheet,pass.grade),[])
})

test('photogrammetry meshes have complete topology, unit normals and no external materials',async()=>{
  const {rockKit}=await load('visuals/scans')
  for(const shore of [true,false]){
    const rocks=rockKit(shore)
    assert.equal(rocks.length,shore?7:4)
    for(const g of rocks){
      const {position:p,normal,color}=g.attributes
      assert.equal(p.count,color.count)
      assert.ok(g.index.count%3===0&&g.index.count<=1600*3)
      assert.ok(Math.max(...g.index.array)<p.count)
      assert.ok(p.array.every(k=>Math.abs(k)<=1))
      for(let j=0;j<p.count;j++)near(Math.hypot(normal.getX(j),normal.getY(j),normal.getZ(j)),1)
      g.dispose()
    }
  }
})

test('late scan decodes cannot repopulate a released scene or leak across Fast toggles',async t=>{
  const {finish}=await load('visuals/finish')
  const images=[]
  const previous=globalThis.Image
  t.after(()=>{if(previous)globalThis.Image=previous;else delete globalThis.Image})
  globalThis.Image=class {
    constructor(){images.push(this)}
    removeAttribute(name){delete this[name]}
  }
  const surface=finish('rock.jpg','Test finish')
  surface.enable(true)
  surface.enable(true)
  const late=images[0].onload
  surface.enable(false)
  assert.equal(images[0].src,undefined)
  surface.enable(true)
  late()
  assert.equal(surface.ready.value,false)
  assert.equal(surface.map.value,null)
  images[1].onload()
  assert.equal(surface.ready.value,true)
  let released=0
  surface.map.value.addEventListener('dispose',()=>released++)
  surface.enable(false)
  surface.enable(true)
  images[2].onload()
  surface.map.value.addEventListener('dispose',()=>released++)
  surface.dispose()
  surface.dispose()
  surface.enable(true)
  assert.equal(images.length,3)
  assert.equal(surface.map.value,null)
  assert.equal(released,2)
  const missing=finish('unavailable','Test miss')
  missing.enable(true)
  images[3].onerror()
  missing.enable(true)
  assert.equal(missing.ready.value,false)
  assert.equal(images.length,4)
  missing.dispose()
})

test('offshore mesh uses an unbroken positively wound strip and a stable directional spectrum on both settings',async()=>{
  const {swell,waveGrid}=await load('visuals/swell')
  const a=swell(),b=swell()
  assert.deepEqual(a.image.data,b.image.data)
  const pixels=a.image.data
  let sum=0,activity=0,crests=0
  for(let i=0;i<pixels.length;i+=4){
    sum+=pixels[i]
    activity+=Math.abs(pixels[i+1]-127)
    crests+=Number(pixels[i+3]>100)
  }
  near(sum/65536,127.5,.1)
  assert.ok(activity/65536>12&&crests>900&&crests<10000)
  a.dispose();b.dispose()
  for(const high of [true,false]){
    const g=waveGrid(coast.relief,high)
    const {position:p,insolation:q}=g.attributes,t=g.index.array
    assert.ok(p.count<=(high?40000:9000))
    assert.ok(q.count===p.count&&q.array.every(n=>n>=0&&n<=1))
    assert.ok(q.array.includes(0)&&q.array.includes(1))
    let total=0
    for(let i=0;i<t.length;i+=3){
      const [u,v,w]=[t[i],t[i+1],t[i+2]]
      const area=(p.getZ(v)-p.getZ(u))*(p.getX(w)-p.getX(u))-(p.getX(v)-p.getX(u))*(p.getZ(w)-p.getZ(u))
      assert.ok(area>0)
      total+=area
    }
    near(total*.5,23500**2,.1)
    g.dispose()
  }
  const root=new Group()
  const sea=pacific(root,coast.grade),mesh=root.children[0]
  const disposed=new Set()
  const watch=o=>o.addEventListener('dispose',()=>{assert.ok(!disposed.has(o));disposed.add(o)})
  for(const u of ['uDist','uWaves','uWind'])watch(mesh.material.uniforms[u].value)
  watch(mesh.material);watch(mesh.geometry)
  sea.update(.1,0,false,true)
  watch(mesh.geometry)
  sea.update(.1,0,false,true)
  assert.equal(disposed.size,1)
  sea.update(.1,.52,true,false)
  watch(mesh.geometry)
  sea.dispose()
  assert.equal(disposed.size,7)
  assert.equal(root.children.length,0)
})

test('lodges split the roof at a ridge, close the overhang and foundations and skip all shopfronts',async()=>{
  const {TileBuilder}=await load('workers/geometry')
  const measurements=[]
  for(const site of [pass,coast]){
    const id=site.frame.tileAt(0,0),size=site.frame.tileGroundSize(id)
    const tile=new TileBuilder(size,id)
    tile.building([[{x:-10,z:20},{x:12,z:20},{x:12,z:31},{x:8,z:31},{x:8,z:27},{x:-10,z:27}]],5)
    const {meshes,plan}=tile.finish(id,'live')
    assert.ok(plan.length>0)
    assert.deepEqual(Object.keys(meshes),['buildings'])
    const {positions,uvs,indices,normals,wallStarts}=meshes.buildings
    assert.ok(positions.every(Number.isFinite))
    assert.equal(wallStarts,undefined)
    assert.ok(uvs.some((v,i)=>i%2&&v<-255))
    assert.ok(uvs.every((v,i)=>i%2===0||v<0))
    assert.ok(indices.length>320)
    let pitched=0,soffit=0,clip=0
    for(let i=0;i<positions.length;i+=3){
      const x=positions[i],z=positions[i+2],ny=normals[i+1]
      assert.ok(x>=0 && x<size && z>15 && z<35)
      if(x===0)clip++
      if(ny>.6 && ny<.999)pitched++
      if(ny<-.6)soffit++
    }
    assert.ok(clip>5 && pitched>8 && soffit>3)
    measurements.push(positions.length)
  }
  assert.notEqual(...measurements)
})

test('surveyed buildings exclude a crown-sized border without removing their land cover',async()=>{
  for(const [site,x,z] of [[coast,-233,13],[pass,-171,51]]) {
    assert.equal(site.sheet.cover(x,z),5)
    for(const u of [-8,0,8])for(const v of [-8,0,8])assert.ok(site.sheet.garden(x+u,z+v))
    let woods=0
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const grove=stand(site.sheet,site.grade,Math.floor(x/60)+i,Math.floor(z/60)+j)
      for(const tree of grove) {
        assert.ok(!site.sheet.garden(tree.x,tree.z))
        woods++
      }
    }
    assert.ok(woods>2)
  }
})

test('US 163 · both tyre tracks and shoulders cross the 41 km lidar / DEM triangulation without clipping',async()=>{
  const {relief,grade,sheet,buffer}=chart('monument')
  const {foothold}=await load('map/foothold')
  const v=relief.mesas.vertices,f=relief.mesas.indices
  assert.ok(v.length>150_000 && v.length<65536*3 && f.length<130000*3)
  assert.equal(buffer.byteLength<4_000_000,true)
  assert.throws(()=>decodeRelief('monument',buffer.slice(0,-2)))
  near(grade.elevation(0,0),67.625)
  let count=0,max=0,sd=0,slope=0,area=0,bluff=false
  for(let i=0;i<f.length;i+=3) {
    const a=3*f[i],b=3*f[i+1],c=3*f[i+2]
    const twice=(v[b+2]-v[a+2])*(v[c]-v[a])-(v[b]-v[a])*(v[c+2]-v[a+2])
    assert.ok(twice>0)
    area+=twice*.5
    if(v[a]<-6200 && v[a+2]>5200 && v[a+1]>461)bluff=true
  }
  assert.equal(area,40960**2)
  assert.ok(bluff)
  for(const line of sheet.roads) if(line.main)for(let i=0;i<line.length;i+=1.74){
    const ps=[-4.93,-1.79,0,1.79,4.93].map(offset=>atMile(line,i,offset))
    if(Math.max(Math.abs(ps[2].x),Math.abs(ps[2].z))>3700)continue
    for(const p of ps){
      const {x,z}=p
      count++
      const a=grade.elevation(x,z),b=foothold(grade,x,z,true)
      max=Math.max(max,Math.abs(a-b))
      slope=Math.max(slope,Math.abs(grade.rise(x,z,p.dx,p.dz,4)))
    }
    sd=Math.max(sd,Math.abs(grade.elevation(ps[0].x,ps[0].z)-grade.elevation(ps[4].x,ps[4].z))*.1)
  }
  assert.ok(count>22000)
  assert.ok(max<.035 && sd<.035 && slope<.105)
})

test('US 163 · the grade continues past the finish, through the lidar seam and onto the global datum',async()=>{
  const {frame,relief,grade,sheet}=chart('monument')
  const {onCliff}=await load('map/foothold')
  const {soapweed,saltbush,desertRoad}=await load('visuals/desert')
  const vertices=relief.mesas.vertices.slice(),surface={vertices,indices:relief.mesas.indices}
  // A driver at the seam sees a blend weight of exactly one inside 800 m.
  for(let i=0;i<vertices.length;i+=3) {
    const x=vertices[i],z=vertices[i+2]
    if(Math.max(Math.abs(x),Math.abs(z))>=4096)vertices[i+1]=grade.elevation(x,z)
  }
  let samples=0
  for(const line of sheet.roads)if(line.main)for(let d=0;d<line.length;d+=1.3)for(const edge of [-4.94,0,4.94]){
    const {x,z,dx,dz}=atMile(line,d,edge),radius=Math.max(Math.abs(x),Math.abs(z))
    if(radius<3700)continue
    if(radius<=4096){
      near(grade.elevation(x,z),onCliff(surface,x,z),.01)
      samples++
    }
    assert.ok(Math.abs(grade.rise(x,z,dx,dz))<.085)
  }
  assert.ok(samples>2000)
  for(let k=-4064;k<4096;k+=7.67)for(const s of [-4096,4096]){
    near(grade.elevation(k,s-.001),grade.elevation(k,s+.001),.002)
    near(grade.elevation(s-.001,k),grade.elevation(s+.001,k),.002)
  }
  assert.ok(grade.elevation(-4096,3658)>112)
  assert.ok(grade.elevation(-5519,4823)>25)
  near(grade.elevation(-7168,5823),0,1e-7)
  const y=grade.elevation(-5203,4473)
  frame.rebaseIfNeeded(-5203,4473)
  near(Grade.at(frame).elevation(0,0),y)
  const id=frame.tileAt(0,0),r=frame.tileTransform(id)
  near(Grade.tile(id,frame.tileGroundSize(id)).elevation(-r.x/r.scale,-r.z/r.scale),y)
  const highway=desertRoad(sheet,grade)
  assert.equal(highway.geometry.attributes.across.count,highway.geometry.attributes.position.count)
  assert.ok(highway.geometry.attributes.across.count>2500)
  for(const g of [soapweed(true),soapweed(false),saltbush(),highway.geometry]) {
    assert.ok(g.attributes.normal.array.every(Number.isFinite))
    assert.ok(g.index.count>45)
    g.dispose()
  }
  highway.material.dispose()
})

test('woody scrub uses explicit folded sprigs up close and a compact second mesh at range',async()=>{
  const {dryShrub}=await load('visuals/sprigs')
  const near=dryShrub(true),far=dryShrub(false)
  assert.equal(near.index.count/3,1904)
  assert.equal(far.index.count/3,142)
  for(const g of [near,far]) {
    for(const key of ['position','normal','color']){
      const a=g.attributes[key]
      assert.ok(a.array.every(Number.isFinite))
      assert.equal(a.count,g.attributes.position.count)
    }
    g.computeBoundingBox()
    const {min,max}=g.boundingBox
    assert.ok(min.y>-.02 && max.y>1 && max.y<1.38)
    assert.ok(g.index.array.every(i=>i<g.attributes.position.count))
    assert.equal(g.attributes.uv,undefined)
    g.dispose()
  }
})

test('ground shade is stable at rest, survives a rebase, skips mirrors and releases the mask exactly once',async()=>{
  const {SoilShade,plant}=await load('visuals/soilShade')
  const {PerspectiveCamera,Vector3,InstancedMesh,Matrix4}=await import('three')
  const field=new SoilShade(),camera=new PerspectiveCamera(),root=new Group()
  const rock=new InstancedMesh(undefined,undefined,1)
  root.add(rock)
  rock.setMatrixAt(0,new Matrix4().makeScale(3,2,3))
  plant(rock,.681,197)
  field.setSun(new Vector3(1,1,1),'day',1)
  camera.updateMatrixWorld()
  field.receive(camera,root)
  const texture=field.map.value,bytes=texture.image.data,version=texture.version
  assert.equal(bytes.length,512*512)
  const packed=bytes.slice()
  assert.ok(bytes.some(n=>n>173))
  let disposed=0
  texture.addEventListener('dispose',()=>disposed++)
  root.position.z=camera.position.z=-2500
  camera.updateMatrixWorld()
  field.receive(camera,root)
  assert.equal(field.map.value,texture)
  assert.equal(texture.version,version)
  assert.deepEqual(packed,bytes)
  camera.layers.set(2)
  field.receive(camera,undefined)
  assert.equal(disposed,0)
  camera.layers.set(0)
  field.setSun(new Vector3(1,1,-1),'night',0)
  field.receive(camera,root)
  assert.ok(texture.version>version)
  assert.ok(bytes.some((n,i)=>n<packed[i]))
  field.release();field.release()
  assert.equal(field.frame.value.z,0)
  assert.equal(field.map.value,null)
  assert.equal(disposed,1)
  rock.geometry.dispose();rock.material.dispose();rock.dispose()
})
