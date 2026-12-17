import {test,after} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createServer} from 'vite'
import {Scene,Group,Vector3,PerspectiveCamera} from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {DEPARTURES}=await load('core/cities')
const {LocalFrame}=await load('core/geo')
const {Grade,installRelief}=await load('map/grade')
const {decodeRelief}=await load('map/terrainDecode')
const {passRoads}=await load('map/scenicRoads')
const {onCliff}=await load('map/foothold')
const {hotel,toPass,toInn,hotelFootprint,SWISS_WIDTH}=await load('map/belvedere')
const {Masonry}=await load('visuals/masonry')
const {Landscape}=await load('visuals/landscape')
const {huts}=await load('workers/chalets')
const {paceNotes,roadReading,surveyRoute}=await load('game/roadbook')
const {reliefPixels}=await load('ui/reliefMap')
const site=DEPARTURES.find(d=>d.id==='furka')
const frame=new LocalFrame(site.lon,site.lat)
const source=gunzipSync(readFileSync('src/data/relief/furka.bin'))
const survey=decodeRelief('furka',source.buffer.slice(source.byteOffset,source.byteOffset+source.byteLength))
installRelief(survey)
const grade=Grade.at(frame)
const {alps}=survey

test('Route 19 · sparse ride heights and TIN meet within one quantisation step down the central pass',()=>{
  const tiles=[...passRoads(frame)]
  assert.equal(tiles.length,20)
  let max=0,checked=0,spans=0,bridges=0,crest=-Infinity,valley=Infinity
  for(const {tile,lines} of tiles) {
    const p=frame.tileTransform(tile)
    for(const line of lines){
      spans++
      assert.equal(line.width,SWISS_WIDTH)
      if(line.brunnel==='bridge')bridges++
      for(let i=0;i<line.points.length;i+=2){
        const x=p.x+line.points[i]*p.scale,z=p.z+line.points[i+1]*p.scale
        const y=grade.elevation(x,z)
        assert.ok(Number.isFinite(y))
        crest=Math.max(crest,y)
        valley=Math.min(valley,y)
        if(Math.max(Math.abs(x),Math.abs(z))>2600)continue
        checked++
        max=Math.max(max,Math.abs(y-onCliff(alps,x,z)))
      }
    }
  }
  assert.equal(spans,58)
  assert.ok(bridges>0 && checked>=700)
  assert.ok(max<=.063,`${max} m seam`)
  assert.ok(crest>197 && valley< -469 && Math.abs(grade.elevation(0,0)-36)<.1)
  assert.ok(survey.inset.levels.length<250000)
})

test('Belvédère · footprint, rotunda and the surveyed village have independent geometry',()=>{
  for(const [x,z] of hotel.mask){
    const q=toPass(x,z),p=toInn(q.x,q.z)
    assert.ok(Math.hypot(x-p.x,z-p.z)<.0001)
  }
  assert.ok(hotelFootprint(grade,[toPass(-20,0),toPass(-16,1),toPass(-20,1)]))
  assert.equal(hotelFootprint(grade,[toPass(9,12),toPass(11,12),toPass(11,8)]),false)
  assert.ok(hotel.drum[2]>5 && hotel.drum[2]<5.4)
  const houses=huts()
  assert.equal(houses.length,31)
  assert.ok(houses.some(o=>o.faces.length>400 && o.base< -450))
  for(const {faces,roof,vertices,rings} of houses){
    assert.ok(roof>0 && roof<faces.length && roof%3===0 && faces.length%3===0)
    assert.ok(faces.every(i=>i>=0 && i<vertices.length))
    assert.ok(rings.length && rings.every(r=>r.length>=3 && r.every(i=>i<vertices.length)))
  }
})

test('Belvédère · displaced stone geometry leaves real window openings and releases both buffers and material',()=>{
  const batch=new Masonry(),group=new Group()
  batch.wall([0,0,6,0],0,4,0xffffff,[{u:2,y:2,w:1,h:2}])
  const model=batch.build(group),{geometry:g,material:m}=group.children[0]
  let disposed=0,projected=0,depth=0
  for(const item of [g,m])item.addEventListener('dispose',()=>disposed++)
  const idx=g.index.array,p=g.attributes.position
  const a=new Vector3(),b=new Vector3(),c=new Vector3()
  for(let i=0;i<idx.length;i+=3){
    a.fromBufferAttribute(p,idx[i]);b.fromBufferAttribute(p,idx[i+1]);c.fromBufferAttribute(p,idx[i+2])
    const u=(a.x+b.x+c.x)/3,v=(a.y+b.y+c.y)/3
    assert.ok(Math.abs(u-2)>=.5||Math.abs(v-2)>=1)
    depth=Math.max(depth,Math.abs(a.z))
    projected+=Math.abs(b.sub(a).cross(c.sub(a)).z)*.5
  }
  assert.ok(depth>.01 && Math.abs(projected-22)<.001)
  model.dispose()
  assert.equal(disposed,2)
  assert.equal(group.children.length,0)
})

test('Terrain · all visible sample faces survive oblique, far, reverse and narrow projections in one persistent buffer',()=>{
  const scene=new Scene(),land=new Landscape(scene,grade),camera=new PerspectiveCamera(46,1.56,.1,900)
  land.update(0,0,true)
  scene.updateMatrixWorld()
  const mesh=scene.children[0],geometry=mesh.geometry,index=geometry.index
  const pos=geometry.attributes.position,src=alps.indices,n=pos.count
  const key=(a,i)=>(a[i]*n+a[i+1])*n+a[i+2]
  const p=new Vector3(),q=new Vector3()
  for(let j=0;j<5;j++){
    camera.position.set(12,42,19)
    camera.lookAt(12+Math.sin(j*1.25),41.93,19+Math.cos(j*1.25))
    camera.fov=j===4?29:46
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld(true)
    land.prepareView(camera)
    const version=index.version,count=geometry.drawRange.count
    assert.ok(count<src.length*.75 && count>1000)
    land.update(0,0,j%2===0)
    land.prepareView(camera)
    assert.equal(geometry.index,index)
    assert.equal(version,index.version)
    const submitted=new Set()
    for(let i=0;i<count;i+=3)submitted.add(key(index.array,i))
    assert.equal(submitted.size,count/3)
    let visible=0
    for(let i=0;i<src.length;i+=51){
      p.set(0,0,0)
      for(let k=i;k<i+3;k++)p.add(q.fromBufferAttribute(pos,src[k]))
      p.multiplyScalar(1/3).applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse)
      if(p.z>=-.1)continue
      p.applyMatrix4(camera.projectionMatrix)
      if(Math.abs(p.x)>1||Math.abs(p.y)>1)continue
      assert.ok(submitted.has(key(src,i)),`cut face ${i/3} in camera ${j}`)
      visible++
    }
    assert.ok(visible>50)
  }
  land.dispose()
  assert.equal(scene.children.length,0)
})


test('Roadbook · rates signed changes over metres and ignores very short tile cuts',()=>{
  function make(direction,cuts=0) {
    const path=[]
    const add=(x,z)=>{
      const t=path.at(-1),s=t?t.s+Math.hypot(x-t.x,z-t.z):0
      path.push({x,z,s,y:.34})
    }
    add(0,64)
    for(let n=0;n<=80;n++){
      const a=Math.PI*n/80
      const x=direction*16*(1-Math.cos(a)),z=-16*Math.sin(a)
      if(cuts&&n%3===0){
        const p=path.at(-1)
        add(p.x+.97*(x-p.x),p.z+.97*(z-p.z))
      }
      add(x,z)
    }
    add(direction*32,64)
    return {path,length:path.at(-1).s}
  }
  for(const d of [-1,1]){
    const smooth=paceNotes(make(d)),cut=paceNotes(make(d,true))
    assert.equal(smooth.length,1)
    assert.equal(cut.length,1)
    const [n]=cut
    assert.ok(Math.abs(n.degrees-180)<2 && Math.abs(n.degrees-smooth[0].degrees)<.001)
    assert.equal(n.side,d>0?'right':'left')
    assert.equal(n.rating,0)
    assert.ok(n.entry<n.apex && n.end>n.apex)
    const profile=surveyRoute(make(d),grade)
    assert.ok(roadReading(profile,-50).next)
    assert.equal(roadReading(profile,500).next,undefined)
    assert.equal(surveyRoute(make(d)),undefined)
  }
})

test('Mountain chart · hillshade is stable, opaque in the playable centre and feathered at the edge',()=>{
  const px=reliefPixels(survey),size=769
  assert.equal(px.length,4*size*size)
  assert.equal(px[3],0)
  assert.equal(px[(384*size+384)*4+3],255)
  const hues=new Set()
  for(let i=268;i<500;i+=3)for(let j=268;j<500;j+=4)hues.add(px[(i+j*size)*4+1])
  assert.ok(hues.size>48)
})
