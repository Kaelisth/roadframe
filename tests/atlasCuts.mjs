/** Acceptance drive over actual buffered MVT cuts, without WebGL or a
 * network dependency. Run with node tests/atlasCuts.mjs [tokyo ...].
 * Skip junction nodes, bends, blind ends, very short arms and lane-count
 * changes here. Those have separate turn/portal tests in junctions. */
import assert from 'node:assert/strict'
import {RoadIndex,RoadConstraint,displayTiles,defaults,server} from './atlasWindows.mjs'
const speed=120/3.6
const eps=.002

function check(city){
  const {map,frame,base}=displayTiles(city)
  const issues=[]
  let trials=0,worst=0,steps=0,nativeWidths=0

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
        for(const d of [-1,1]){
          if(d===1?i!==p.length-2||line.endNode:i!==2||line.startNode)continue
          const j=d===1?i:i-2
          if(Math.abs(p[j+side]-(upper?span:0))>eps)continue
          const {z,x,y}=event.tile
          // Grade sampling splits long straight lines into short pieces.
          // Require the full three metres of uninterrupted tangent as
          // before, but measure it along the line and drive from / to the
          // actual segment two metres in from each cut.
          const run=[]
          let reach=0
          for(let m=j;reach<3&&m-2*d>=0&&m-2*d<p.length;m-=2*d){
            const dx=p[m-2*d]-p[m],dz=p[m-2*d+1]-p[m+1],length=Math.hypot(dx,dz)
            if(length<=1e-6||-d*(dx*(p[i]-p[i-2])+dz*(p[i+1]-p[i-1]))<.9999999*len*length)break
            const h=index.resolve([z,x,y,n-d*run.length].join('/'),0,0)
            assert.equal(h?.line,line)
            run.push(h)
            reach+=length*pose.scale
          }
          if(reach<3)continue
          caps.push({h:run[0],d,line,run,x:pose.x+pose.scale*p[j],z:pose.z+pose.scale*p[j+1]})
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
    // Neighbouring vector tiles quantise independently. The expected
    // segment contains the projected *destination*, which may be a few
    // centimetres before or after the two-metre mark on the other line.
    const at=(point,x,z)=>point.run.filter(seg=>{
      const along=(x-seg.ax)*seg.tx+(z-seg.az)*seg.tz
      return along>=-eps && along<=seg.length+eps
    }).map(seg=>seg.key)
    const [from]=at(a,x,z),to=at(b,x+4*tx,z+4*tz)
    assert.ok(from&&to.length,JSON.stringify({city,x,z,offset,from,to,edge:b.h.key}))
    assert.notEqual(wall.restore({x,z,heading,key:from,layer:h.line.layer,source:h.source}),undefined)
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
    if(max>.2502||progress<3.85||Math.hypot(p.vx,p.vz)<speed*.95||!to.includes(wall.road.key))
      issues.push({from,to,name:h.line.name,x:a.x,z:a.z,max,offset,progress,speed:Math.hypot(p.vx,p.vz),last:wall.road.key})
  }
  for(const [key,a] of map){
    const [x,y]=key.split(',').map(Number)
    for(const side of [0,1]){
      const b=map.get((x+1-side)+','+(y+side))
      if(!b)continue
      let attach
      const index=new RoadIndex({onCenterlines(emit){attach=emit;emit(a);emit(b);return ()=>{}}},frame)
      const before=caps(a,index,side,true),after=caps(b,index,side,false)
      const native=(a.tile.x>>1)!==(b.tile.x>>1)||(a.tile.y>>1)!==(b.tile.y>>1)
      for(const s of before){
        const joins=after.filter(t=>
          s.line.layer===t.line.layer&&s.line.brunnel===t.line.brunnel&&
          s.line.roadClass===t.line.roadClass&&
          Math.hypot(s.x-t.x,s.z-t.z)<1.7&&(s.h.tx*t.h.tx+s.h.tz*t.h.tz)*s.d*t.d<-.995)
        // Audit inferred carriageway widths BEFORE rejecting lane changes.
        // Otherwise a disagreement between parents silently removes a test.
        if(native&&joins.length===1&&s.line.oneWay&&joins[0].line.oneWay&&
           s.line.layer===0&&!s.line.brunnel&&['primary','secondary'].includes(s.line.roadClass)){
          nativeWidths++
          const t=joins[0]
          if(Math.abs(s.h.width-t.h.width)>.02)issues.push({city,from:s.h.key,to:t.h.key,
            first:s.h.width,second:t.h.width,street:s.line.name})
        }
        const pair=joins.filter(t=>Math.abs(s.h.width-t.h.width)<.02)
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
  console.log(JSON.stringify({city,tiles:map.size,nativeWidths,trials,steps,worst,errors:issues.length,examples:issues.slice(0,3)}))
  return issues
}
try{
  const cities=process.argv.length>2?process.argv.slice(2):defaults
  const errors=cities.flatMap(check)
  assert.equal(errors.length,0)
}finally{await server.close()}
