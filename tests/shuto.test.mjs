import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import fs from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {createServer} from 'vite'
import {Group,Matrix4,Vector3} from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {Airspace}=await load('map/airspace')
const {Grade}=await load('map/grade')
const {RoadIndex}=await load('map/roadIndex')
const {streetGeometry}=await load('visuals/meiji')
const {skywalk}=await load('visuals/skywalk')
const {sections}=await load('visuals/shutoWorks')
const {unpackDistrict}=await load('map/archive')
const {blocksOf}=await load('map/manhattan')
const {buildLive}=await load('workers/decode')
const {assemble}=await load('workers/assemble')
const {shutoHeight}=await load('map/shuto')
const {moveAxis,elevated}=await load('map/eastRiver')
const read=name=>Uint8Array.from(gunzipSync(fs.readFileSync('src/data/'+name+'.bin'))).buffer

function surfaceGrid(){
  const cells=new Map(),key=(x,z)=>(Math.floor(z/8)*65536+Math.floor(x/8))
  const a=new Vector3(),b=new Vector3(),c=new Vector3()
  function add(positions,indices,transform,label){
    for(let i=0;i<indices.length;i+=3){
      transform(a.fromArray(positions,3*indices[i]))
      transform(b.fromArray(positions,3*indices[i+1]))
      transform(c.fromArray(positions,3*indices[i+2]))
      if(Math.max(a.y,b.y,c.y)<.27||Math.min(a.y,b.y,c.y)>44)continue
      const x0=Math.min(a.x,b.x,c.x),x1=Math.max(a.x,b.x,c.x)
      const z0=Math.min(a.z,b.z,c.z),z1=Math.max(a.z,b.z,c.z)
      if(z0>716||z1<103||x0>613||x1< -840)continue
      const dx=b.x-a.x,dz=b.z-a.z,u=c.x-a.x,v=c.z-a.z,den=dx*v-dz*u
      if(Math.abs(den)<1e-7)continue
      const face={x:a.x,z:a.z,y:a.y,r:v/den,s:-u/den,t:-dz/den,w:dx/den,dy:b.y-a.y,h:c.y-a.y,
        label:typeof label==='string'?label:label(indices[i])}
      for(let j=Math.floor(z0/8);j<=Math.floor(z1/8);j++)for(let k=Math.floor(x0/8);k<=Math.floor(x1/8);k++){
        const bin=j*65536+k
        if(!cells.has(bin))cells.set(bin,[])
        cells.get(bin).push(face)
      }
    }
  }
  function cast(x,z,y){
    const hits=[]
    for(const f of cells.get(key(x,z))??[]){
      const a=x-f.x,b=z-f.z
      const i=a*f.r+b*f.s,j=a*f.t+b*f.w
      if(i< -1e-6 || j< -1e-6 || i+j>1.000001)continue
      hits.push([f.label,f.y+f.dy*i+f.h*j-y])
    }
    return hits
  }
  return {add,cast}
}

test('Route 3 · the asphalt, suspension, ground roads, portals and physics share one vertical datum',()=>{
  const frame=new LocalFrame(),ground=Grade.at(frame,true)
  const grid=surfaceGrid(),matrix=new Matrix4()
  const station=new Group(),deck=skywalk(station)
  for(const obj of station.children)for(let j=0;j<obj.count;j++){
    obj.getMatrixAt(j,matrix)
    grid.add(obj.geometry.attributes.position.array,obj.geometry.index.array,v=>v.applyMatrix4(matrix),'steel')
  }
  const {geo}=streetGeometry(read('city/meiji'))
  grid.add(geo.attributes.position.array,geo.index.array,v=>v,'survey')
  const roads=unpackDistrict(read('atlas/tokyo'))
  const packets=new Map(blocksOf(read('city/shibuya-shells')))
  const chart=[],paths=[],center=frame.tileAt(0,0)
  let emit
  const index=new RoadIndex({onCenterlines(fn){emit=fn;return ()=>{}}},frame)
  for(let i=-1;i<=1;i++)for(let j=0;j<=1;j++){
    const id={x:center.x+i,y:center.y+j,z:15},size=frame.tileGroundSize(id)
    const {x,z,scale}=frame.tileTransform(id)
    if(z>720||x>610||x+size< -833||z+size<100)continue
    const block=packets.get(id.x+32768*id.y)
    const sourceId={x:id.x>>1,y:id.y>>1,z:14}
    const bytes=roads.get((sourceId.y<<14)+sourceId.x).slice().buffer
    const job={id,size,source:'archive',sourceId,bytes,buildings:block?.slice().buffer,valley:true}
    const tile=assemble(job)
    const walls=tile.meshes.buildings
    const street=tile.meshes.roads
    const transform=v=>{v.x=x+scale*v.x;v.z=z+scale*v.z}
    grid.add(walls.positions,walls.indices,transform,'building')
    const attr=street.roadInfo,kind=i=>attr instanceof Uint16Array?Math.floor((attr[i*2+1]-128)/64)-2:attr[i*3+2]
    grid.add(street.positions,street.indices,transform,kind)
    const high=t=>t.centerlines.filter(line=>line.crossing?.shuto)
    assert.deepEqual(high(tile),high(buildLive({...job,planOnly:true})))
    chart.push({id,plan:new Int16Array(0),centerlines:high(tile)})
    emit({type:'load',tile:id,source:'archive',lines:tile.centerlines})
    for(const line of high(tile))paths.push({line,x,z,scale})
  }
  assert.equal(paths.length,11)
  assert.deepEqual(new Set(paths.map(p=>p.line.crossing.shuto)),
    new Set(['main','sangen-in','sangen-out','aoyama-in','aoyama-out']))
  let total=0,high=0,toll=0
  for(const {line,x,z,scale} of paths) {
    const {points:p,width}=line,axis=moveAxis(line.crossing,x,z,scale)
    for(let i=2;i<p.length;i+=2){
      const length=scale*Math.hypot(p[i]-p[i-2],p[i+1]-p[i-1])
      const dx=scale*(p[i]-p[i-2])/length,dz=scale*(p[i+1]-p[i-1])/length
      for(let d=.01;d<length;d+=.5){
        const cx=x+p[i-2]*scale+d*dx,cz=z+p[i-1]*scale+d*dz
        if(cx< -832||cx>603)continue
        // Include the outside of both guardrails along the entire main deck.
        if(axis.shuto==='main'){
          for(const hand of [-1,1]){
            const r=hand*(width*.5+.385)
            const a=cx-r*dz,b=cz+r*dx,y=shutoHeight(axis,a,b,true)+axis.bias
            assert.ok(grid.cast(a,b,y).every(([label,q])=>label!=='building'||q<-.12||q>=5.6),
              `parapet intersects a building at ${a},${b}`)
          }
        }
        for(const offset of [-.88,-.72,-.49,-.25,0,.25,.49,.72,.88]){
          const u=.5*width*offset,a=cx-u*dz,b=cz+u*dx
          const y=shutoHeight(axis,a,b,true)+axis.bias
          const h=grid.cast(a,b,y)
          // Test the actual street mesh against the suspension datum
          // used by the car. Neither decorative paint nor a beam counts.
          const skin=h.some(([kind,q])=>kind===0&&Math.abs(q)<=.025)
          const fine=h.every(([,q])=>q<=.08||q>=4.62)
          assert.ok(skin&&fine,`${axis.shuto} at ${a},${b} offset ${u}, ${JSON.stringify(h)}`)
          if(!offset){
            const actual=index.query(a,b,.01).find(r=>r.crossing?.shuto===axis.shuto)
            assert.ok(actual)
            const body=ground.elevation(a,b)+elevated(actual.crossing,a,b)+actual.crossing.bias
            assert.ok(Math.abs(y-body)<.0002)
            if(y-ground.elevation(a,b)>10)high++
            if(axis.shuto==='sangen-in'&&h.some(([kind,q])=>kind==='steel'&&q>4.62&&q<7.4))toll++
          }
          total++
        }
      }
    }
  }
  assert.ok(total>=76000&&high>1290&&toll>25)
  const piers=sections()
  assert.equal(piers.length,34)
  assert.equal(piers.reduce((n,p)=>n+p.posts.length,0),60)
  for(const {top,posts} of piers){
    for(const p of posts) {
      const near=index.query(p.x,p.z,40).filter(h=>!h.line.layer&&!h.line.brunnel)
      const clear=Math.min(...near.map(h=>h.distance-h.width/2))
      assert.ok(clear>=1.31&&top-p.base>=5)
    }
  }
  const airspace=new Airspace({x:0,y:0,z:0},frame,chart,ground)
  assert.ok(airspace.floor(141,205)>22)
  assert.ok(airspace.floor(141,82)<2)
  index.dispose();deck.dispose();geo.dispose()
})
