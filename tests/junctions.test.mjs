import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'vite'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {RoadIndex}=await load('map/roadIndex')
const {RoadConstraint}=await load('vehicle/roadConstraint')
const {TileBuilder}=await load('workers/geometry')
const {junctionContact}=await load('vehicle/junction')
const close=(a,b,e=.001)=>assert.ok(Math.abs(a-b)<=e,`${a} should be within ${e} of ${b}`)
const point=(x,z)=>({x,z})

function scenario(t,arms,x,z,half=1) {
  const frame=new LocalFrame()
  const tile=frame.tileAt(0,0),span=frame.tileSize(15)
  const c=frame.tilePosition(tile),o=frame.toGeo(c.x+span/2,c.z+span/2)
  frame.reset(o.lon,o.lat)
  const pose=frame.tileTransform(tile)
  const lines=arms.map(([coords,width=10,tags={}])=>({
    points:Float32Array.from(coords.flatMap(([x,z])=>[(x-pose.x)/pose.scale,(z-pose.z)/pose.scale])),
    width:width/pose.scale,id:'',oneWay:0,roadClass:'primary',layer:0,brunnel:'',access:'unspecified',...tags}))
  let emit
  const index=new RoadIndex({onCenterlines(fn){
    emit=fn
    fn({type:'load',source:'archive',tile,lines});return ()=>{}
  }},frame)
  t.after(()=>index.dispose())
  const wall=new RoadConstraint(index,half)
  let p=wall.step({x,z,heading:Math.PI/2,vx:0,vz:0},0)
  return {index,wall,lines,get p(){return p},set(x,z){p.x=x;p.z=z},
    replace(){
      emit({type:'unload',tile})
      emit({type:'load',source:'live',tile,lines:lines.map(h=>({...h})).reverse()})
    },
    step(vx,vz,steering=0,dt=.01){
      const q=wall.step({...p,vx,vz,steering,heading:Math.atan2(vx,-vz)},dt)
      assert.ok(Math.hypot(q.x-p.x,q.z-p.z)<=Math.hypot(vx,vz)*dt+.005,'jumped outside this step '+JSON.stringify({p,q,vx,vz}))
      p=q
      return p
    }}
}

test('T entrance at the road edge and at the stop bar stays open in both directions',t=>{
  for(const gap of [0,2,4.67])for(const turn of [-1,1]){
    const arms=[[[[-60,0],[60,0]]],[[[0,65],[0,gap]],8]]
    const ride=scenario(t,arms,0,18)
    for(let i=0;i<120;i++)ride.step(0,-15)
    close(ride.p.z,0)
    for(let i=0;i<125;i++)ride.step(turn*14,0)
    close(ride.p.x,turn*17.5)
    const back=scenario(t,arms,-20,0)
    for(let i=0;i<100;i++)back.step(20,0)
    for(let i=0;i<100;i++)back.step(0,20)
    close(back.p.z,20)
  }
})

test('only the exposed corner is solid, not the union of four inset walls',t=>{
  const axes=[[[[-50,0],[50,0]]],[[[0,-50],[0,50]]]]
  const drive=scenario(t,axes,0,0)
  const near=(x,z)=>junctionContact(drive.index.query(x,z,12),x,z,1)
  close(near(4.24,4.24).distance,1)
  close(near(4.43,4.43).distance,.57*Math.SQRT2)
  drive.set(3.95,3.95)
  for(let i=0;i<3;i++)assert.equal(drive.step(8,8).sliding,false)
  const edge=drive.step(12,12)
  assert.equal(edge.sliding,true)
  close(Math.hypot(edge.x-5,edge.z-5),1)
  assert.ok(Math.hypot(edge.vx,edge.vz)<.02)
})

test('a shallow multi-section fork stays selectable after the common vertex recedes',t=>{
  for(const sign of [1,-1]){
    const roads=[[[[-50,0],[0,0]]],[[[0,0],[7,0],[15,0],[18,0],[27,0],[95,0]]],
      [[[0,0],[8,sign*.83],[17,sign*1.75],[24,sign*2.5],[33,sign*3.4],[95,sign*10]]]]
    const drive=scenario(t,roads,-12,0)
    for(let i=0;i<160;i++)drive.step(20,0)
    for(let i=0;i<160;i++){
      const p=drive.step(20,sign*(i<43?5.6:2.1),sign*.42)
      assert.ok(p.vx>19.9&&!p.sliding,JSON.stringify([i,p]))
    }
    assert.equal(drive.wall.road.line,drive.lines[2])
    close(drive.p.x,52)
  }
})

test('a parallel lane, a disconnected stub and a stacked crossing cannot steal a turn',t=>{
  const drive=scenario(t,[[[[-55,0],[45,0]]],[[[-55,6],[45,6]]],
    [[[0,44],[0,6]]],[[[0,50],[0,-50]],16,{layer:1}]],-12,0)
  for(let i=0;i<60;i++)drive.step(20,0)
  for(let i=0;i<90;i++)drive.step(0,22,1)
  close(drive.p.z,4)
  assert.equal(drive.wall.road.line,drive.lines[0])
  const stop=scenario(t,[[[[-60,0],[0,0]]],[[[4,0],[90,0]]]],-12,0)
  for(let i=0;i<80;i++)stop.step(20,0)
  close(stop.p.x,0)
  close(stop.p.vx,0)
})

test('neutral travel clears the narrowing into the continuation while steering selects the side street',t=>{
  const arms=[[[[-80,0],[0,0]],14],[[[0,0],[65,0]],8],[[[0,-65],[0,50]],9]]
  const drive=scenario(t,arms,-51,0)
  drive.set(-51,-5.91)
  let vx=40,vz=0
  for(let i=0;i<211;i++){
    const p=drive.step(vx,vz)
    vx=p.vx;vz=p.vz
    assert.ok(vx>36.5,JSON.stringify([i,p]))
  }
  assert.ok(drive.p.x>28&&Math.abs(drive.p.z)<=3.001)
  assert.equal(drive.wall.road.line,drive.lines[1])
  const go=scenario(t,arms,-12,0)
  for(let i=0;i<80;i++)go.step(15,0)
  for(let i=0;i<80;i++)go.step(0,-15,-1)
  assert.equal(go.wall.road.line,go.lines[2])
  close(go.p.z,-12)
})

test('a large storefront crossing the whole road becomes two closed shopfronts with a lit passage',()=>{
  const b=new TileBuilder(120)
  b.road([point(3,60),point(117,60)],{class:'primary',width:10})
  const shell=[point(40,23),point(77,23),point(77,89),point(40,89)]
  b.building([shell],24,0,0xefe8e4,172)
  const {meshes,centerlines,plan}=b.finish({x:0,y:0,z:15},'live')
  const {wallStarts,positions:p,uvs,normals}=meshes.buildings
  assert.equal(centerlines.length,1)
  assert.equal(plan[0],4)
  assert.ok(uvs.includes(-49)&&uvs.includes(-50)&&normals.includes(-1))
  const sides=new Set()
  for(const w of wallStarts){
    if(p[w*3+1]>5.3)continue
    const a=p[w*3+2]-60,b=p[w*3+8]-60
    assert.ok(a*b>0&&Math.min(Math.abs(a),Math.abs(b))>5)
    sides.add(Math.sign(a))
  }
  assert.equal(sides.size,2)
})

test('steered turns can leave a five-way intersection on any arm, including in reverse',t=>{
  const angles=[-104,-48,0,23,92]
  for(const scale of [1,-1])for(const target of angles){
    const angle=target*Math.PI/180
    const arms=[[[[-61,0],[0,0]],12]]
    for(const deg of angles){
      const a=deg*Math.PI/180
      const points=[0,4.7,10,19.8,58].map(r=>[Math.cos(a)*r,Math.sin(a)*r])
      arms.push([scale<0?points.reverse():points,deg===0?10:7,{oneWay:scale}])
    }
    // An expressway and a cul-de-sac which both look closer in projection.
    arms.push([[[0,53],[0,-53]],26,{layer:1}],[[[7,12],[50,42]],5])
    const f=scenario(t,arms,-20,0)
    const steering=Math.sign(angle),c=Math.cos(angle),s=Math.sin(angle)
    let x=-20,z=0
    // Ease through the turn on a quadratic and drive out to 35 metres.
    const visit=(u,v)=>{
      const vx=(u-x)*100,vz=(v-z)*100
      const p=f.step(vx,vz,steering)
      assert.equal(f.wall.currentLayer,0)
      assert.ok(!p.sliding,JSON.stringify({target,u,v,p}))
      close(p.x,u)
      close(p.z,v)
      x=u;z=v
    }
    for(let i=1;i<=80;i++)visit(-20+i*.2,0)
    for(let i=1;i<=40;i++){
      const t=i/40
      visit(-4*(1-t)**2+4*t*t*c,4*t*t*s)
    }
    for(let i=1;i<=155;i++)visit((4+i*.2)*c,(4+i*.2)*s)
    assert.equal(f.wall.road.line,f.lines[1+angles.indexOf(target)])
  }
})

test('opposing skew T entrances remain open while the closed edge remains a wall',t=>{
  for(const degrees of [28,51,90,132,151])for(const sign of [-1,1]){
    const a=degrees*Math.PI/180,c=Math.cos(a),s=sign*Math.sin(a)
    const reach=4.92/Math.abs(s)
    const f=scenario(t,[[[[-70,0],[70,0]],10],[[[c*60,s*60],[c*reach,s*reach]],7]],c*22,s*22)
    for(let i=0;i<110;i++){
      const p=f.step(-20*c,-20*s,-sign)
      assert.ok(!p.sliding,JSON.stringify({degrees,i,p}))
    }
    close(f.p.x,0)
    close(f.p.z,0)
    for(let i=0;i<50;i++)f.step(0,-20*sign,sign)
    close(f.p.z,-4*sign)
  }
})

test('B shows the exposed kerb, no orange bar through a side street, and disposes on toggling',async t=>{
  const {Scene}=await import('three')
  const {RoadDebug}=await load('ui/roadDebug')
  const {clearance}=await load('visuals/district')
  const scene=new Scene()
  const f=scenario(t,[[[[-60,0],[60,0]]],[[[0,60],[0,1]],8]],0,0)
  close(clearance(f.index,-15,9,15,9),-4)
  close(clearance(f.index,-15,-8,15,-8),3)
  const debug=new RoadDebug(scene,f.index,1)
  let drops=0
  for(let i=0;i<12;i++){
    debug.setEnabled(true)
    debug.update(0,0)
    const lines=scene.children[0],g=lines.geometry
    const c=g.getAttribute('color'),p=g.getAttribute('position')
    let through=false,open=false,opposite=false,rounded=false
    for(let j=0;j<g.drawRange.count;j+=2){
      const a=p.getX(j),b=p.getX(j+1),z=p.getZ(j)
      if(c.getZ(j)>c.getX(j)){
        if(a*b<0&&Math.abs(z)<.002)through=true
      }else{
        if(a*b<0&&Math.abs(z+4)<.002)opposite=true
        if(a*b<0&&Math.abs(z-4)<.002)open=true
        if(Math.abs(Math.abs(a)-4)<.95&&z>4.01&&z<4.99)rounded=true
      }
    }
    assert.ok(through&&opposite&&!open&&rounded)
    g.addEventListener('dispose',()=>drops++)
    lines.material.addEventListener('dispose',()=>drops++)
    debug.setEnabled(false)
    assert.equal(scene.children.length,0)
  }
  debug.dispose()
  assert.equal(drops,24)
})

test('map driving shows the same open T and only the occupied deck, without 3D allocations',async t=>{
  const {Scene}=await import('three')
  const {RoadDebug}=await load('ui/roadDebug')
  const original=globalThis.Path2D
  t.after(()=>{
    if(original===undefined)delete globalThis.Path2D
    else globalThis.Path2D=original
  })
  globalThis.Path2D=class{
    lines=[]
    moveTo(x,z){this.a=x;this.b=z}
    lineTo(x,z){this.lines.push([this.a,this.b,x,z])}
  }
  const f=scenario(t,[[[[-60,0],[60,0]]],[[[0,60],[0,1]],8],
    [[[20,-60],[20,60]],10,{layer:1,brunnel:'bridge'}]],0,0)
  const scene=new Scene()
  let layer=0
  const debug=new RoadDebug(scene,f.index,1,()=>layer)
  const paths=[]
  const ctx={save(){},restore(){},setLineDash(){},stroke(path){paths.push(path)}}
  debug.setEnabled(true)
  debug.update(0,0)
  debug.drawPlan(ctx,5)
  const across=z=>paths[0].lines.some(([a,b,c,d])=>a*c<0&&Math.max(Math.abs(b-z),Math.abs(d-z))<.002)
  assert.ok(across(-4)&&!across(4))
  assert.ok(paths.at(-1).lines.every(([x])=>Math.abs(x-20)>.01))
  layer=1
  paths.length=0
  debug.update(0,0)
  debug.drawPlan(ctx,5)
  assert.equal(paths.at(-1).lines.length,1)
  close(paths.at(-1).lines[0][0],20)
  assert.equal(paths[0].lines.length,2)
  assert.equal(scene.children.length,0)
  debug.setEnabled(false)
  paths.length=0
  debug.drawPlan(ctx,5)
  assert.equal(paths.length,0)
})

function deckContains(g,width){
  const p=g.positions
  return (x,z,kind)=>{
    for(let i=0;i<g.indices.length;i+=3){
      const a=3*g.indices[i],b=3*g.indices[i+1],c=3*g.indices[i+2]
      if(g.roadInfo[a+2]!==kind||width!==undefined&&Math.abs(g.roadInfo[a]-width)>.01)continue
      const side=(u,v)=>(x-p[u])*(p[v+2]-p[u+2])-(z-p[u+2])*(p[v]-p[u])
      const d=[side(a,b),side(b,c),side(c,a)]
      if(d.every(n=>n>=0)&&d.some(n=>n>.00001))return true
    }
    return false
  }
}

test('joined asphalt suppresses the gutter, fills outer bends and preserves a finite street end',()=>{
  const b=new TileBuilder(130)
  const street={class:'primary',width:10}
  b.road([point(5,35),point(125,35)],street)
  b.road([point(51,125),point(51,39.95)],{class:'minor',width:8})
  b.road([point(76,81),point(105,81)],street)
  b.road([point(105,81),point(105,121)],street)
  const inside=deckContains(b.finish({x:0,y:0,z:15},'live').meshes.roads)
  assert.ok(inside(51,39.85,-1))
  assert.ok(!inside(51,40.15,2))
  assert.ok(inside(107,79,-1))
  assert.ok(!inside(109.8,76.2,-1))
  assert.ok(!inside(105,124,0))
})

test('a generated motorway landing loses its dark shoulders only inside the ground-level opening',()=>{
  function deck(gridLink,layer,reverse){
    const b=new TileBuilder(120)
    const ramp=()=>b.road([point(62,8),point(62,60)],
      {class:'motorway',width:7.52,lanes:2,oneWay:1,gridLink,layer,bridge:!!layer})
    const street=()=>b.road([point(0,60),point(120,60)],{class:'primary',width:14})
    if(reverse){ramp();street()}else{street();ramp()}
    const data=b.finish({x:0,y:0,z:15},'mock')
    assert.deepEqual([...data.centerlines.find(l=>l.roadClass==='motorway').points],[62,8,62,60])
    return deckContains(data.meshes.roads,7.52)
  }
  for(const reverse of [true,false]){
    const exit=deck(true,0,reverse),upper=deck(true,2,reverse),measured=deck(false,0,reverse)
    for(const x of [58.4,65.6]){
      assert.ok(exit(x,25,0)&&upper(x,57,0)&&measured(x,57,0))
      assert.ok(exit(x,57,-1)&&!exit(x,57,0))
    }
  }
})

function driverContext(t) {
  const original=[globalThis.window,globalThis.document]
  globalThis.window=new EventTarget()
  globalThis.document=Object.assign(new EventTarget(),{createElement:()=>({getContext:()=>({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),putImageData(){},
  })})})
  t.after(()=>{
    for(const [i,key] of ['window','document'].entries()) {
      if(original[i])globalThis[key]=original[i]
      else delete globalThis[key]
    }
  })
}

test('a driver can turn left or right with the real tyre and steering model, without a lateral jump',async t=>{
  const {TestCar}=await load('vehicle/testCar')
  driverContext(t)
  for(const sign of [-1,1]){
    const f=scenario(t,[[[[-75,0],[0,0]],12],[[[0,-60],[0,60]],14],
      [[[-50,-40],[50,40]],13,{layer:2}]],-24,0)
    const car=new TestCar()
    car.reset(Math.PI/2)
    car.position.x=-24
    car.vx=12
    const name=sign<0?'left':'right'
    for(let i=0;i<300;i++){
      const x=car.position.x,z=car.position.z
      car.setInput(name,x>=-8&&sign*(car.heading-Math.PI/2)<1.42)
      car.setInput('forward',Math.abs(car.speed)<11.5)
      car.update(1/60,f.wall)
      assert.ok(Math.hypot(car.position.x-x,car.position.z-z)<.23)
      assert.equal(f.wall.currentLayer,0)
      assert.ok(!f.wall.recovering)
    }
    assert.ok(sign*car.position.z>20&&Math.abs(car.position.x)<=6.01,car.position.toArray().join(','))
    assert.equal(f.wall.road.line,f.lines[1])
    car.dispose()
  }
})

test('a closed T dissipates forward speed before impact; R leaves a blind alley facing out',t=>{
  const f=scenario(t,[[[[-80,0],[0,0]],10],[[[0,50],[0,-50]],10]],-45,0)
  let vx=70
  for(let i=0;i<175;i++){
    const p=f.step(vx,0)
    assert.ok(vx-p.vx<8,'instantaneous brake '+vx+' -> '+p.vx)
    vx=p.vx
  }
  close(f.p.x,4)
  const spur=scenario(t,[[[[-54,0],[0,0]],7]],-3,0)
  for(let i=0;i<50;i++)spur.step(11,0)
  spur.wall.recenter()
  const q=spur.wall.step(spur.p,0)
  assert.ok(Math.sin(q.heading)<-.99)
})

test('offline continuation is explicit, direction-preserving, and never inferred at a genuine end',async t=>{
  const {boundaries,outlets}=await load('map/seams')
  const {buildMock}=await load('workers/decode')
  const {linkedNetwork}=await load('vehicle/junction')
  for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){
    const frame=new LocalFrame(11,62)
    const tile=frame.tileAt(0,0),next={z:15,x:tile.x+dx,y:tile.y+dy}
    const span=frame.tileGroundSize(tile)
    const b=new TileBuilder(span,undefined,true)
    const p=(u,t)=>point(span*(.5+dx*u-dy*t),span*(.5+dy*u+dx*t))
    b.road([p(0,0),p(.75,.1)],{class:'primary',width:11.25,oneWay:1})
    b.road([p(.68,-.2),p(0,-.15)],{class:'trunk',width:9,oneWay:1,layer:2,bridge:true})
    b.road([p(0,.22),p(.5,.22)],{class:'minor',width:5}) // real node
    b.road([p(0,.3),p(.7,.31)],{class:'minor',width:5,access:'private'})
    const real=b.finish(tile,'archive')
    const size=id=>frame.tileGroundSize(id),read=id=>id.x===tile.x&&id.y===tile.y?real:undefined
    const borders=boundaries(next,read,size)
    assert.equal(borders.length,1)
    assert.deepEqual(borders[0].entries.map(e=>e.oneWay),[1,-1])
    assert.equal(outlets(real,span).flatMap(e=>e.entries).length,2)
    assert.equal(boundaries(next,read,size,borders),borders)
    assert.equal(boundaries(next,()=>undefined,size,borders),borders)
    const grid=buildMock({id:next,source:'mock',size:size(next),fronts:borders,planOnly:true})
    const index=new RoadIndex({onCenterlines(fn){
      for(const data of [real,grid])fn({type:'load',tile:data.id,source:data.source,lines:data.centerlines})
      return ()=>{}
    }},frame)
    t.after(()=>index.dispose())
    const all=[...index.segments()]
    for(const h of all.filter(h=>h.source==='archive'&&h.line.oneWay)){
      const links=all.filter(b=>b.source==='mock'&&linkedNetwork(h,b))
      assert.equal(links.length,1)
      const g=links[0],back=h.line.layer===2
      close(h.width,g.width)
      close(g.ax,back?h.ax:h.bx)
      close(g.az,back?h.az:h.bz)
      close(g.directionX,h.directionX)
      close(g.directionZ,h.directionZ)
      assert.equal(g.line.layer,h.line.layer)
      const walls=new RoadConstraint(index,1.12)
      let p={x:g.ax-12*g.tx,z:g.az-12*g.tz,heading:Math.atan2(g.tx,-g.tz),vx:0,vz:0}
      p=walls.step(p,0)
      for(let i=0;i<50;i++){
        const old=p
        p=walls.step({...p,vx:90*g.tx,vz:90*g.tz,steering:.3},.004)
        assert.equal(walls.currentLayer,h.line.layer)
        assert.ok(!walls.recovering)
        close(Math.hypot(old.x-p.x,old.z-p.z),.36,.0002)
      }
      assert.equal(walls.road.source,'mock')
      assert.equal(walls.road.line.outlet,true)
      for(let i=0;i<30;i++)
        p=walls.step({...p,vx:-90*g.tx,vz:-90*g.tz,steering:.3},.004)
      assert.equal(walls.road.source,'archive')
    }
  }
})

test('the two station passages and the Dōgenzaka junction stay open in the actual Shibuya data',async t=>{
  const {unpackDistrict}=await load('map/archive')
  const {buildLive}=await load('workers/decode')
  const {sectionGap}=await load('map/streetJoint')
  const {departureByName}=await load('core/cities')
  const site=departureByName('tokyo')
  const frame=new LocalFrame(site.lon,site.lat),tile=frame.tileAt(0,0)
  const entries=unpackDistrict(Uint8Array.from(gunzipSync(readFileSync('src/data/atlas/tokyo.bin'))).buffer)
  const sourceId={x:tile.x>>1,y:tile.y>>1,z:14}
  const bytes=entries.get((sourceId.y<<14)+sourceId.x).slice().buffer
  const data=buildLive({id:tile,sourceId,source:'archive',size:frame.tileGroundSize(tile),valley:true,bytes})
  const index=new RoadIndex({onCenterlines(fn){
    fn({type:'load',tile,source:data.source,lines:data.centerlines});return ()=>{}
  }},frame)
  t.after(()=>index.dispose())
  const pose=frame.tileTransform(tile),mesh=data.meshes.buildings,v=mesh.positions
  const surveyed=mesh.wallStarts
  assert.ok(surveyed.length>100)
  for(const [x,z] of [[-18,70],[0,-110]]){
    const h=index.nearest(x,z)
    assert.ok(h.distance<8)
    for(const i of surveyed){
      const k=i*3
      if(v[k+1]>3.45||v[k+4]<.45)continue
      const d=sectionGap(pose.x+v[k]*pose.scale,pose.z+v[k+2]*pose.scale,
        pose.x+v[k+6]*pose.scale,pose.z+v[k+8]*pose.scale,h.ax,h.az,h.bx,h.bz)
      assert.ok(d>=(h.width*.5-.01)**2)
    }
  }
  assert.ok(mesh.uvs.includes(-49))
  const walls=new RoadConstraint(index,1.12)
  walls.reset(site.laneOffset,'tokyo')
  let p=walls.step({x:0,z:0,vx:0,vz:0,heading:site.heading??-Math.PI/2},0)
  let min=Infinity
  for(let i=0;i<800;i++){
    const prev=p,v=Math.max(30,Math.hypot(p.vx,p.vz))
    p=walls.step({...p,vx:Math.sin(p.heading)*v,vz:-Math.cos(p.heading)*v},.005)
    if(p.x< -71&&p.x> -118)min=Math.min(min,Math.hypot(p.x-prev.x,p.z-prev.z)/.005)
  }
  assert.ok(p.x< -122&&min>25,JSON.stringify({p,min}))
})

test('a cross street permits a U-turn there but never joins parallel traffic downstream',t=>{
  // With inferred widths the two one-way ribbons can even overlap in plan.
  // A remote crossing behind the car is no longer a way round the median.
  for(const offset of [7.35,10])for(const direction of [-1,0,1]){
    const roads=[[[[-70,0],[70,0]],8,{oneWay:1}],[[[-70,offset],[70,offset]],8,{oneWay:direction}],
      [[[0,-30],[0,35]],8]]
    const ride=scenario(t,roads,-15,0)
    ride.set(-15,2.92)
    for(let i=0;i<190;i++)ride.step(20,0)
    for(let i=0;i<65;i++)ride.step(6,16,1)
    close(ride.p.z,3)
    assert.equal(ride.wall.road.line,ride.lines[0])

    const uTurn=scenario(t,roads,-12,0)
    for(let i=0;i<60;i++)uTurn.step(20,0)
    for(let i=0;i<50;i++)uTurn.step(0,offset*2,1)
    for(let i=0;i<90;i++)uTurn.step(-20,0,1)
    close(uTurn.p.x,-18)
    close(uTurn.p.z,offset)
    assert.equal(uTurn.wall.road.line,uTurn.lines[1])
  }
})

test('random compound exits never move the car farther than its drive step',()=>{
  let seed=321654987
  const pick=()=>{
    seed=Math.imul(1664525,seed)+1013904223|0
    return (seed>>>0)/4294967296
  }
  // Keep a small sweep plus the exact trials which previously shifted
  // sideways on release from a short connector. No random test failures.
  const retained=new Set([195,584,618,1206,2578,2730])
  for(let n=0;n<=2730;n++){
    const count=2+Math.floor(pick()*5),width=4+pick()*16
    const roads=[[[[-65,0],[0,0]],width]]
    let heading=0
    for(let i=0;i<count;i++){
      const a=(pick()-.5)*(i?Math.PI*1.58:.29),w=3+pick()*15
      const x=Math.cos(a),z=Math.sin(a),r=pick()*8+2
      roads.push([[[0,0],[x*r,z*r],[x*47,z*47]],w])
      if(pick()<.5)heading=a
    }
    const offset=(pick()-.5)*(width-2),turnAt=pick()*11+5
    const turn=heading+(pick()-.5)*.23,v=12+pick()*45
    if(n>=96&&!retained.has(n))continue
    const release=[]
    const s=scenario({after:f=>release.push(f)},roads,-13,0)
    s.set(-13,offset)
    try{
      for(let j=0;j<195;j++){
        const along=j*.195-turnAt+4,a=turn*Math.min(1,Math.max(0,along/8))
        const p=s.step(v*Math.cos(a),v*Math.sin(a),along>=0?Math.sign(a):0,.195/v)
        assert.ok(Math.hypot(p.vx,p.vz)<=v+.00001,'uncommanded acceleration at '+n)
      }
    }finally{for(const free of release)free()}
  }
})

test('at grade, only the through route gets short guide dashes, even if feature order reverses',()=>{
  function marks(order,layer) {
    const b=new TileBuilder(120)
    const main=()=>b.road([point(0,60),point(120,60)],{class:'primary',width:12,lanes:2})
    const side=()=>b.road([point(60,0),point(60,120)],{class:'secondary',width:10,lanes:2,layer})
    if(order){main();side()}else{side();main()}
    const g=b.finish({x:0,y:0,z:15},'live').meshes.roads
    const dots=[]
    for(let k=0;k<g.positions.length;k+=3){
      if(g.roadInfo[k+2]!==1)continue
      const [x,y,z]=g.positions.slice(k,k+3)
      if(Math.abs(x-60)<4.85&&Math.abs(z-60)<5.85)dots.push([x,y,z])
    }
    return dots
  }
  const dots=marks(true,0)
  assert.ok(dots.length>=10)
  assert.ok(dots.every(([x,y,z])=>Math.abs(z-60)<.07&&Math.abs(y-.37)<.001))
  assert.deepEqual(dots,marks(false,0))
  assert.ok(!marks(true,1).some(([x,y,z])=>Math.abs(y-.37)<.001))
})

test('the open 109 forecourt has a round island, three free portals and no internal median',async t=>{
  const {forkContact,forkEdges}=await load('map/fork')
  const {taper}=await load('vehicle/junction')
  const {Scramble}=await load('workers/scramble')
  const frame=new LocalFrame(),tile=frame.tileAt(0,0),size=frame.tileGroundSize(tile)
  const road=Scramble.forTile(tile,size),b=new TileBuilder(size,tile)
  // Public street network and a grade-separated overhead path.
  const node=road.at(-87.368,-.191)
  const main={class:'tertiary',width:8}
  road.road(b,[node,road.at(-110.657,9.028),road.at(-198.96,38.14)],main)
  const shared=[road.at(-264.463,-91.892),road.at(-98.527,-14.747),road.at(-92.22,-8.924),
    node,road.at(-79.605,-3.102),road.at(-61.652,-6.013)]
  road.road(b,shared,main)
  road.road(b,shared,{...main,layer:1,bridge:true})
  b.plaza(road)
  const data=b.finish(tile,'archive')
  const index=new RoadIndex({onCenterlines(fn){
    fn({type:'load',tile,source:'archive',lines:data.centerlines});return ()=>{}
  }},frame)
  t.after(()=>index.dispose())
  assert.ok(data.centerlines.every(h=>!h.layer||!h.fork))
  const hits=index.query(-92,-2,22).filter(h=>h.fork)
  assert.equal(hits.length,6)
  const fork=hits[0].fork
  close(fork.x,0);close(fork.z,0);close(fork.k,1)
  assert.equal(forkContact(fork,-100,-5,1.12).error,0)
  assert.ok(forkContact(fork,-102.5,-6.6,1.12).error>.58)
  assert.equal(forkContact(fork,-105,-6,1.12),undefined)
  for(const [x,z] of [[-109,8.5],[-111,-20.5],[-68,-5]]){
    assert.equal(forkContact(fork,x,z,1.12).error,0)
  }
  const moving={x:-92,z:-5,vx:-19,vz:0,heading:-Math.PI/2,steering:.3}
  assert.equal(taper(moving,hits[0],hits,1.12,.01,19),moving)
  const wall=new RoadConstraint(index,1.12)
  let car=wall.step({...moving,x:-78,z:-3},0)
  // Explicit steering can reach right up to the island, never through it.
  assert.equal(wall.currentLayer,0,'spawn')
  car.z=-5
  for(let i=0;i<200;i++){
    const q=wall.step({...car,vx:-19,vz:0,steering:.3},.01)
    assert.equal(wall.currentLayer,0,'switched at '+i+' '+JSON.stringify({q,car,key:wall.road?.key}))
    assert.ok(Math.hypot(q.x-car.x,q.z-car.z)<.191)
    if(q.x< -92){
      const contact=forkContact(fork,q.x,q.z,1.12)
      assert.ok(contact&&contact.error<.003)
    }
    car=q
  }
  assert.ok(car.x< -99&&wall.currentLayer===0,JSON.stringify({car,layer:wall.currentLayer,key:wall.road?.key}))
  const shift=frame.rebaseIfNeeded(2210,-730)
  assert.ok(shift)
  const moved=index.resolve(hits[0].key,0,0).fork
  const projection=frame.toLocal(139.7004,35.6595)
  close(moved.x,projection.x);close(moved.z,projection.z)
  for(const [u,v] of forkEdges[2].slice(3,-3)){
    const x=moved.x+(u+.015)*moved.k,z=moved.z+v*moved.k
    assert.ok(forkContact(moved,x,z,1.12).error>1.09)
  }
})

test('Shibuya 109 · 56 GT paths and full throttle for the entire garage at two frame rates',async t=>{
  const {TestCar}=await load('vehicle/testCar')
  const {Grade}=await load('map/grade')
  const {unpackDistrict}=await load('map/archive')
  const {departureByName}=await load('core/cities')
  const {buildLive}=await load('workers/decode')
  const site=departureByName('tokyo')
  const frame=new LocalFrame(site.lon,site.lat),tile=frame.tileAt(0,0)
  const entries=unpackDistrict(Uint8Array.from(gunzipSync(readFileSync('src/data/atlas/tokyo.bin'))).buffer)
  const sourceId={x:tile.x>>1,y:tile.y>>1,z:14}
  const bytes=entries.get((sourceId.y<<14)+sourceId.x).slice().buffer
  const {centerlines}=buildLive({id:tile,sourceId,source:'archive',size:frame.tileGroundSize(tile),
    valley:true,planOnly:true,bytes})
  const index=new RoadIndex({onCenterlines(fn){
    fn({type:'load',tile,source:'archive',lines:centerlines});return ()=>{}
  }},frame)
  const wall=new RoadConstraint(index,1.12),terrain=Grade.at(frame,true)
  let car
  t.after(()=>{car?.dispose();index.dispose()})
  driverContext(t)
  car=new TestCar()
  car.configure('gt',site.driveSide)
  let testCount=0
  for(const hz of [20,60])for(const speed of [10,16,23,120]){
    for(const when of speed===120?[0]:[64,70,74,77,80,83,85,87,90]){
      const dt=1/hz,label=JSON.stringify({hz,speed,when})
      wall.reset(site.laneOffset,'tokyo')
      car.reset(site.heading)
      for(let i=0;i<21;i++)car.update(.05,wall,terrain)
      let steering=0,min=Infinity
      for(let i=0;i<hz*20&&car.position.x> -132;i++){
        const {x,z}=car.position,v=Math.abs(car.speed)
        car.setInput('forward',v<speed)
        if(when&&x< -when)steering+=dt
        car.setInput('right',steering>0&&steering<.544)
        car.update(dt,wall,terrain)
        const d=Math.hypot(car.position.x-x,car.position.z-z)/dt
        if(x< -70)min=Math.min(min,d)
        assert.ok(d<=v+dt*12+.003&&wall.currentLayer===0&&!wall.recovering,label)
      }
      const north=car.position.z< -23
      assert.ok(car.position.x< -131&&(north||car.position.z>11)&&min>4.8,label+' '+min)
      if(when===74)assert.ok(north&&min>speed*.92,label)
      if(!when)assert.ok(!north&&min>30,label)
      testCount++
    }
  }
  assert.equal(testCount,56)
  // Full throttle exposes a second contact after the rounded nose.
  // Check the whole approach and both sides of the exit portal, not
  // just an average speed or whether the driver eventually got out.
  const {garage}=await load('vehicle/garage')
  const {forkContact}=await load('map/fork')
  for(const model of Object.keys(garage))for(const hz of [20,60]){
    const dt=1/hz,label=JSON.stringify({model,hz})
    wall.reset(site.laneOffset,'tokyo')
    car.configure(model,site.driveSide)
    car.reset(site.heading)
    for(let i=0;i<21;i++)car.update(.05,wall,terrain)
    car.setInput('forward',true)
    let last=0,checked=0
    for(let i=0;i<hz*10&&car.position.x> -132;i++){
      const {x,z}=car.position,heading=car.heading
      car.update(dt,wall,terrain)
      const p=car.position,v=Math.hypot(p.x-x,p.z-z)/dt
      if(p.x< -65){
        assert.ok(v>=last-.03&&!wall.sliding,label+' '+[x,z,v,last])
        assert.ok(Math.abs(car.heading-heading)<.85*dt,label+' '+x+' yaw')
        if(wall.road.fork){
          const contact=forkContact(wall.road.fork,p.x,p.z,1.12+.15)
          if(contact){assert.ok(!contact.error,label+' '+x+' clearance');checked++}
        }
      }
      last=v
    }
    assert.ok(car.position.x< -131&&car.position.z>11&&checked>hz*.8,label)
  }
})

test('shallow tunnel decks reserve space for traffic even under another street’s rows of lamps',()=>{
  function street(withTunnel){
    const b=new TileBuilder(310)
    b.road([point(-20,130),point(350,130)],{class:'primary',width:9})
    if(withTunnel)b.road([point(-20,130),point(350,130)],
      {class:'motorway',width:35,layer:-1,tunnel:true})
    return b.finish({z:15,x:0,y:0},'live')
  }
  const open=street(false),covered=street(true)
  for(const k of ['lamps','trees','shrubs']){
    assert.ok(open.furniture[k].length>0,k)
    assert.equal(covered.furniture[k].length,0,k)
  }
  assert.equal(covered.centerlines.length,2)
  assert.equal(covered.centerlines[1].brunnel,'tunnel')
})

test('live replacement or replay at a rounded intersection cannot snap to a single arm',t=>{
  const roads=[[[[-50,0],[50,0]]],[[[0,-50],[0,50]]]]
  const car=scenario(t,roads,0,0)
  car.set(3.95,3.95)
  for(let i=0;i<3;i++)car.step(9,9,1)
  const {x,z}=car.p,key=car.wall.road.key
  assert.ok(x>4&&z>4)
  car.replace()
  const q=car.step(9,-9,-1)
  assert.ok(!car.wall.recovering&&!q.sliding)
  assert.equal(car.wall.road.source,'live')
  close(q.x,x+.09)
  close(q.z,z-.09)
  const replay=new RoadConstraint(car.index,1)
  assert.ok(replay.restore({x,z,key,heading:Math.PI/2,source:'archive',layer:0})>0)
  assert.equal(replay.restore({x:4.9,z:4.9,key,heading:Math.PI/2,source:'live',layer:0}),undefined)
})


test('a small deliberate turn claims the new lane before a shallow Y separates',t=>{
  const arms=[[[[-54,0],[60,0]],8],[[[0,0],[60,3.2]],8]]
  const steer=scenario(t,arms,-8,0)
  for(let j=0;j<40;j++)steer.step(20,0)
  for(let j=0;j<25;j++)steer.step(20,20*3.2/60,.12)
  close(steer.p.z,5*3.2/60)
  assert.equal(steer.wall.road.line,steer.lines[1])
  assert.equal(steer.wall.sliding,false)
  // Holding a constant off-centre line still belongs to the original
  // road even when the new centreline passes right under the car.
  const keep=scenario(t,arms,-8,0)
  keep.set(-8,.29)
  for(let j=0;j<65;j++)keep.step(20,0)
  close(keep.p.z,.29)
  assert.equal(keep.wall.road.line,keep.lines[0])
})

test('steering out of a shared exit can claim an offset lane without crossing its centre',t=>{
  for(const side of [-1,1]){
    // At the end of an off-centre turn the slip road runs directly
    // beneath the tyres. The driver is already aimed along the street
    // but will never pass over its centre line.
    const car=scenario(t,[
      [[[0,0],[60,15*side]],10],
      [[[0,0],[60,0]],10],
      [[[0,-20],[0,20]],10],
    ],6,1.5*side)
    assert.equal(car.wall.road.line,car.lines[0])
    for(let i=0;i<28;i++){
      const q=car.step(12,0,-.24*side)
      assert.equal(car.wall.road.line,car.lines[1])
      assert.ok(!q.sliding)
      close(q.z,1.5*side)
      close(q.vx,12)
    }
  }
})

test('two turns sharing a short connector keep the forward junction when an adjacent ramp passes under the tyres',t=>{
  // Gaien intersection, metres from the shared node. The adjacent
  // curved entrance ends on the incoming arm 7.9 m behind this turn.
  const lanes={oneWay:1}
  const car=scenario(t,[
    [[[0,0],[-7.76,-1.46]],13,lanes],
    [[[-1.94,33.96],[0,0],[1.94,-27.66]],10,lanes],
    [[[-3.39,23.29],[-2.42,3.39],[-3.88,.97],[-7.76,-1.46]],13,lanes],
    [[[7.76,-3.88],[5.82,-1.46],[0,0]],13,lanes],
  ],0,0)
  const a=Math.hypot(7.76,1.46),b=Math.hypot(1.94,33.96)
  const ax=-7.76/a,az=-1.46/a,bx=-1.94/b,bz=33.96/b
  const offset=1.94,l=a-.2,c=l*.76
  const k=offset/(1-ax*bx-az*bz)
  const pose=(u,v,f)=>{
    const r=1-f
    return {
      x:u*ax+v*bx+offset*(az*r*r-bz*f*f)+2*f*r*k*(az-bz),
      z:u*az+v*bz+offset*(bx*f*f-ax*r*r)+2*f*r*k*(bx-ax),
    }
  }
  const p=pose(l,0,0)
  const start=car.index.query(p.x,p.z,9).find(h=>h.line===car.lines[0])
  assert.ok(car.wall.restore({...p,heading:Math.atan2(-ax,az),source:'archive',key:start.key,layer:0})>0)
  car.set(p.x,p.z)
  const follow=target=>{
    const dx=target.x-car.p.x,dz=target.z-car.p.z,dt=Math.hypot(dx,dz)/10
    const q=car.step(dx/dt,dz/dt,.24,dt)
    close(q.x,target.x);close(q.z,target.z)
    assert.ok(!q.sliding)
    assert.ok(car.wall.road.line===car.lines[0]||car.wall.road.line===car.lines[1])
  }
  for(let i=1;i<=5;i++)follow(pose(l+(c-l)*i/5,0,0))
  for(let i=1;i<=32;i++)follow(pose(c*(1-i/32)**2,c*(i/32)**2,i/32))
  for(let i=1;i<=5;i++)follow(pose(0,c+(l-c)*i/5,1))
  assert.equal(car.wall.road.line,car.lines[1])
})

test('an outer lane stays on the through road even when the slip road axis is closer',t=>{
  for(const side of [-1,1])for(const angle of [4,9,17,24]){
    // The through way is split at the node. In the outer lane the slip
    // road can have a closer centreline even on the first outgoing step.
    const end=60*Math.tan(angle*Math.PI/180)
    const lane=scenario(t,[
      [[[-70,0],[0,0]],13,{name:'Through'}],
      [[[0,0],[60,end*side]],16,{name:'Slip'}],
      [[[0,0],[70,0]],13,{name:'Through'}],
      [[[0,0],[7,-30*side]],7],
    ],-9,0)
    lane.set(-9,side*4.7)
    for(let i=0;i<141;i++){
      const q=lane.step(120/3.6,0,0,.0075)
      assert.equal(lane.wall.road.line.name,'Through')
      assert.ok(!q.sliding&&!q.braking)
      close(q.z,side*4.7)
      close(q.vx,120/3.6)
    }
  }
})

test('the first steering command releases approach braking before the tyres reach their angle',t=>{
  const f=scenario(t,[[[[-60,0],[0,0]],11],[[[0,70],[0,-70]],12]],-4,0)
  const q=f.wall.step({...f.p,vx:32,vz:0,steerTarget:1,steering:0},.007)
  assert.ok(!q.braking)
  close(q.vx,32)
})

test('a sub-centimetre outside bend between two narrow ways cannot hand the car to an adjacent expressway',t=>{
  // Adams Street and Tillary Street. The two end planes leave a sliver on
  // the outside of the curve. A wider through road overlaps that sliver.
  const f=scenario(t,[
    [[[-40,0],[0,0]],6,{name:'Local'}],
    [[[0,0],[48,.6]],6,{name:'Local'}],
    [[[-45,-5.88],[44,-5.88]],13,{name:'Express'}],
    [[[0,-5.88],[0,0]],14],
  ],-6,0)
  f.set(-.245,-1.63)
  for(let i=0;i<25;i++){
    const q=f.step(25,0)
    assert.ok(!q.sliding&&!q.braking)
    assert.equal(f.wall.road.line.name,'Local')
    close(q.z,-1.63)
    close(q.vx,25)
  }
  assert.equal(f.wall.road.line,f.lines[1])
})

test('a very shallow fork can settle on either heading after leaving the shared node',t=>{
  for(const side of [-1,1])for(const branch of [1,2]){
    const f=scenario(t,[
      [[[-50,0],[0,0]],13],
      [[[0,0],[60,.3]],13],
      [[[0,0],[60,1.81]],13],
    ],-4,0)
    f.set(-4,side*4.5)
    const slope=(branch===1 ? .3 : 1.81)/60
    for(let j=0;j<54;j++){
      const q=f.step(20,20*slope*Math.min(1,j/42))
      assert.ok(!q.sliding&&!q.braking)
    }
    assert.equal(f.wall.road.line,f.lines[branch])
  }
})

// Trace an offset quadratic across an at-grade junction in metres. Keep
// our velocity tangent to the path. A wrong arm here can make the *next*
// frame see the end of a different street, even before a visible snap.
function offsetTurn(t,arms,entry,exit,offset,{span=9.5,interval=.48,reverse=false}={}){
  const unit=([x,z])=>[x/Math.hypot(x,z),z/Math.hypot(x,z)]
  const [ax,az]=unit(entry),[bx,bz]=unit(exit)
  const k=offset/(1-ax*bx-az*bz)
  const bend=Math.min(span*.76,1.52*(Math.min(arms[0][1],arms[1][1])*.5-1.12))
  const point=(u,v,f)=>{
    const g=1-f
    return [u*ax+v*bx+offset*(az*g*g-bz*f*f)+2*f*g*k*(az-bz),
            u*az+v*bz+offset*(bx*f*f-ax*g*g)+2*f*g*k*(bx-ax)]
  }
  const [x,z]=point(span,0,0)
  const car=scenario(t,reverse?[...arms].reverse():arms,x,z,1.12)
  const line=n=>car.lines[reverse?arms.length-1-n:n]
  const key=car.index.query(x,z,12).find(h=>h.line===line(0)).key
  assert.ok(car.wall.restore({x,z,heading:Math.atan2(-ax,az),source:'archive',key,layer:0})>0)
  car.set(x,z)
  const follow=([x,z])=>{
    const dx=x-car.p.x,dz=z-car.p.z,length=Math.hypot(dx,dz)
    const dt=Math.min(.05,length/10)
    const q=car.step(dx/dt,dz/dt,.24,dt)
    close(q.x,x)
    close(q.z,z)
    close(Math.hypot(q.vx,q.vz)*dt,length)
    assert.ok(!q.sliding)
  }
  const n=Math.ceil((span-bend)/interval),m=Math.ceil(2*bend/interval)
  for(let i=1;i<=n;i++)follow(point(span+(bend-span)*i/n,0,0))
  for(let i=1;i<=m;i++)follow(point(bend*(1-i/m)**2,bend*(i/m)**2,i/m))
  for(let i=1;i<=n;i++)follow(point(0,bend+(span-bend)*i/n,1))
  assert.equal(car.wall.road.line,line(1),'wrong exit '+car.lines.indexOf(car.wall.road.line)+' at '+[offset,span,interval,reverse])
}

test('Atlantic Avenue: a T on an unsplit road is a direct exit even with a parallel exit six metres later',t=>{
  const incoming=[20.372,-52.967],a=[-incoming[0]/9,-incoming[1]/9],b=[49.798,17.656]
  const one={oneWay:1}
  for(const interval of [.48,.24,1/12])for(const offset of [-2.69,0,2.69])for(const reverse of [false,true]){
    offsetTurn(t,[
      [[a,incoming],13],[[b,[0,0]],13,one],[[a,[76.055,35.311]],13,one],[[a,[-24.446,64.285]],10],
    ],incoming,b,offset,{interval,reverse})
  }
})

test('Gaien: steering into a divided crossing stays on the chosen side of the next junction',t=>{
  const a=[-17.468,-8.249],b=[12.616,-5.823],c=[9.219,3.397],one={oneWay:1}
  for(const interval of [.48,.24,1/12])for(const offset of [-2.69,0,2.69])for(const reverse of [false,true]){
    offsetTurn(t,[
      [[[0,0],a],13,one],[[b,[0,0]],13,one],[[c,[0,0]],13,one],
      [[[c[0]+b[0],c[1]+b[1]],c],13,one],
      [[[-2.426,8.249],[0,0],[2.911,-9.219]],10,one],
    ],a,b,offset,{interval,reverse})
  }
})

test('Alexander Avenue: release a curved connector once the driver settles in the outgoing lane',t=>{
  const a=[-48.121,31.137],b=[5.19,14.153],one={oneWay:1}
  for(const interval of [.48,.24,1/12])for(const offset of [-1.94,0,1.94])for(const reverse of [false,true]){
    offsetTurn(t,[
      [[[0,0],a],10],[[[0,0],b],13,one],
      [[[9.436,9.436],[5.661,4.246],[2.359,.944],[0,0]],13,one],
      [[[27.835,-19.343],[0,0]],10],
    ],a,b,offset,{interval,reverse,span:offset===0?5.8:9.5})
  }
})

// In departure coordinates the same Atlantic Avenue arm has *two*
// destinations, on opposite sides of one divided street. Inverting
// the side of the turn must not implicitly select the closer node.
test('Atlantic Avenue: a driver can also select the second carriageway at the far node',t=>{
  const a=[22.635,-58.852],b=[78.319,29.426],c=[2.264,-5.885],one={oneWay:1}
  for(const interval of [.48,.24,1/12])for(const offset of [-2.69,0,2.69])for(const reverse of [false,true]){
    offsetTurn(t,[
      [[[0,0],a],13],[[[0,0],b],13,one],[[[52.062,11.77],c],13,one],[[[0,0],[-22.183,58.399]],10],
    ],a,b,offset,{interval,reverse})
  }
})

test('Dover Street: either turn on South Street can pass the first parallel lane while the opening is live',t=>{
  const a=[-32.142,-55.23],c=[-2.716,-4.98],one={oneWay:1}
  const east=[[0,0],[29.426,-21.277]],west=[[-91.9,65.19],[0,0]]
  for(const [to,other,b] of [[east,west,east[1]],[west,east,west[0]]]){
    for(const interval of [.48,.24,1/12])for(const offset of [-1.94,0,1.94])for(const reverse of [false,true]){
      offsetTurn(t,[
        [[a,[0,0]],10,one],[to,13,one],[other,13,one],
        [[c,[-70.623,41.196]],13,one],[[[25.804,-26.257],c],13,one],
      ],a,b,offset,{interval,reverse})
    }
  }
})

test('a high speed motorway merge unwinds its correction before reaching the opposite rail',t=>{
  // A synthetic four-lane to two-lane reduction (the former 13 m
  // Ikejiri estimate also triggered this case). A driver
  // already sliding before the old 24 m preview can overshoot the
  // second edge even when the opening itself fits.
  for(const reverse of [false,true])for(const sign of [-1,1])for(const speed of [60,74.4,110]){
    const shape=p=>reverse?[...p].reverse():p
    const way={roadClass:'motorway',oneWay:reverse?-1:1}
    const car=scenario(t,[
      [shape([[-100,0],[0,0]]),13,way],
      // Keep the next dead end beyond the 30 m braking preview.
      [shape([[0,0],[180,0]]),7.52,way],
    ],-60,0,1.12)
    car.set(-60,2.1*sign)
    const dt=.29/speed
    let vx=speed*Math.cos(.096),vz=sign*speed*Math.sin(.096)
    for(let i=0;i<580;i++){
      const q=car.step(vx,vz,0,dt)
      vx=q.vx;vz=q.vz
      assert.ok(!q.sliding&&!q.braking,JSON.stringify({i,speed,reverse,sign,q}))
      close(Math.hypot(vx,vz),speed)
      if(q.x>0)assert.ok(Math.abs(q.z)<=2.64)
      if(q.x>20)close(vz,0,.06)
    }
    assert.ok(car.p.x>105&&car.wall.road.line===car.lines[1])
  }
})

test('an armed lane drop yields to steering immediately and never guides a different road',async t=>{
  const {LaneDrop,taper}=await load('vehicle/junction')
  const way={roadClass:'motorway'}
  const car=scenario(t,[[[[-100,0],[0,0]],13,way],[[[0,0],[130,0]],7.52,way]],-10,0)
  const hits=car.index.query(2,1.5,8)
  const [a,b]=car.lines.map(line=>hits.find(h=>h.line===line))
  const m={x:2,z:1.5,heading:1.47,vx:68,vz:-7,steering:0,steerTarget:0}
  const speed=Math.hypot(m.vx,m.vz)
  const guide=new LaneDrop()
  const step=p=>taper(p,b,hits,1.12,.004,speed,guide)
  assert.equal(step(m),m)
  guide.arm(a,b,1)
  assert.ok(step(m).vz>m.vz)
  const demand={...m,steerTarget:.5}
  assert.equal(step(demand),demand)
  assert.equal(step(m),m)
  guide.arm(a,b,1)
  taper(m,{...b,key:'new'},hits,1.12,.004,speed,guide)
  assert.equal(step(m),m)
})

test('Meiji-dori: a diagonal side street cannot pull a glancing car onto the opposing carriageway',t=>{
  // The two estimated half-widths add to 13 m across an 8.7 m separation.
  // A third way reaches both. The two fast axes themselves do not cross.
  for(const sign of [-1,1])for(const reverse of [false,true]){
    const sep=8.7*sign
    const line=[[[-90,0],[90,0]],13,{oneWay:1}]
    const other=[[[-80,sep],[0,sep],[80,sep]],13,{oneWay:-1}]
    const connector=[[[22,-17*sign],[0,sep],[-15,23*sign]],6]
    const streets=reverse?[other,connector,line]:[line,connector,other]
    const drive=scenario(t,streets,-16,0,1.12)
    drive.set(-16,sign*5.379)
    for(let i=0;i<140;i++){
      const q=drive.step(60,sign*.15,0,.004)
      assert.equal(drive.wall.road.line.oneWay,1,'lost the through road at x='+q.x)
      assert.ok(Math.abs(q.z)<=5.381 && q.vx>59.9 && !q.braking)
    }
    assert.ok(drive.p.x>17)
    // A deliberate turn at exactly the same opening can cross both
    // strips and then head back. No hard block on opposite travel.
    const back=scenario(t,streets,7,0,1.12)
    for(let i=0;i<70;i++)back.step(-10,sep/.7,1)
    for(let i=0;i<150;i++)back.step(-14,0,1)
    close(back.p.z,sep)
    close(back.p.x,-21)
    assert.equal(back.wall.road.line.oneWay,-1)
  }
})

test('a shallow motorway scrape loses only the normal impulse while steering still produces friction',t=>{
  const way={roadClass:'motorway',oneWay:1,brunnel:'bridge',layer:3}
  for(const side of [-1,1])for(const sign of [-1,1]){
    const car=scenario(t,[[[[-240,0],[240,0]],4.36,way]],0,0,1.12)
    car.set(0,side*1.06)
    let vx=70*sign
    for(let i=0;i<300;i++){
      const p=car.step(vx,side*.006,0,.006)
      assert.ok(p.sliding&&!p.braking)
      close(p.z,1.06*side)
      close(p.vz,0)
      assert.ok(Math.abs(p.vx)<=Math.abs(vx)+1e-6)
      vx=p.vx
    }
    assert.ok(Math.abs(vx)>69.9&&Math.abs(car.p.x)>125)
    const push=car.step(vx,side*.006,side,.006)
    close(push.vx,vx*Math.exp(-.17*.006))
    const impact=car.step(vx,side*22,0,.006)
    close(impact.vx,vx*Math.exp(-.17*.006))
    close(impact.vz,0)
    close(impact.z,1.06*side)
  }
})

test('T exit: grazing the far corner cannot kick a through car back across its own lane',t=>{
  // Geometric reduction of the last bend west of the Shibuya snapshot.
  // A 15 m through road has a 22 m side road. The first step that touches
  // the corner can be supported by the through kerb without rebounding.
  for(const sign of [-1,1])for(const reverse of [false,true])for(const order of [false,true]){
    const main=[[0,-60],[0,60]],cross=[[0,0],[sign*60,0]]
    if(reverse){main.reverse();cross.reverse()}
    const arms=[[main,15],[cross,22]]
    if(order)arms.reverse()
    const car=scenario(t,arms,0,-24,1.12)
    car.set(sign*6.359,10.23)
    assert.ok(!car.step(sign*19.49633,71.84614,0,1/260).sliding)
    const p=car.step(sign*19.49633,71.84614,0,1/260)
    assert.ok(p.sliding)
    assert.ok(p.vz>71.7&&Math.abs(p.vx)<.01,JSON.stringify(p))
    close(p.x,sign*6.38)
    close(p.z,10.23+2*71.84614/260)
    // Earlier in the same mouth the footprint still fits. Do not treat
    // the through kerb as a barrier before there is contact.
    car.set(sign*6.359,9.68)
    const clear=car.step(sign*19.49633,71.84614,0,1/260)
    assert.ok(!clear.sliding)
    close(clear.vx,sign*19.49633)
    // Turning into the side road is still possible.
    car.set(sign*6.359,8.96)
    for(let i=0;i<32;i++)car.step(sign*17,0,.55)
    assert.ok(car.p.x*sign>11.75&&!car.p.sliding)
    close(car.p.z,8.96)
  }
})
