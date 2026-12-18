import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import fs from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createServer} from 'vite'
import {Group,Matrix4,PerspectiveCamera,Ray,Texture,Vector3} from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {departureByName}=await load('core/cities')
const {eastStreet,stationSites,streetGeometry}=await load('visuals/meiji')
const {skywalk}=await load('visuals/skywalk')
const read=name=>Uint8Array.from(gunzipSync(fs.readFileSync('src/data/'+name+'.bin'))).buffer
const survey=read('city/meiji')

test('the station preserves measured traffic controls, tree sizes and 16-bit street indices',async()=>{
  const {trees,lamps}=stationSites()
  assert.equal(trees.length,23)
  assert.equal(lamps.length,37)
  assert.ok(trees.every(t=>t.height>7&&t.height<16&&t.r>=1.3&&t.r<=2.6&&t.d>.15))
  assert.ok(lamps.every(l=>l.h>3&&l.h<12&&l.suspended))
  const {geo,bridges,lights,full}=streetGeometry(survey)
  assert.ok(geo.index.array instanceof Uint16Array)
  assert.ok(bridges>2600*3&&lights>bridges+30000*3&&full>lights+30000*3&&full===geo.index.count)
  const {position:p,board}=geo.attributes
  const roles=new Set()
  for(let j=0;j<board.count;j++)roles.add(board.getX(j))
  for(const code of [4,9,14,15,16,19,20,21,23,24,25,26])assert.ok(roles.has(code))
  assert.ok(p.count<65536&&p.count===board.count)
  assert.ok(geo.boundingSphere.radius<400)
  const {meijiPlan}=await load('workers/meiji')
  const {signedArea}=await load('workers/clipping')
  const layers=meijiPlan().map(layer=>layer.reduce((sum,[outline,...holes])=>
    sum+Math.abs(signedArea(outline))-holes.reduce((s,h)=>s+Math.abs(signedArea(h)),0),0))
  const [drive,walk,kerb,white,orange,tactile,caps,drains]=layers
  assert.ok(drive>16000&&walk>6900&&kerb>190)
  assert.ok(white>880&&orange>19&&tactile>215&&caps>19&&drains>265)
  assert.throws(()=>streetGeometry(survey.slice(0,-8)),/Truncated/)
  const bad=survey.slice(0)
  new DataView(bad).setUint16(bad.byteLength-2,65535,true)
  assert.throws(()=>streetGeometry(bad),/Unresolved/)
  geo.dispose()
})

test('a rebase keeps the station LOD tied to the eye, and city changes release or abort every owner',async()=>{
  const root=new Group(),camera=new PerspectiveCamera(),film=new Texture()
  const street=eastStreet(root,async()=>survey,()=>film)
  street.update(3,1,true)
  assert.ok(await street.ready)
  const [mesh]=root.children
  const {geometry,material}=mesh
  const releases=[geometry,material,film].map(object=>{
    const log=[]
    object.addEventListener('dispose',()=>log.push(true))
    return log
  })
  const view=(x,z,h)=>{
    root.position.set(x,0,z)
    root.scale.set(1.002,1,1.002)
    camera.position.set(x+181*1.002,h,z-94*1.002)
    mesh.onBeforeRender(undefined,undefined,camera)
    return geometry.drawRange.count
  }
  const full=view(0,0,3)
  assert.equal(full,geometry.index.count)
  assert.equal(full,view(-2110,189,3))
  street.update(2,.4,false)
  const middle=view(0,0,3),far=view(0,0,310)
  assert.ok(full>middle&&middle>far&&far>0)
  street.update(2,0,true)
  assert.equal(full,view(0,0,3))
  street.dispose()
  street.dispose()
  assert.deepEqual(releases.map(r=>r.length),[1,1,1])
  assert.equal(root.children.length,0)
  let release,signal
  const delayed=eastStreet(root,(_,s)=>new Promise(done=>{signal=s;release=done}),()=>{throw Error('late upload')})
  delayed.dispose()
  assert.ok(signal.aborted)
  release(survey)
  assert.equal(await delayed.ready,false)
  const broken=eastStreet(root,async()=>new ArrayBuffer(0),()=>film)
  assert.equal(await broken.ready,false)
  assert.equal(releases[2].length,2)
  broken.dispose()
  assert.equal(root.children.length,0)
})

/** Cast vertical probes *through the actual decoded triangles*. Checking
 * metadata alone misses solid lower walls in watertight survey geometry,
 * unlit supports, or a rail left on the driving side of the kerb. */
function clearanceGrid(){
  const bins=Array.from({length:472},()=>[])
  const ray=new Ray(undefined,new Vector3(0,1,0))
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),q=new Vector3()
  const row=z=>Math.floor(z+282)
  function add(positions,indices,transform){
    for(let i=0;i<indices.length;i+=3){
      transform(a.fromArray(positions,3*indices[i]))
      transform(b.fromArray(positions,3*indices[i+1]))
      transform(c.fromArray(positions,3*indices[i+2]))
      if(Math.max(a.y,b.y,c.y)<.45||Math.min(a.y,b.y,c.y)>24||
        Math.min(a.x,b.x,c.x)>289||Math.max(a.x,b.x,c.x)<136)continue
      const lo=Math.max(0,row(Math.min(a.z,b.z,c.z)))
      const hi=Math.min(bins.length-1,row(Math.max(a.z,b.z,c.z)))
      if(lo>hi)continue
      const tri={a:a.clone(),b:b.clone(),c:c.clone(),min:Math.min(a.x,b.x,c.x),max:Math.max(a.x,b.x,c.x)}
      for(let k=lo;k<=hi;k++)bins[k].push(tri)
    }
  }
  function roof(x,z){
    ray.origin.set(x,.45,z)
    let y=Infinity
    for(const face of bins[row(z)]){
      if(x>=face.min&&x<=face.max&&ray.intersectTriangle(face.a,face.b,face.c,false,q))y=Math.min(y,q.y)
    }
    return y
  }
  return {add,roof}
}

test('both Meiji-dōri carriageways remain clear below the actual viaducts, railings and street equipment',async()=>{
  const {unpackDistrict,lastColumn,atlasRadius}=await load('map/archive')
  const {blocksOf}=await load('map/manhattan')
  const {buildLive}=await load('workers/decode')
  const {assemble}=await load('workers/assemble')
  const frame=new LocalFrame(),start=departureByName('meiji')
  const p=frame.toLocal(start.lon,start.lat)
  assert.ok(start.id==='tokyo'&&start.driveSide===1&&Math.hypot(p.x-178.485,p.z+84)<.06)
  const grid=clearanceGrid(),matrix=new Matrix4()
  const station=new Group(),deck=skywalk(station)
  assert.equal(station.children.length,2)
  assert.ok(deck.lamps.length>=35&&deck.shade.length>80)
  for(const obj of station.children)for(let j=0;j<obj.count;j++){
    obj.getMatrixAt(j,matrix)
    grid.add(obj.geometry.attributes.position.array,obj.geometry.index.array,v=>v.applyMatrix4(matrix))
  }
  const {geo}=streetGeometry(survey)
  grid.add(geo.attributes.position.array,geo.index.array,v=>v)
  const roads=unpackDistrict(read('atlas/tokyo'))
  const center=frame.tileAt(0,0),home=frame.tileAt(p.x,p.z)
  for(let x=home.x-1;x<=home.x+1;x++)for(let y=home.y-1;y<=home.y+1;y++){
    assert.ok(x-center.x<=lastColumn(start.id)&&Math.abs(y-center.y)<=atlasRadius(start.id))
    assert.ok(roads.has(((y>>1)<<14)+(x>>1)))
  }
  const paths=[]
  for(const [key,block] of blocksOf(read('city/shibuya-shells'))){
    const id={x:key%32768,y:key>>15,z:15},size=frame.tileGroundSize(id)
    const {x,z,scale}=frame.tileTransform(id)
    if(z>188||x>310||x+size<136||z+size< -274)continue
    const sourceId={x:id.x>>1,y:id.y>>1,z:14}
    const bytes=roads.get((sourceId.y<<14)+sourceId.x).slice().buffer
    const job={id,size,source:'archive',sourceId,bytes,buildings:block.slice().buffer,valley:true}
    const tile=assemble(job)
    const walls=tile.meshes.buildings
    assert.ok(walls.facade)
    grid.add(walls.positions,walls.indices,v=>{v.x=x+scale*v.x;v.z=z+scale*v.z})
    const east=t=>t.centerlines.filter(line=>line.name?.includes('明治通')&&line.roadClass==='primary')
    assert.deepEqual(east(tile),east(buildLive({...job,planOnly:true})))
    for(const line of east(tile))paths.push({line,x,z,scale})
  }
  let probes=0,left=0,right=0
  for(const {line,x,z,scale} of paths){
    const {points:p,width}=line
    for(let i=2;i<p.length;i+=2){
      const length=scale*Math.hypot(p[i]-p[i-2],p[i+1]-p[i-1])
      const dx=scale*(p[i]-p[i-2])/length,dz=scale*(p[i+1]-p[i-1])/length
      for(let d=0;d<length;d+=.6){
        const cx=x+p[i-2]*scale+d*dx,cz=z+p[i-1]*scale+d*dz
        if(cz< -271.9||cz>177.9)continue
        if(cz< -24)assert.ok(width>=6&&width<7&&line.oneWay===1)
        for(const offset of [-.989,-.95,-.86,-.73,-.58,-.42,-.23,0,.23,.42,.58,.73,.86,.95,.989]){
          const u=.5*width*offset,h=grid.roof(cx-u*dz,cz+u*dx)
          assert.ok(h>4.7,`obstruction at ${cx}, ${cz}, offset ${u}`)
          if(h<10&&cz>38&&cz<94)dz>0?left++:right++
          probes++
        }
      }
    }
  }
  assert.ok(probes>22000&&left>800&&right>800)
  deck.dispose()
  geo.dispose()
  assert.equal(station.children.length,0)
})
