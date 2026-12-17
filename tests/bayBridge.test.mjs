import { after,test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { createServer } from 'vite'
import { Group,Matrix4,PerspectiveCamera,Scene,Vector3 } from 'three'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const load=name=>server.ssrLoadModule('/src/'+name+'.ts')
const {LocalFrame}=await load('core/geo')
const {CameraRig}=await load('core/cameraRig')
const {Grade}=await load('map/grade')
const {bayCity,bayLevel,bayST,bayAxis,bayHeight,bayPoint,exposure}=await load('map/bayBridge')
const {moveAxis,separated}=await load('map/eastRiver')
const {envelope}=await load('visuals/bayIsland')
const {bayTerrain}=await load('visuals/bayBasin')
const {Structure}=await load('visuals/structure')
const {bridgeBed,suspension,eastSpan}=await load('visuals/baySteel')
const {luminaires}=await load('visuals/bayTunnel')
const {gantries}=await load('visuals/baySigns')
const {BaySpan,breaks}=await load('visuals/baySpan')
const {unpackDistrict}=await load('map/archive')
const {assemble}=await load('workers/assemble')
const {hillside}=await load('core/hillside')
const data=name=>Uint8Array.from(gunzipSync(readFileSync('src/data/atlas/'+name+'.bin'))).buffer
const frame=()=>new LocalFrame(bayCity.lon,bayCity.lat)
const close=(a,b,d=.001)=>assert.ok(Math.abs(a-b)<d,`${a} != ${b} (tol ${d})`)
function axisAt(f,x,z,way){
  const tile=f.tileAt(x,z)
  const chart=bayAxis(tile,f.tileGroundSize(tile))
  const tr=f.tileTransform(tile)
  return moveAxis(chart.axis(way,way==='west'?2:1),tr.x,tr.z,tr.scale)
}

test('Bay Bridge · highway height and shelter remain continuous through a grade change, tile cut and rebase',()=>{
  for(const u of [-211,255,1200,2914,2988,3156,3310,3989,4705,6009]){
    for(const way of ['east','west']){
      const f=frame()
      const p=bayPoint(u,way)
      const geo=f.toGeo(p.x,p.z)
      const check=p=>{
        const axis=axisAt(f,p.x,p.z,way)
        const h=bayLevel(u,way)
        const y=bayHeight(axis,p.x,p.z,false)+axis.bias
        const bed=Grade.at(f)?.elevation(p.x,p.z)??0
        close(bayHeight(axis,p.x,p.z,true)+axis.bias,h)
        close(bed+y,h)
        const air=exposure(axis,p)
        if(u===2988)assert.deepEqual(air,{tunnel:1,shelter:1,compact:1})
        if(u===1200)assert.equal(air.shelter,way==='east'?1:0)
        const other=axisAt(f,p.x,p.z,way==='east'?'west':'east')
        if(u<3150)assert.ok(separated(axis,other,p.x,p.z))
      }
      check(p)
      f.rebaseIfNeeded(p.x,p.z)
      check(f.toLocal(geo.lon,geo.lat))
    }
  }
})

test('I-80 worker · packed asphalt and its stripes share a continuous surveyed station in both directions',()=>{
  const f=frame(),tiles=unpackDistrict(data('san-francisco')),seen=new Set()
  for(const u of [1450,2980,3930,5321]){
    const p=bayPoint(u)
    const id=f.tileAt(p.x,p.z),size=f.tileGroundSize(id)
    const sourceId={x:id.x>>1,y:id.y>>1,z:14}
    const {meshes}=assemble({id,source:'archive',sourceId,size,
      bytes:tiles.get((sourceId.y<<14)+sourceId.x).slice().buffer})
    const {positions:a,roadInfo:tags,uvs}=meshes.roads
    const tr=f.tileTransform(id)
    assert.ok(tags instanceof Uint16Array)
    for(let j=0;j<a.length/3;j++){
      const code=tags[j*2+1],lane=code%64-8
      if(lane<18)continue
      const way=lane>36?'east':'west',kind=Math.floor(code/64)-4
      const x=tr.x+a[3*j]*tr.scale,z=tr.z+a[3*j+2]*tr.scale
      const station=bayST(x,z).u
      if(station< -420||station>6170)continue
      assert.equal(lane%18,5)
      assert.equal(tags[2*j],17860)
      close(uvs[j*2+1],station)
      close(a[j*3+1],bayLevel(station,way),.02)
      seen.add(way+kind)
    }
  }
  assert.deepEqual(seen,new Set(['west0','west1','east0','east1']))
})

test('Yerba Buena · the surveyed crown covers a hollow two-level gallery, with automatic low camera rig',()=>{
  const f=frame(),rig=new CameraRig(new PerspectiveCamera(60,1,.1,2400))
  rig.grade=Grade.at(f)
  const {g,surface}=envelope()
  try{
    assert.ok(surface(3010,4)>96)
    assert.equal(surface(2900,4),0)
    for(const way of ['west','east']){
      for(const u of [2948,3010,3078]){
        const p=bayPoint(u,way),h=bayLevel(u,way)
        assert.ok(h>rig.grade.elevation(p.x,p.z)+5&&surface(u,4)>bayLevel(u)+10)
        rig.crossing=axisAt(f,p.x,p.z,way)
        for(const mode of ['tiltshift','chase','cockpit']){
          rig.setMode(mode)
          rig.follow(new Vector3(p.x,h,p.z),way==='west'?-2.43916:.70243,.05,true,23,-1,17.86)
          const q=rig.camera.position
          const gap=q.y-bayLevel(bayST(q.x,q.z).u,way)
          assert.ok(gap>=1&&gap<4.8,mode+' '+gap)
        }
      }
    }
  }finally{g.dispose()}
})

test('Bay terrain · shore indices are valid and the cropped near lattice restores its original index after departure',()=>{
  const g=bayTerrain(data('habitat/basin'))
  const p=g.attributes.position
  assert.ok(p.count>23000&&g.index.count>110000)
  assert.ok(g.index.array.every(i=>i<p.count))
  g.computeBoundingBox()
  assert.ok(g.boundingBox.max.y>740)
  assert.ok(g.boundingBox.min.x< -27000)
  g.dispose()
  assert.throws(()=>bayTerrain(new ArrayBuffer(40)))
  const lattice=hillside(Grade.at(frame())),initial=lattice.index.array.slice()
  lattice.userData.restrict(3180,-2050,true)
  assert.ok(lattice.drawRange.count<initial.length*.1)
  lattice.userData.restrict(0,0,false)
  assert.deepEqual(lattice.index.array,initial)
  lattice.dispose()
})

test('Bay Bridge · structural boxes stay outside the five lanes on each deck, including the split approach',()=>{
  // Sweep at most ~1.45 m between stations. Include the shoulders, not just
  // the cruise centreline. Check the uploaded Float32 transforms of the
  // actual girders and fittings at tyre, glass and roof level.
  const problems=[]
  for(let i=1;i<breaks.length;i++){
    const b=new Structure(),s=breaks[i-1],e=breaks[i]
    bridgeBed(b,s,e)
    if(s<2912)suspension(b,s,e)
    if(s===3658)eastSpan(b)
    if(s===2912)luminaires(b)
    gantries(b,s,e)
    const half=.499
    const m=new Matrix4(),v=new Vector3()
    const out=new Group(),parts=b.join(out)
    for(const mesh of out.children){
      const a=mesh.instanceMatrix.array
      for(let i=0;i<a.length;i+=16){
        const {u,t}=bayST(a[i+12],a[i+14])
        const radius=Math.hypot(a[i],a[i+2],a[i+4],a[i+6],a[i+8],a[i+10])*.53
        const dy=Math.hypot(a[i+1],a[i+5],a[i+9])*.5
        const height=a[i+13]
        m.fromArray(a,i).invert()
        for(const w of ['west','east']){
          const offset=bayLevel(u,w)
          if(height+dy<offset-1-radius*.05||height-dy>offset+5.1+radius*.05)continue
          const n=Math.max(1,Math.ceil(radius*.69))
          let found=false
          for(let j=-n;j<=n&&!found;j++){
            const d=u+j*radius/n
            for(const r of [-8.63,-8,-7.14,-5.33,-3.572,-1.75,0,1.75,3.572,5.33,7.14,8,8.63]){
              const p=bayPoint(d,w,r),road=bayLevel(bayST(p.x,p.z).u,w)
              for(const z of [.15,.75,1.28,2.45,3.37]){
                v.set(p.x,road+z,p.z).applyMatrix4(m)
                if(Math.max(Math.abs(v.x),Math.abs(v.y),Math.abs(v.z))<half){
                  problems.push([w,+d.toFixed(1),r,z,[+u.toFixed(2),+t.toFixed(2),+height.toFixed(2)],+radius.toFixed(1)])
                  found=true
                  break
                }
              }
              if(found)break
            }
          }
        }
      }
    }
    parts.dispose()
  }
  assert.deepEqual(problems,[])
})

test('Bay Bridge · streamed bridge, canopy, arch, signs and every caster are anchored, evicted and disposed',()=>{
  const dom=globalThis.document
  const canvas=new Proxy({
    createImageData:(w,h)=>({data:new Uint8ClampedArray(w*h*4)}),
    createLinearGradient:()=>({addColorStop(){}}),
  },{get:(o,k)=>o[k]??(()=>{})})
  globalThis.document={createElement:()=>({getContext:()=>canvas})}
  try{
    const scene=new Scene(),f=frame(),span=new BaySpan(scene,f)
    const p=bayPoint(2995),tally=new Map()
    const track=owner=>{
      if(!owner||tally.has(owner))return
      tally.set(owner,0)
      owner.addEventListener('dispose',()=>tally.set(owner,tally.get(owner)+1))
    }
    for(let i=0;i<20;i++)span.update(.016,p.x,p.z,.65,true)
    assert.ok(scene.getObjectByName('Yerba Buena · lidar rock cut'))
    assert.ok(scene.getObjectByName('Island canopy · portal').count>100)
    assert.ok(scene.getObjectByName('Bay Bridge · directions').material.map.isCanvasTexture)
    scene.traverse(node=>{
      if(!node.isMesh)return
      if(node.castShadow)assert.ok(node.customDepthMaterial?.isMeshDepthMaterial,node.name)
      if(node.isInstancedMesh)track(node)
      track(node.geometry)
      track(node.material)
      track(node.material.map)
      track(node.customDepthMaterial)
    })
    assert.ok(tally.size>30)
    assert.ok(f.rebaseIfNeeded(p.x,p.z))
    span.rebase(f)
    span.root.updateMatrixWorld()
    const local=new Vector3(p.x,bayLevel(2995),p.z).applyMatrix4(span.root.matrixWorld)
    close(local.x,0)
    close(local.z,0)
    span.update(.016,0,0,.7,false)
    span.update(.016,-9000,8000,.2,false)
    assert.ok(!scene.getObjectByName('Yerba Buena · lidar rock cut'))
    assert.ok([...tally.values()].filter(Boolean).length>20)
    span.dispose()
    assert.equal(scene.children.length,0)
    for(const [node,count] of tally)assert.equal(count,1,node.name||node.type)
  }finally{
    if(dom)globalThis.document=dom
    else delete globalThis.document
  }
})
