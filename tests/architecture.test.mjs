import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server=await createServer({ server:{ middlewareMode:true, hmr:false, ws:false }, appType:'custom' })
after(()=>server.close())
const {TileBuilder}=await server.ssrLoadModule('/src/workers/geometry.ts')
const {roadSurfaceY}=await server.ssrLoadModule('/src/map/roadSurface.ts')
const id={z:15,x:0,y:0}
const point=(x,z)=>({x,z})
const rect=(x,z,w,d)=>[point(x,z),point(x+w,z),point(x+w,z+d),point(x,z+d)]
const approx=(a,b)=>Math.abs(a-b)<1e-4
function vertices(m) {
  return Array.from({length:m.positions.length/3},(_,i)=>({
    x:m.positions[3*i], y:m.positions[3*i+1], z:m.positions[3*i+2],
    ny:m.normals[3*i+1],u:m.uvs[2*i],v:m.uvs[2*i+1],kind:m.roadInfo?.[3*i+2],
    width:m.roadInfo?.[3*i],
  }))
}
function tower(height,offset=0,span=120) {
  const b = new TileBuilder(span)
  b.building([rect(25-offset,20,36,36)],height,0,0xc8c5b7,0)
  return b.finish(id,'live')
}

test('the batched skyline retains its base shadow and facade UVs with a setback, 80 cm parapet, rooftop plant and antenna',()=>{
  const tile=tower(84), rows=vertices(tile.meshes.buildings)
  assert.deepEqual(Object.keys(tile.meshes),['buildings'])
  assert.ok(rows.some(p=>p.y<0))
  const upper=rows.filter(p=>p.ny===0 && p.y===84 && p.v===84)
  assert.ok(upper.length)
  const extent=Math.max(...upper.map(p=>p.x))-Math.min(...upper.map(p=>p.x))
  assert.ok(extent>=36*.82-.01 && extent<=36*.88+.01)
  assert.ok(rows.some(p=>p.ny===1 && p.y>=84*.72-.001 && p.y<=84*.80+.001))
  const trim=rows.filter(p=>p.v===-1 && p.ny===1 && approx(p.y,84.8))
  assert.ok(trim.length>=8)
  const lip=[...new Set(trim.map(p=>p.x).filter(x=>x<43))].sort((a,b)=>a-b)
  assert.ok(lip.length>1 && lip[1]-lip[0]>.40 && lip[1]-lip[0]<.46)
  assert.ok(rows.some(p=>p.v===-1 && p.y>85 && p.y<87))
  assert.ok(rows.some(p=>p.v===-1 && p.y>89))
  assert.equal(tile.furniture.beacons.length,3)
  assert.deepEqual(tower(84).meshes.buildings.positions,tile.meshes.buildings.positions)
  assert.ok(!vertices(tower(9).meshes.buildings).some(p=>approx(p.y,9.8)))
  assert.ok(vertices(tower(10).meshes.buildings).some(p=>approx(p.y,10.8)))
})

test('an elevated concave courtyard remains open through roof setbacks, mechanical structures and parapet clipping',()=>{
  const b=new TileBuilder(100)
  const outer=[point(-18,9),point(91,9),point(91,75),point(71,75),point(71,89),point(-18,89)]
  b.building([outer,rect(27,30,26,24).reverse()],74,5)
  const m=b.finish(id,'live').meshes.buildings,v=vertices(m)
  for (const p of v) assert.ok(p.x>=0 && p.x<=100 && p.z>=0 && p.z<=100)
  // Sample projected triangles across the courtyard at every elevation.
  const cross=(a,b,p)=>(b.x-a.x)*(p.z-a.z)-(b.z-a.z)*(p.x-a.x)
  for (let i=0; i<m.indices.length; i+=3) {
    const a=v[m.indices[i]],b=v[m.indices[i+1]],c=v[m.indices[i+2]]
    if (Math.abs(cross(a,b,c))<1e-7) continue
    for (let x=29;x<53;x+=4) for(let z=32;z<54;z+=4) {
      const d=[cross(a,b,{x,z}),cross(b,c,{x,z}),cross(c,a,{x,z})]
      assert.ok(!(d.every(v=>v>=0)||d.every(v=>v<=0)), 'courtyard covered')
    }
  }
  const atSeam=(m,x)=>[...new Set(vertices(m).filter(p=>p.x===x).map(p=>[p.z,p.y].map(k=>k.toFixed(3)).join('/')))].sort()
  assert.deepEqual(atSeam(tower(84,0,50).meshes.buildings,50),atSeam(tower(84,50,50).meshes.buildings,0))
})

test('the sidewalk extends 2.2 m beyond the kerb, preserves metric paver UVs and subtracts buildings and junction arms',()=>{
  const builder=new TileBuilder(100)
  builder.road([point(-10,50),point(110,50)],{class:'primary',width:10})
  builder.building([rect(30,56.45,5,10)],12)
  builder.road([point(61,55),point(61,100)],{class:'service',width:4})
  const m=builder.finish(id,'live').meshes.roads, v=vertices(m)
  const surface=roadSurfaceY('primary',0)+.15
  const paving=p=>p.kind===2 && approx(p.y,surface) && p.ny>.99 && (p.u<-.311 || p.u>p.width+.311)
  assert.ok(v.some(p=>paving(p) && approx(p.z,57.51)))
  for(let i=0; i<m.indices.length; i+=3) {
    const tri=Array.from(m.indices.slice(i,i+3),n=>v[n])
    if (!tri.some(paving)) continue
    for (const p of tri) {
      assert.ok(approx(p.u,p.z-45) && approx(p.v,p.x+10))
    }
    // Test interior samples as well as vertices, catching a thin obstruction
    // that falls completely between the quad's original four corners.
    for(let u=0;u<=10;u++) for(let w=0;w<=10-u;w++) {
      const xyz=(key)=>(u*tri[0][key]+w*tri[1][key]+(10-u-w)*tri[2][key])/10
      const x=xyz('x'),z=xyz('z')
      assert.ok(!(x>30.001 && x<34.999 && z>56.451))
      assert.ok(!(x>59.001 && x<62.999 && z>55))
    }
  }
  for (const opt of [{class:'motorway'},{class:'primary',tunnel:true},{class:'primary',bridge:true},{class:'service'}]) {
    const b=new TileBuilder(70)
    b.road([point(0,50),point(70,50)],{...opt,width:10})
    assert.ok(!vertices(b.finish(id,'live').meshes.roads).some(p=>p.kind===2 && Math.abs(p.z-50)>5.311))
  }
})
