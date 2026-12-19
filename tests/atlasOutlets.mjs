/** Check the public road cuts and junctions around each bundled district.
 * Run with node tests/atlasOutlets.mjs [tokyo ...].
 * A corner belongs to exactly one receiving tile, even on a diagonal. */
import assert from 'node:assert/strict'
import {displayTiles,defaults,server,RoadIndex,RoadConstraint} from './atlasWindows.mjs'

const {boundaries}=await server.ssrLoadModule('/src/map/seams.ts')
const {buildMock}=await server.ssrLoadModule('/src/workers/decode.ts')
const {linkedNetwork}=await server.ssrLoadModule('/src/vehicle/junction.ts')
const key=(x,y)=>x+32768*y


// Exercise the real collision solver over each transition, both ways.
// Short original fragments get a shorter run, never a skipped crossing.
function cross(index,road,link,stats){
  const run=Math.min(2,.78*road.length,.78*link.length)
  const bias=.55*(Math.min(road.width,link.width)*.5-1.12)
  assert.ok(run>0&&bias>0)
  const speed=120/3.6
  const n=Math.max(4,2*Math.ceil(run/.25)),step=run*2/n
  for(const direction of [-1,1])for(const offset of [-bias,0,bias]){
    const [a,b]=direction===1?[road,link]:[link,road]
    const tx=direction*link.tx,tz=direction*link.tz
    const x=link.ax-run*tx-offset*tz,z=link.az-run*tz+offset*tx
    const heading=Math.atan2(tx,-tz)
    const wall=new RoadConstraint(index,1.12)
    const start={key:a.key,source:a.source,layer:a.line.layer,x,z,heading}
    assert.notEqual(wall.restore(start),undefined,JSON.stringify({a:a.key,x,z,run,offset}))
    assert.equal(wall.road.key,a.key)
    let p={x,z,heading,vx:speed*tx,vz:speed*tz,steering:.12}
    for(let i=0;i<n;i++){
      const q=wall.step({...p,steering:.12},step/speed)
      const dist=Math.hypot(q.x-p.x,q.z-p.z)
      if(Math.abs(dist-step)>.0003||Math.hypot(q.vx,q.vz)<speed*.995||q.braking||wall.recovering)
        stats.issues.push({a:a.key,b:b.key,got:wall.road?.key,run,offset,step,i,dist,v:Math.hypot(q.vx,q.vz),brake:q.braking})
      p=q
      stats.steps++
    }
    const delta=Math.hypot(p.x-x-tx*run*2,p.z-z-tz*run*2)
    if(delta>.002||wall.road.key!==b.key)
      stats.issues.push({a:a.key,b:b.key,got:wall.road?.key,run,offset,delta})
    stats.deviation=Math.max(stats.deviation,delta)
    stats.trials++
  }
}

function check(city){
  const stats={trials:0,steps:0,deviation:0,issues:[]}
  const {map,frame}=displayTiles(city)
  const archive=new Map(),outside=new Map()
  for(const {tile:id,source,lines:centerlines} of map.values())
    archive.set(key(id.x,id.y),{id,source,centerlines})
  const read=id=>archive.get(key(id.x,id.y))
  const size=id=>frame.tileGroundSize(id)
  let cuts=0,links=0,elevated=0,landings=0,worst=0
  for(const {id,centerlines} of archive.values()){
    const span=size(id)
    // Count original clipped endpoints, independently of grid generation.
    for(const line of centerlines){
      if(line.crossing||line.access==='no'||line.access==='private')continue
      const p=line.points
      for(const start of [false,true]){
        if((start?line.startNode:line.endNode)!==false)continue
        const i=start?0:p.length-2,j=start?2:p.length-4,x=p[i],z=p[i+1]
        const dx=x-p[j],dz=z-p[j+1]
        const east=x<.002&&dx<0?-1:x>span-.002&&dx>0?1:0
        const south=z<.002&&dz<0?-1:z>span-.002&&dz>0?1:0
        const tile={x:id.x+east,y:id.y+south,z:id.z}
        if(read(tile))continue
        cuts++
        outside.set(key(tile.x,tile.y),tile)
      }
    }
  }
  // Biasing the car towards the kerb at a corner can put its centre
  // in a third tile. Load the same nine collision tiles as the game.
  const grid=new Map()
  function neighbour(id){
    const k=key(id.x,id.y)
    if(read(id))return read(id)
    if(grid.has(k))return grid.get(k)
    const fronts=boundaries(id,read,size)
    const data=buildMock({id,source:'mock',size:size(id),fronts,planOnly:true,valley:city==='tokyo',marine:city==='gate'})
    grid.set(k,data)
    return data
  }
  for(const id of outside.values()){
    const index=new RoadIndex({onCenterlines(send){
      for(let x=id.x-1;x<=id.x+1;x++)for(let y=id.y-1;y<=id.y+1;y++){
        const {id:tile,source,centerlines:lines}=neighbour({x,y,z:id.z})
        send({type:'load',tile,source,lines})
      }
      return ()=>{}
    }},frame)
    try{
      for(const link of index.segments(id)){
        if(!link.line.gridLink)continue
        const label=city+' '+link.key
        if(link.line.outlet&&!link.startVertex){
          const matches=index.query(link.ax,link.az,1).filter(h=>
            h.source==='archive'&&linkedNetwork(h,link))
          assert.equal(matches.length,1,label+' must have exactly one matching cut')
          const h=matches[0]
          const gap=Math.min(Math.hypot(h.ax-link.ax,h.az-link.az),Math.hypot(h.bx-link.ax,h.bz-link.az))
          assert.ok(gap<.001&&Math.abs(h.width-link.width)<.001,label)
          assert.equal(h.line.roadClass,link.line.roadClass,label)
          if(h.line.oneWay||link.line.oneWay){
            assert.ok(h.line.oneWay&&link.line.oneWay&&
              h.directionX*link.directionX+h.directionZ*link.directionZ>.999,label)
          }
          cross(index,h,link,stats)
          if(link.line.layer)elevated++
          worst=Math.max(worst,gap)
          links++
        }
        if(!link.line.layer&&!link.line.brunnel&&link.endNode){
          assert.ok(index.query(link.bx,link.bz,1).some(h=>h.source==='mock'&&
            !h.line.gridLink&&!h.line.layer&&h.distance<.01),label+' ends short of the grid')
          landings++
        }
      }
    }finally{index.dispose()}
  }
  console.log(JSON.stringify({city,cuts,links,elevated,landings,worst,...stats,issues:stats.issues.length,examples:stats.issues.slice(0,4)}))
  assert.equal(stats.issues.length,0,city)
  assert.equal(stats.trials,6*cuts,city)
  assert.equal(links,cuts,city)
  assert.equal(landings,cuts,city)
}

try{
  for(const city of process.argv.length>2?process.argv.slice(2):defaults)check(city)
}finally{await server.close()}
