/** Sweep directed turns at real archive T, Y and multi-way junctions.
 *   node tests/atlasTurns.mjs [tokyo san-francisco ...]
 * Subdivide short links separately. Exclude hairpins. Reverse travel
 * is allowed by the player physics.
 */
import assert from 'node:assert/strict'
import {RoadIndex,RoadConstraint,displayTiles,defaults,server} from './atlasWindows.mjs'

function check(city){
  const {map,frame}=displayTiles(city)
  const issues=[]
  let trials=0,worst=0,steps=0
  let sites=0,short=0,skipped=0,all=0,outlets=0,stops=0,drift=0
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
        for(const a of arms)for(const b of arms){
          const dot=a.tx*b.tx+a.tz*b.tz
          if(a===b||dot>.60)continue
          all++
          const min=Math.min(a.l,b.l),safe=Math.min(a.h.width,b.h.width)*.5-1.12
          if(safe<.4){skipped++;continue}
          const compact=min<2.6
          if(compact)short++
          // Two short tangents and a quadratic through the node. Both
          // halves of the curve fit in their individual carriageways.
          // Supply the intended velocity so this tests contact separately
          // from steering, drive assist and throttle.
          const l=compact?min*.95:Math.min(5.8,min-.2)
          const c=Math.min(l*.85,2*safe*.84)
          const heading=Math.atan2(-a.tx,a.tz)
          let p={x:x+l*a.tx,z:z+l*a.tz,heading}
          if(!index.readyAt(p.x,p.z)){skipped++;continue}
          const wall=new RoadConstraint(index,1.12)
          const restored=wall.restore({...p,key:a.h.key,layer:a.h.line.layer,source:'archive'})
          if(restored===undefined)throw Error('restore')
          let maxError=0,minRatio=1,first
          const n=Math.max(compact?3:1,Math.ceil((l-c)/.48))
          const m=Math.max(compact?6:1,Math.ceil(2*c/.48))
          const advance=(u,v)=>{
            const X=x+u*a.tx+v*b.tx,Z=z+u*a.tz+v*b.tz
            const vx=X-p.x,vz=Z-p.z,move=Math.hypot(vx,vz)
            const dt=Math.min(.05,move/10)
            if(!dt)return
            const q=wall.step({x:p.x,z:p.z,vx:vx/dt,vz:vz/dt,heading:Math.atan2(vx,-vz),steering:.24},dt)
            const gap=Math.hypot(q.x-X,q.z-Z)
            if(gap>.002&&!first)first={u,v,hit:wall.road?.key,gap}
            maxError=Math.max(maxError,gap)
            worst=Math.max(worst,gap)
            minRatio=Math.min(minRatio,Math.hypot(q.vx,q.vz)*dt/move)
            if(Math.hypot(q.x-p.x,q.z-p.z)>move+.0002)drift++
            steps++
            p=q
          }
          for(let i=1;i<=n;i++)advance(l-(l-c)*i/n,0)
          for(let i=1;i<=m;i++)advance(c*(1-i/m)**2,c*(i/m)**2)
          for(let i=1;i<=n;i++)advance(0,c+(l-c)*i/n)
          trials++
          if(minRatio<.70)stops++
          const target=wall.road
          if(target?.key!==b.h.key)outlets++
          if((maxError>.002||minRatio<.98||target?.key!==b.h.key)&&issues.length<5){
            issues.push({key,from:a.h.key,to:b.h.key,actual:target?.key,street:b.h.line.name,
              away:target?.distance,headingMatch:target&&Math.abs(b.tx*target.tx+b.tz*target.tz),maxError,minRatio,first})
          }
        }
      }
    }
    index.dispose()
  }
  console.log(JSON.stringify({city,sites,stats,all,trials,steps,short,skipped,wrong:outlets,drift,stops,worst,issues}))
  return {issues,trials,drift,all,skipped}
}

try{
  const cities=process.argv.length>2?process.argv.slice(2):defaults
  for(const row of cities.map(check)){
    assert.ok(row.trials>0)
    assert.equal(row.trials+row.skipped,row.all)
    assert.equal(row.drift,0)
    assert.deepEqual(row.issues,[])
  }
}finally{await server.close()}
