import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { createServer } from 'vite'

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom' })
after(() => server.close())
const { TileBuilder } = await server.ssrLoadModule('/src/workers/geometry.ts')
const { roadSurfaceY } = await server.ssrLoadModule('/src/map/roadSurface.ts')
const id = { z: 15, x: 0, y: 0 }
const road = { class: 'primary', width: 12, lanes: 3, id: 'same-feature' }
const point = (x,z) => ({ x, z })

function vertices(mesh, kind) {
  const rows = []
  for (let i = 0; i < mesh.roadInfo.length; i+=3) {
    if (mesh.roadInfo[i+2] === kind) rows.push([...mesh.positions.slice(i,i+3), ...mesh.normals.slice(i,i+3)])
  }
  return rows
}

test('road, paint, 15 cm kerbs and corrugated guardrails share a clipped mesh and preserve lane data', () => {
  const builder = new TileBuilder(100)
  builder.road([point(-30,50),point(130,50)], { ...road, bridge: true, layer: 1 })
  const tile = builder.finish(id,'live')
  const mesh = tile.meshes.roads
  assert.deepEqual(Object.keys(tile.meshes), ['roads'])
  assert.equal(mesh.roadInfo.length, mesh.positions.length)
  for (let i = 0; i < mesh.roadInfo.length; i+=3) {
    assert.equal(mesh.roadInfo[i],12)
    assert.equal(mesh.roadInfo[i+1],3)
  }
  assert.ok(vertices(mesh,0).length && vertices(mesh,1).length)
  const curb = vertices(mesh,2), rail = vertices(mesh,3), deck = roadSurfaceY('primary',1)
  assert.ok(Math.abs(Math.max(...curb.map(p => p[1])) - deck - .15) < 1e-6)
  assert.ok(Math.abs(Math.max(...rail.map(p => p[1])) - deck - .76) < 1e-6)
  assert.ok([...curb,...rail].every(([x,,z]) => x >= 0 && x <= 100 && Math.abs(z-50) >= 6-1e-6))
  assert.ok(curb.some(([,,z,,ny,nz]) => z > 50 && ny > 0 && nz < -.8))
  assert.ok(curb.some(([,,z,,ny,nz]) => z < 50 && ny > 0 && nz > .8))
  assert.deepEqual([...tile.centerlines[0].points], [0,50,100,50])
})

test('bent rails and kerbs stitch across child edges with identical section heights, normals and UVs', () => {
  function cut(offset, x) {
    const builder = new TileBuilder(100)
    builder.road([point(-10-offset,22),point(77-offset,40),point(145-offset,65)], { ...road, class:'motorway' })
    const mesh = builder.finish(id,'live').meshes.roads
    return [...new Set(Array.from({length:mesh.positions.length/3}, (_,i) => i).filter(i =>
      mesh.positions[i*3] === x && mesh.roadInfo[i*3+2] > 1).map(i =>
      [mesh.roadInfo[i*3+2], ...mesh.positions.slice(i*3+1,i*3+3), ...mesh.normals.slice(i*3,i*3+3),
        ...mesh.uvs.slice(i*2,i*2+2)].map(n => n.toFixed(4)).join('/')))].sort()
  }
  const west = cut(0,100)
  assert.ok(west.length >= 16)
  assert.deepEqual(west,cut(100,0))
})

test('a same-level T junction opens only the joined shoulder, while an overpass retains both', () => {
  function roadsideEnds(layer) {
    const builder = new TileBuilder(100)
    builder.road([point(0,50),point(100,50)],road)
    // Identical feature IDs are legal in clipped inputs.
    builder.road([point(50,50),point(50,100)],{ id:road.id, class:'service',width:8,layer })
    return vertices(builder.finish(id,'live').meshes.roads,2)
  }
  const atGrade = roadsideEnds(0)
  assert.ok(atGrade.some(([x,,z]) => z > 55 && x > 45 && x < 47))
  assert.ok(atGrade.some(([x,,z]) => z > 55 && x > 53 && x < 55))
  assert.ok(atGrade.every(([x,,z]) => z > 50 || x === 0 || x === 100))
  // The primary overpass runs uninterrupted over a lower service road.
  assert.ok(roadsideEnds(-1).every(([x]) => x === 0 || x === 100))
  // Conversely, don't push the lower trim through a higher deck whose actual
  // elevation in the map renderer is only centimetres above it.
  assert.ok(roadsideEnds(1).some(([x]) => x > 45 && x < 47))
})

test('ordinary service roads stay flat, bridged service roads and motorways have metal rails', () => {
  function kinds(roadClass, bridge = false) {
    const builder = new TileBuilder(100)
    builder.road([point(10,50),point(90,50)], { class:roadClass, bridge, width:8 })
    const info = builder.finish(id,'live').meshes.roads.roadInfo
    return [...new Set(info.filter((_,i) => i%3 === 2))].sort()
  }
  assert.deepEqual(kinds('service'),[0])
  assert.deepEqual(kinds('minor'),[0,2])
  assert.deepEqual(kinds('service',true),[0,3])
  assert.deepEqual(kinds('motorway'),[0,1,2,3])
})

test('trimmed steel end plates triangulate the concave beam without backfaces across its folds', () => {
  const builder = new TileBuilder(100)
  builder.road([point(0,50),point(100,50)],{...road,class:'motorway'})
  builder.road([point(50,50),point(50,100)],{class:'service',width:8})
  const mesh = builder.finish(id,'live').meshes.roads
  const p = mesh.positions
  let triangles = 0, area = 0
  for (let i=0; i<mesh.indices.length; i+=3) {
    const a = 3*mesh.indices[i], b = 3*mesh.indices[i+1], c = 3*mesh.indices[i+2]
    if (mesh.roadInfo[a+2] !== 3 || [a,b,c].some(j => Math.abs(p[j]-45.75) > 1e-5)) continue
    // The first segment ends at x=45.75; its exposed cut faces east.
    const orientedArea = ((p[b+1]-p[a+1])*(p[c+2]-p[a+2])-(p[b+2]-p[a+2])*(p[c+1]-p[a+1]))/2
    assert.ok(orientedArea > 0 && mesh.normals[a] > .99)
    triangles++
    area += orientedArea
  }
  assert.equal(triangles,4)
  assert.ok(Math.abs(area - .01915) < 1e-5, String(area))
})

test('the through motorway keeps its lane dashes over a merge and opens the rail only there',()=>{
  function paint(flow,layer=0,reverse=false) {
    const builder=new TileBuilder(100)
    const main={class:'motorway',width:7.52,lanes:2,oneWay:1,id:'main'}
    builder.road([point(-20,50),point(120,50)],main)
    if(flow){
      const ramp=[point(-20,61),point(120,49.8)]
      builder.road(reverse?ramp.reverse():ramp,{...main,id:'entry',layer,width:4.36,lanes:1,oneWay:flow})
    }
    const {positions,roadInfo,indices}=builder.finish(id,'live').meshes.roads
    const dashes=[],shoulder=[],beam=[]
    // A single triangle of the uncut shoulder can span the whole tile.
    for(let k=0;k<indices.length;k+=3){
      const i=indices[k]*3
      if(Math.abs(roadInfo[i]-main.width)>.001)continue
      const xs=[positions[i],positions[indices[k+1]*3],positions[indices[k+2]*3]]
      if(Math.max(...xs)<48||Math.min(...xs)>74)continue
      const z=positions[i+2]
      if(roadInfo[i+2]===1){
        if(Math.abs(z-50)<.11)dashes.push(xs)
        if(z>53)shoulder.push(xs)
      }
      if(roadInfo[i+2]===3&&z>53)beam.push(xs)
    }
    return {dashes,shoulder,beam}
  }
  const before=paint(0)
  assert.ok(before.dashes.length&&before.shoulder.length&&before.beam.length)
  for(const merge of [paint(1),paint(-1,0,true)]){
    assert.deepEqual(merge.dashes,before.dashes)
    assert.equal(merge.shoulder.length,0)
    assert.equal(merge.beam.length,0)
  }
  assert.equal(paint(-1).dashes.length,0)
  assert.equal(paint(1,1).dashes.length,0)
})
