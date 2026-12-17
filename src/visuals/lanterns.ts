import { shadowFor } from './caster'
import {
  BoxGeometry, Color, CylinderGeometry, DynamicDrawUsage, InstancedMesh, Matrix4,
  MeshStandardMaterial, ShaderChunk, type BufferGeometry, type Camera, type Group,
} from 'three'
import { Sections } from '../workers/sections'
import type { TreeChart } from '../map/woodland'
import { colored, merge } from './shapes'
import arc from '../data/atlas/lanterns/paris.bin?url&inline'
import seine from '../data/atlas/lanterns/eiffel.bin?url&inline'

/** Each record represents a pole. A junction can have four light sources
 * carried by the same pole. Multi-arm supports face their nearest road. */
export function candelabra(id:TreeChart) {
  const fixtures:{x:number;z:number;h:number;yaw:number;kelvin:number;kind:number;color:Color}[]=[]
  if(id==='san-francisco')return fixtures
  const encoded=new Sections(id==='eiffel'?seine:arc)
  while(!encoded.done) {
    const x=encoded.read()*.1,z=encoded.read()*.1,h=encoded.read()*.1
    const yaw=encoded.read()*.0001,kelvin=encoded.read()*10,kind=encoded.read()
    const color=new Color(0xff983d).lerp(new Color(0xffefd3),Math.min(1,(kelvin-1700)/2450))
    fixtures.push({x,z,h,yaw,kelvin,kind,color})
  }
  return fixtures
}

const iron=new Color(0x344544),brass=new Color(0x93835b),glass=new Color(0xfff9ed),hood=new Color(0x495856)
function standard(kind:number) {
  const list:BufferGeometry[]=[]
  const base=kind===1?4.6:kind===4?10:6.5
  const part=(y:number,h:number,r:number,top:number,tint:Color,facets=8)=>{
    list.push(colored(new CylinderGeometry(top,r,h,facets,1,true).translate(0,y,0),tint))
  }
  // Distant heads stay legible above the avenue, never submitted in a
  // mirror or the solar shadow pass.
  if(!kind){
    part(base*.5,base,.148,.082,iron,4)
    part(base,.34,.256,.312,glass,5)
  }else{
    part(.67,1.34,.195,.14,iron)
    part(.372,.284,.246,.225,hood)
    part(1.325,.216,.18,.096,hood)
    part((base+1.36)*.5,base-1.36,.107,.065,iron)
    part(1.2,.065,.169,.169,brass)
  }
  if(kind===1){
    part(4.39,.176,.102,.144,brass)
    part(4.53,.22,.121,.26,iron)
    part(4.959,.653,.245,.376,glass,6)
    part(5.333,.126,.44,.44,iron,6)
    part(5.47,.181,.44,.089,hood,6)
    part(5.616,.25,.094,.027,brass,6)
    for(let i=0;i<6;i++){
      const bar=new CylinderGeometry(.023,.02,.69,4,1,true)
        .rotateX(.199).translate(0,4.96,.315).rotateY(i*Math.PI/3)
      list.push(colored(bar,iron))
    }
  }else if(kind>1){
    const arms=kind===2?1:kind===3?2:4
    part(base-.28,.128,.125,.125,hood)
    part(base+.018,.132,.097,.076,brass)
    for(let i=0;i<arms;i++){
      const a=i*2*Math.PI/arms
      const reach=kind===4?1.49:1.17
      const tube=new CylinderGeometry(.044,.053,reach+.042,6,1,true)
        .rotateX(1.307).translate(0,base-.166,.49*reach).rotateY(a)
      list.push(colored(tube,iron))
      list.push(colored(new BoxGeometry(.41,.185,.864).translate(0,base+.004,reach+.29).rotateY(a),hood))
      list.push(colored(new BoxGeometry(.354,.101,.602).translate(0,base-.128,reach+.33).rotateY(a),glass))
    }
  }
  return merge(list).scale(1,1/base,1)
}

export class Lanterns {
  readonly lights:ReturnType<typeof candelabra>
  private readonly material=new MeshStandardMaterial({vertexColors:true,metalness:.31,roughness:.47})
  private readonly power={value:1}
  private bands:InstancedMesh[]=[]
  private m=new Matrix4()
  private x=Infinity
  private z=Infinity
  private high=true
  constructor(private root:Group,id:TreeChart) {
    this.lights=candelabra(id)
    this.material.name='Éclairage public · iron and opaline'
    this.material.onBeforeCompile=s=>{
      s.uniforms.uBurner=this.power
      s.vertexShader=s.vertexShader.replace('#include <common>',`#include <common>
        varying float vSource;`).replace('#include <color_vertex>',ShaderChunk.color_vertex
        .replace('vColor.xyz *= instanceColor.xyz;',`
          vSource=step(.8,color.r);
          if(vSource>.5)vColor.xyz*=instanceColor.xyz;
        `))
      s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
        uniform float uBurner;
        varying float vSource;`)
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          totalEmissiveRadiance+=vSource*diffuseColor.rgb*uBurner;`)
    }
    for(let k=0;k<=4;k++) {
      const mesh=new InstancedMesh(standard(k),this.material,this.lights.length)
      mesh.name=['Distant fixtures','Lanterne de style','Crosse simple','Double console','Étoile à quatre bras'][k]
      mesh.count=0
      mesh.frustumCulled=false
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      if(k>0)mesh.layers.enable(1)
      mesh.receiveShadow=mesh.castShadow=k>0
      if(k>0)mesh.customDepthMaterial=shadowFor(this.material)
      this.bands.push(mesh)
      root.add(mesh)
    }
  }
  update(night:number,high:boolean){
    this.power.value=night*5.89
    if(high!==this.high){this.high=high;this.x=Infinity}
  }
  prepareView(camera:Camera){
    const p=camera.matrixWorld.elements
    const x=(p[12]-this.root.position.x)/this.root.scale.x,z=(p[14]-this.root.position.z)/this.root.scale.z
    if((x-this.x)**2+(z-this.z)**2<9)return
    this.x=x;this.z=z
    for(const b of this.bands)b.count=0
    for(const l of this.lights) {
      const d=(x-l.x)**2+(z-l.z)**2
      if(d>(this.high?337:180)**2) continue
      const mesh=this.bands[d<(this.high?122:53)**2?l.kind:0]
      this.m.makeRotationY(l.yaw).setPosition(l.x,.03,l.z)
      this.m.elements[5]=l.h
      mesh.setMatrixAt(mesh.count,this.m)
      mesh.setColorAt(mesh.count++,l.color)
    }
    for(const {count,instanceMatrix,instanceColor} of this.bands){
      if(!count)continue
      for(const b of [instanceMatrix,instanceColor!]){
        b.clearUpdateRanges()
        b.addUpdateRange(0,b.itemSize*count)
        b.needsUpdate=true
      }
    }
    for(const b of this.bands)b.visible=!!b.count
  }
  dispose(){
    for (const mesh of this.bands) {
      mesh.removeFromParent()
      mesh.geometry.dispose()
      mesh.dispose()
    }
    this.material.dispose()
  }
}
