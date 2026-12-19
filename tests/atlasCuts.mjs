/** Acceptance drive over actual buffered MVT cuts, without WebGL or a
 * network dependency. Run with node tests/atlasCuts.mjs [tokyo ...].
 * Skip junction nodes, bends, blind ends, very short arms and lane-count
 * changes here. Those have separate turn/portal tests in junctions. */
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import assert from 'node:assert/strict'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},
  appType:'custom',logLevel:'error',optimizeDeps:{noDiscovery:true,include:[]}})
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {departureByName}=await load('core/cities')
const {RoadIndex}=await load('map/roadIndex')
const {RoadConstraint}=await load('vehicle/roadConstraint')
const {unpackDistrict,firstRow,lastColumn,atlasRadius}=await load('map/archive')
const {buildLive}=await load('workers/decode')
const speed=120/3.6
const eps=.002
const defaults=['tokyo','san-francisco','brooklyn','paris','new-york','tokyo-tower','gate',
  'eiffel','monaco','furka','iroha','bixby','fuji','monument']

function check(city){
  const place=departureByName(city),frame=new LocalFrame(place.lon,place.lat)
  const base=frame.tileAt(0,0),r=atlasRadius(city)
  const archive=readFileSync('src/data/atlas/'+city+'.bin')
  const raw=unpackDistrict(Uint8Array.from(gunzipSync(archive)).buffer)
  const map=new Map(),issues=[]
  let trials=0,worst=0,steps=0
  for(let j=Math.min(-r,firstRow(city));j<=r;j++)for(let i=-r;i<=lastColumn(city);i++){
    const id={z:15,x:base.x+i,y:base.y+j},sourceId={x:id.x>>1,y:id.y>>1,z:14}
    const bytes=raw.get((sourceId.y<<14)+sourceId.x)?.slice().buffer
    if(!bytes)continue
    const size=frame.tileGroundSize(id)
    const data=buildLive({id,size,valley:place.id==='tokyo',source:'archive',sourceId,bytes,planOnly:true})
    map.set(i+','+j,{type:'load',tile:id,source:'archive',lines:data.centerlines})
  }

  function caps(event,index,side,upper){
    const pose=frame.tileTransform(event.tile),span=frame.tileGroundSize(event.tile)
    const caps=[]
    let ordinal=0
    for(const line of event.lines){
      if(line.access==='private'||line.access==='no')continue
      const p=line.points
      for(let i=2;i<p.length;i+=2){
        const len=Math.hypot(p[i]-p[i-2],p[i+1]-p[i-1])
        if(len<=1e-6)continue
        const n=ordinal++
        if(len<3)continue
        for(const d of [-1,1]){
          if(d===1?i!==p.length-2||line.endNode:i!==2||line.startNode)continue
          const j=d===1?i:i-2
          if(Math.abs(p[j+side]-(upper?span:0))>eps)continue
          const {z,x,y}=event.tile
          const tag=[z,x,y,n].join('/')
          const h=index.resolve(tag,0,0)
          assert.ok(h&&h.line===line)
          caps.push({h,d,line,x:pose.x+pose.scale*p[j],z:pose.z+pose.scale*p[j+1]})
        }
      }
    }
    return caps
  }

  function drive(index,a,b,offset,attach){
    const {h,d}=a
    const wall=new RoadConstraint(index,1.12)
    const tx=h.tx*d,tz=h.tz*d,heading=Math.atan2(tx,-tz)
    const x=(d===1?h.bx:h.ax)-tx*2-tz*offset,z=(d===1?h.bz:h.az)-tz*2+tx*offset
    // A lateral offset near a corner can put the initial pose on
    // a third tile. Attach that map packet just like the 3x3 window.
    if(!index.readyAt(x,z)){
      const edge=frame.tileAt(x,z)
      const corner=map.get((edge.x-base.x)+','+(edge.y-base.y))
      assert.ok(corner,JSON.stringify({city,x,z,tile:edge}))
      attach(corner)
    }
    assert.notEqual(wall.restore({x,z,heading,key:h.key,layer:h.line.layer,source:h.source}),undefined)
    let p={x,z,heading,vx:tx*speed,vz:tz*speed},max=0
    for(let k=0;k<16;k++){
      // Supply the travel vector directly with deliberate steering.
      // Neutral steering also brakes for upcoming real T junctions,
      // which are independent of seam blocking.
      const q=wall.step({...p,steering:.12},.25/speed)
      const dist=Math.hypot(q.x-p.x,q.z-p.z)
      max=Math.max(max,dist)
      p=q
      steps++
    }
    trials++
    worst=Math.max(worst,max-.25)
    const progress=(p.x-x)*tx+(p.z-z)*tz
    if(max>.2502||progress<3.85||Math.hypot(p.vx,p.vz)<speed*.95||wall.road.key!==b.h.key)
      issues.push({from:h.key,to:b.h.key,name:h.line.name,x:a.x,z:a.z,max,offset,progress,speed:Math.hypot(p.vx,p.vz),last:wall.road.key})
  }
  for(const [key,a] of map){
    const [x,y]=key.split(',').map(Number)
    for(const side of [0,1]){
      const b=map.get((x+1-side)+','+(y+side))
      if(!b)continue
      let attach
      const index=new RoadIndex({onCenterlines(emit){attach=emit;emit(a);emit(b);return ()=>{}}},frame)
      const before=caps(a,index,side,true),after=caps(b,index,side,false)
      for(const s of before){
        const pair=after.filter(t=>
          s.line.layer===t.line.layer&&s.line.brunnel===t.line.brunnel&&
          s.line.roadClass===t.line.roadClass&&Math.abs(s.h.width-t.h.width)<.02&&
          Math.hypot(s.x-t.x,s.z-t.z)<1.7&&(s.h.tx*t.h.tx+s.h.tz*t.h.tz)*s.d*t.d<-.995)
        if(pair.length!==1)continue
        const t=pair[0],bias=Math.min(s.h.width*.5-1.12,t.h.width*.5-1.12)*.55
        if(bias<.4)continue
        for(const offset of [-bias,0,bias]){
          drive(index,s,t,offset,attach)
          drive(index,t,s,offset,attach)
        }
      }
      index.dispose()
    }
  }
  console.log(JSON.stringify({city,tiles:map.size,trials,steps,worst,errors:issues.length,examples:issues.slice(0,3)}))
  return issues
}
try{
  const cities=process.argv.length>2?process.argv.slice(2):defaults
  const errors=cities.flatMap(check)
  assert.equal(errors.length,0)
}finally{await server.close()}
