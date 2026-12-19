/** Sweep directed turns at real archive T, Y and multi-way junctions.
 *   node tests/atlasTurns.mjs [--outer | --lanes] [tokyo san-francisco ...]
 * --outer checks tracking close to each curb at 120 km/h with neutral
 * steering, on nearly straight continuations through these same nodes.
 * --lanes turns from either lane into that same lane. Both tangents
 * are parallel to the surveyed roads but displaced off their axes.
 * Subdivide short links separately. Exclude hairpins. Reverse travel
 * is allowed by the player physics.
 */
import assert from 'node:assert/strict'
import {RoadIndex,RoadConstraint,displayTiles,defaults,server} from './atlasWindows.mjs'

const outer=process.argv.includes('--outer')
const lanes=process.argv.includes('--lanes')
assert.ok(!outer||!lanes,'Choose either --outer or --lanes')
const sides=outer||lanes?[-1,1]:[0]

function check(city){
  const {map,frame}=displayTiles(city)
  const issues=[]
  let trials=0,worst=0,steps=0
  let sites=0,short=0,skipped=0,cushioned=0,all=0,outlets=0,stops=0,drift=0
  const stats={}, visited=new Set()
  for(const [loc,home] of map){
    const [cx,cz]=loc.split(',').map(Number)
    const index=new RoadIndex({onCenterlines(emit){
      for(let v=-1;v<=1;v++)for(let u=-1;u<=1;u++){
        const e=map.get((cx+u)+','+(cz+v))
        if(e)emit(e)
      }
      return ()=>{}
    }},frame)
    for(const seg of index.segments(home.tile)){
      for(const end of [false,true]){
        if(!(end?seg.endVertex:seg.startVertex))continue
        const x=end?seg.bx:seg.ax,z=end?seg.bz:seg.az
        const key=[Math.round(x*100),Math.round(z*100),seg.line.layer].join(',')
        if(visited.has(key))continue
        visited.add(key)
        // Cluster only true shared vertices. The measured 109 portals,
        // Shuto and Manhattan double decks have their own driving tests.
        const hs=index.query(x,z,.011)
        const arms=[]
        for(const h of hs){
          if(h.line.layer!==seg.line.layer||h.fork||h.crossing?.shuto||h.crossing?.deck)continue
          for(const dir of [-1,1]){
            const l=dir>0?h.length*(1-h.t):h.length*h.t
            if(l<.095)continue
            const tx=dir*h.tx,tz=dir*h.tz
            if(arms.some(o=>o.tx*tx+o.tz*tz>.9999))continue
            arms.push({h,l,tx,tz})
          }
        }
        if(arms.length<3)continue
        sites++
        stats[arms.length]=(stats[arms.length]||0)+1
        for(const a of arms)for(const b of arms)for(const side of sides){
          const dot=a.tx*b.tx+a.tz*b.tz
          if(a===b||dot>.60)continue
          if(outer&&(dot>-.99939||Math.min(a.l,b.l)<5.1||a.h.crossing||b.h.crossing))continue
          // For the offset curves use 46°–105° turns with enough
          // tangent length to fit both the inner and outer arc.
          if(lanes&&(dot<-.70||dot>.26||a.h.crossing||b.h.crossing||
             Math.min(a.l,b.l)<5.9||Math.min(a.h.width,b.h.width)>13.24))continue
          all++
          const min=Math.min(a.l,b.l),safe=Math.min(a.h.width,b.h.width)*.5-1.12
          if(safe<.4){skipped++;continue}
          const compact=min<2.6
          if(compact)short++
          // Two short tangents and a quadratic through the node. Both
          // halves of the curve fit in their individual carriageways.
          // Supply the intended velocity so this tests contact separately
          // from steering, drive assist and throttle.
          const l=compact?min*.95:Math.min(lanes?9.5:5.8,min-.2)
          const c=lanes?Math.min(l*.76,1.52*safe):Math.min(l*.85,2*safe*.84)
          const heading=Math.atan2(-a.tx,a.tz)
          // The offset tangents meet at (xo,zo) relative to the
          // node. Use it as the quadratic's control point, so
          // entering and leaving never need a lateral jump.
          const lane=lanes?side*.5*safe:0
          const k=lanes?lane/(1-dot):side*.86*safe/Math.hypot(a.tx-b.tx,a.tz-b.tz)
          const xo=k*(a.tz-b.tz),zo=k*(b.tx-a.tx)
          let p={x:x+l*a.tx+(lanes?lane*a.tz:xo),z:z+l*a.tz+(lanes?-lane*a.tx:zo),heading}
          if(!index.readyAt(p.x,p.z)){skipped++;continue}
          const wall=new RoadConstraint(index,1.12)
          const restored=wall.restore({...p,key:a.h.key,layer:a.h.line.layer,source:'archive'})
          if(restored===undefined)throw Error('restore')
          let maxError=0,minRatio=1,first,braked=false
          const interval=outer ? .245 : .48,tolerance=outer ? .005 : .002
          const n=Math.max(compact?3:1,Math.ceil((l-c)/interval))
          const m=Math.max(compact?6:1,Math.ceil(2*c/interval))
          const terminal=b.tx*b.h.tx+b.tz*b.h.tz>0?b.h.endNode:b.h.startNode
          const advance=(u,v,blend)=>{
            const s=1-blend
            const dx=lanes?lane*(a.tz*s*s-b.tz*blend*blend)+2*blend*s*xo:xo
            const dz=lanes?lane*(b.tx*blend*blend-a.tx*s*s)+2*blend*s*zo:zo
            const X=x+u*a.tx+v*b.tx+dx,Z=z+u*a.tz+v*b.tz+dz
            const vx=X-p.x,vz=Z-p.z,move=Math.hypot(vx,vz)
            const dt=Math.min(.05,outer?move*3.6/120:move/10)
            if(!dt)return
            const q=wall.step({x:p.x,z:p.z,vx:vx/dt,vz:vz/dt,heading:Math.atan2(vx,-vz),steering:outer?0:.24},dt)
            const gap=Math.hypot(q.x-X,q.z-Z)
            const ratio=Math.hypot(q.vx,q.vz)*dt/move
            // A very short block can end at a second, closed T just
            // beyond the exit. Separate the explicit brake signal from
            // loss of momentum at a contact, without allowing a stall.
            if(outer&&terminal&&q.braking&&!q.sliding&&wall.road.key===b.h.key&&ratio>.55){
              braked=true
            }else{
              if(gap>tolerance&&!first)first={u,v,hit:wall.road?.key,gap}
              maxError=Math.max(maxError,gap)
              worst=Math.max(worst,gap)
              minRatio=Math.min(minRatio,ratio)
            }
            if(Math.hypot(q.x-p.x,q.z-p.z)>move+.0002)drift++
            steps++
            p=q
          }
          for(let i=1;i<=n;i++)advance(l-(l-c)*i/n,0,0)
          for(let i=1;i<=m;i++)advance(c*(1-i/m)**2,c*(i/m)**2,i/m)
          for(let i=1;i<=n;i++)advance(0,c+(l-c)*i/n,1)
          trials++
          if(braked)cushioned++
          if(minRatio<.70)stops++
          const target=wall.road
          if(target?.key!==b.h.key)outlets++
          if((maxError>tolerance||minRatio<.98||target?.key!==b.h.key)&&issues.length<50){
            issues.push({key,side,from:a.h.key,to:b.h.key,actual:target?.key,street:b.h.line.name,
              away:target?.distance,headingMatch:target&&Math.abs(b.tx*target.tx+b.tz*target.tz),maxError,minRatio,first})
          }
        }
      }
    }
    index.dispose()
  }
  console.log(JSON.stringify({city,sites,stats,all,trials,steps,short,skipped,cushioned,wrong:outlets,drift,stops,worst,issues}))
  return {issues,trials,drift,all,skipped}
}

try{
  const args=process.argv.slice(2).filter(a=>a!=='--outer'&&a!=='--lanes')
  const rows=(args.length?args:defaults).map(check)
  assert.ok(rows.some(row=>row.trials>0))
  for(const row of rows){
    if(!outer&&!lanes)assert.ok(row.trials>0)
    assert.equal(row.trials+row.skipped,row.all)
    assert.equal(row.drift,0)
    assert.deepEqual(row.issues,[])
  }
}finally{await server.close()}
