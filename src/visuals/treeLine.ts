import {
  Color, DoubleSide, DynamicDrawUsage, ShaderChunk, type Texture, InstancedBufferAttribute, InstancedMesh, Matrix4,
  MeshLambertMaterial, type Group, type Camera,
} from 'three'
import { landUse, type Habitat } from '../map/habitat'
import type { Grade } from '../map/grade'
import { vegetationAt } from '../map/terrainDecode'
import { nearPier, underLift } from '../map/tenjo'
import { hazeOnPass, mountainHaze } from './aerial'
import { treeLineShape } from './botany'

type Clump={x:number;z:number;y:number;angle:number;width:number;height:number;tint:number}
const evergreen=[0x57735a,0x526b43,0x566b46,0x405b43]
const spring=[0x476239,0x677848,0x596745,0x758242,0x819051]
const copper=[0xa76537,0xb37639,0x9d653d,0x854637,0xb38243]
const scrub=[0x78804a,0x697540,0x56653e,0x475e41]
const area=128
const sample=(i:number,j:number,k:number)=>{
  let n=Math.imul(i,97531)^Math.imul(j,59275643)^Math.imul(k,32642121)
  n=Math.imul(n^(n>>>16),6049349)
  return ((n^(n>>>12))>>>0)/4294967296
}

/** A second scale of vegetation prevents a bare halo around the
 * active forest. A clump covers several small crowns. Its skirt goes
 * down into the hillside so LOD changes never detach the canopy. */
function slope(chart:Habitat,grade:Grade,i:number,j:number){
  const groups:Clump[]=[]
  const coast=chart.id==='bixby'
  for(let a=0;a<10;a++)for(let b=0;b<10;b++){
    const p=i*10+a,q=j*10+b
    const x=(p+sample(p,q,1))*(area/10),z=(q+sample(p,q,2))*(area/10)
    if(Math.max(Math.abs(x),Math.abs(z))>(chart.id==='fuji'?1930:1580))continue
    const use=chart.cover(x,z)
    const lake=chart.id==='fuji'
    if(use!==landUse.wood && !coast && !lake)continue
    const leaf=vegetationAt(grade.relief!,x,z)
    if(coast && (leaf<.73||use>1))continue
    if(lake&&(underLift(x,z,4)||nearPier(x,z)||chart.reserved?.(x,z,3.4)||use>1||use!==landUse.wood&&leaf<.381))continue
    const chance=coast?.56+.316*leaf:lake?.92+.21*leaf:.816+.225*leaf
    if(sample(p,q,4)>chance||chart.margin(x,z)<7||chart.garden(x,z))continue
    const h=grade.ground(x,z)
    if(lake && h< -8.5)continue
    if(coast&&(h<32||Math.hypot(grade.rise(x,z,1,0,11),grade.rise(x,z,0,1,11))>.58))continue
    const dark=leaf+.136*sample(p,q,5)>.61
    const palette=coast?scrub:dark?evergreen:lake?spring:copper
    const height=(coast?5.44:dark?13.16:10.16)*(.78+.51*sample(p,q,6))
    groups.push({x,z,y:h,angle:sample(p,q,7)*Math.PI*2,width:(coast?.724:1.023)*(6.1+sample(p,q,8)*5.1),
      height,tint:palette[Math.floor(sample(p,q,9)*palette.length)]})
  }
  return groups
}

export function woodlandHorizon(parent:Group,chart:Habitat,grade:Grade,map:Texture){
  const coast=chart.id==='bixby'
  const material=new MeshLambertMaterial({vertexColors:true,side:DoubleSide,alphaTest:.315,map})
  material.customProgramCacheKey=()=>chart.id==='fuji'?'volcano-forest':'timberline'
  material.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',chart.id==='fuji'?hazeOnPass('.065'):mountainHaze)
      .replace('#include <normal_fragment_begin>',ShaderChunk.normal_fragment_begin.replace('normal *= faceDirection;',''))
      .replace('#include <map_fragment>',`
        vec4 leaves=texture2D(map,vMapUv);
        diffuseColor.rgb*=.58+leaves.rgb*.99;
        diffuseColor.a*=leaves.a;`)
  }
  const limit=coast?2650:chart.id==='fuji'?9450:7040
  const geo=treeLineShape()
  const mesh=new InstancedMesh(geo,material,limit)
  mesh.count=0
  mesh.name='Timber · canopy ridges'
  mesh.frustumCulled=false
  mesh.instanceColor=new InstancedBufferAttribute(new Float32Array(limit*3),3).setUsage(DynamicDrawUsage)
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  parent.add(mesh)
  const chunks=new Map<number,Clump[]>()
  const transform=new Matrix4(),color=new Color()
  let x0=Infinity,z0=Infinity,u0=0,v0=0,width=0
  function prepareView(camera:Camera,high:boolean){
    mesh.visible=high&&!camera.layers.isEnabled(2)
    if(!mesh.visible){
      if(!high){mesh.count=0;x0=Infinity;chunks.clear()}
      return
    }
    const e=camera.matrixWorld.elements,k=parent.scale.x
    const x=(e[12]-parent.position.x)/k,z=(e[14]-parent.position.z)/k
    const u=-e[8],v=-e[10],w=camera.projectionMatrix.elements[0]
    if((x-x0)**2+(z-z0)**2<15**2 && (u-u0)**2+(v-v0)**2<.175**2 && Math.abs(width-w)<.21){
      mesh.visible=!!mesh.count
      return
    }
    x0=x;z0=z;u0=u;v0=v;width=w
    mesh.count=0
    const cone=1/Math.max(w,.1)+.42
    const slanted=u*u+v*v>.47
    const patches:{i:number;j:number;key:number;dist:number}[]=[]
    const near=coast?337:183,far=coast?986:chart.id==='fuji'?1660:973
    const inView=(a:number,b:number,r:number)=>!slanted||Math.abs(b*u-a*v)-r<(a*u+b*v+r)*cone
    for(let j=Math.floor((z-far)/area);j<=Math.floor((z+far)/area);j++){
      for(let i=Math.floor((x-far)/area);i<=Math.floor((x+far)/area);i++){
        const a=(i+.5)*area-x,b=(j+.5)*area-z
        const d=a*a+b*b
        if(d>(far+91)**2 || d<(near-91)**2 || !inView(a,b,110))continue
        patches.push({i,j,dist:d,key:65536+i+j*256})
      }
    }
    patches.sort((a,b)=>a.dist-b.dist)
    if(chunks.size>315){
      for(const key of chunks.keys()){
        const i=(key+128)%256-128,j=(key-65536-i)/256
        if(Math.abs(i*area-x)>far+230||Math.abs(j*area-z)>far+230)chunks.delete(key)
      }
    }
    for(const patch of patches){
      let plants=chunks.get(patch.key)
      if(!plants)chunks.set(patch.key,plants=slope(chart,grade,patch.i,patch.j))
      for(const t of plants){
        const dx=t.x-x,dz=t.z-z
        if(!inView(dx,dz,51))continue
        const distance=Math.sqrt(dx*dx+dz*dz)
        if(distance<=near||distance>=far)continue
        const fade=Math.min(1,(distance-near)/73,(far-distance)/293)
        const w=t.width*(.61+.39*fade)*(chart.id==='fuji'?1.34:1),h=t.height
        const c=Math.cos(t.angle),s=Math.sin(t.angle)
        // Lower the skirt when clumps meet the terrain instead of
        // snapping an entire hillside on or off in one frame.
        transform.set(w*c,0,w*s,t.x,0,h,0,t.y-.3-h*(1-fade),-w*s,0,w*c,t.z,0,0,0,1)
        const n=mesh.count++
        mesh.setMatrixAt(n,transform)
        mesh.setColorAt(n,color.setHex(t.tint))
        if(mesh.count>=limit)break
      }
      if(mesh.count>=limit)break
    }
    mesh.visible=mesh.count>0
    if(mesh.visible)for(const attr of [mesh.instanceMatrix,mesh.instanceColor!]){
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,mesh.count*attr.itemSize)
      attr.needsUpdate=true
    }
  }
  return {prepareView,dispose(){
    chunks.clear();mesh.removeFromParent();mesh.dispose();geo.dispose();material.dispose()
  }}
}
