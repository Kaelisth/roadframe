import {
  BufferAttribute,BufferGeometry,Color,DoubleSide,Mesh,MeshStandardMaterial,Vector3,
  type Camera,type Group,type Texture,
} from 'three'
import { LocalFrame } from '../core/geo'
import { Grade } from '../map/grade'
import { readPacked } from '../map/archive'
import street from '../data/city/meiji.bin?url'
import { Sections } from '../workers/sections'
import sites from '../data/city/meiji-sites.bin?url&inline'
import { stationBoards } from './stationBoards'

/** PLATEAU LoD3 crowns and lamps in Shibuya survey coordinates. Keep the
 * pruned height, diameter and trunk position while replacing the opaque
 * hull with the same taper, twigs, leaf clusters and bark as AvenueTrees. */
export function stationSites(){
  const input=new Sections(sites)
  const count=input.read(),heads=input.read()
  const trees=[],lamps=[]
  const read=()=>input.read()*.01
  const colors=[0x648340,0x6a9746,0x599446,0x4f7744,0x6d8949]
  for(let i=0;i<count;i++){
    const x=read(),z=read(),height=read(),r=read(),d=read()
    const phase=x*5.7+z*9.2
    const leaf=new Color(colors[i%colors.length]).offsetHSL(.018*Math.cos(phase),0,.04*Math.sin(phase))
    trees.push({x,z,height,r,d,species:i%3,phase,leaf,ground:.457})
  }
  for(let i=0;i<heads;i++){
    const x=read(),z=read(),h=read()
    lamps.push({x,z,h,kind:h>7?4:3,kelvin:h>7?4210:3210,suspended:true})
  }
  if(!input.done)throw Error('Unexpected Shibuya vegetation data')
  return {trees,lamps}
}

// Bake order in scripts/geodata/meiji.py, from zinc to bus shelter roofs.
const palette=[
  0x889193,0x49565e,0xc9c6bd,0x353a45,0xb9b8b2,0x486979,0x263138,0xe5e5da,0x669287,0x2b5a92,
  0x9f7456,0x537538,0x604030,0x444848,0xffecd1,0x131d25,0x193024,0xb1b9b7,0xd4c990,0xdededd,
  0xf5e2d1,0xd4e2df,0xda3e34,0x5d676f,0x7e938f,0xa0a2a1,0x8da2b3,0x2e5587,0x434959,0x7e9b9a,
].map(c=>new Color(c))

/** One mesh for the public street survey. Do not retain the decoded
 * response as an extra copy after the vertex/index buffers are built. */
export function streetGeometry(bytes:ArrayBuffer){
  const head=new DataView(bytes)
  if(head.getUint32(0)!==0x4d4a4931)throw Error('Unknown station survey')
  const count=head.getUint32(4,true),span=count<65536?2:4
  const bridges=head.getUint32(8,true)*3
  const lights=bridges+head.getUint32(12,true)*3
  const full=lights+head.getUint32(16,true)*3
  const offset=20+Math.ceil(9*count/4)*4
  if(!count || count>140000 || !bridges || full>420000 || offset+full*span!==bytes.byteLength)
    throw Error('Truncated transport geometry')
  const coordinates=new Int16Array(bytes,20,count*3)
  const labels=new Uint8Array(bytes,20+count*6,count*3)
  const positions=new Float32Array(count*3),color=new Uint8Array(count*3)
  const grade=Grade.at(new LocalFrame(),true)!
  for(let i=0;i<coordinates.length;i+=3){
    const x=193+coordinates[i]*.01,z=coordinates[i+2]*.01
    const role=labels[i],tint=palette[role]
    if(!tint || x<80 || x>423 || z< -315 || z>226)throw Error('Invalid station fitting')
    const h=coordinates[i+1]*.01
    positions[i]=x
    positions[i+1]=h+grade.ground(x,z)
    positions[i+2]=z
    const ao=.63+.37*Math.min(1,Math.max(0,(h-.3)*.88))
    color[i]=Math.min(255,Math.round(255*tint.r*ao))
    color[i+1]=Math.min(255,Math.round(255*tint.g*ao))
    color[i+2]=Math.min(255,Math.round(255*tint.b*ao))
  }
  const indices=count<65536?new Uint16Array(bytes,offset).slice():new Uint32Array(bytes,offset).slice()
  for(const i of indices) if(i>=count)throw Error('Unresolved station vertex')
  const geo=new BufferGeometry()
  geo.setAttribute('position',new BufferAttribute(positions,3))
  geo.setAttribute('color',new BufferAttribute(color,3,true))
  geo.setAttribute('board',new BufferAttribute(labels.slice(),3))
  geo.setIndex(new BufferAttribute(indices,1))
  geo.computeBoundingSphere()
  return {geo,bridges,lights,full}
}

export function streetMaterial(panels:Texture){
  const illumination={value:0},time={value:0}
  const material=new MeshStandardMaterial({
    color:0xffffff,flatShading:true,side:DoubleSide,vertexColors:true,roughness:.63,metalness:.14,
  })
  material.name='Meiji · painted steel, illuminated signs & traffic signals'
  material.customProgramCacheKey=()=> 'meiji-east-v1'
  material.onBeforeCompile=shader=>{
    shader.uniforms.uEastSigns={value:panels}
    shader.uniforms.uEastGlow=illumination
    shader.uniforms.uEastPhase=time
    const varying='flat varying float vPart; varying vec2 vPanel; varying vec3 vStation;'
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
        attribute vec3 board; ${varying}`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vPart=board.x;
        vPanel=board.yz/255.;
        vStation=position;`)
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        uniform sampler2D uEastSigns;
        uniform float uEastGlow;
        uniform float uEastPhase;
        ${varying}
        vec3 boardArt(vec4 rect){
          vec2 texel=(rect.xy+vec2(3.)+(rect.zw-vec2(6.))*vec2(vPanel.x,1.-vPanel.y))/vec2(1024.,1152.);
          return texture2D(uEastSigns,vec2(texel.x,1.-texel.y)).rgb;
        }
        float lampCover(vec2 q){
          float radius=length(q);
          float pixel=clamp(fwidth(radius),.012,.35);
          return 1.-smoothstep(.326-pixel,.345+pixel,radius);
        }`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec3 bulb=vec3(0.);
        float sheen=0.;
        if(vPart==14.){
          bulb=vec3(3.7,2.73,1.81)*uEastGlow;
        }else if(vPart==15.||vPart==16.){
          bool crosswalk=vPart==16.;
          bool mainRoad=abs(dFdx(vStation).x*dFdy(vStation).y-dFdy(vStation).x*dFdx(vStation).y)>
            abs(dFdx(vStation).z*dFdy(vStation).y-dFdy(vStation).z*dFdx(vStation).y);
          float t=mod(uEastPhase+(mainRoad?0.:23.),46.);
          int signal=t<19.?0:t<22.?1:2;
          vec2 grid=crosswalk?vPanel*vec2(1.,2.):vPanel*vec2(3.,1.);
          int slot=crosswalk?(grid.y>1.?2:0):int(min(2.,floor(grid.x)));
          float disc=lampCover(fract(grid)-.5);
          vec3 tint=slot==0?vec3(.02,1.,.44):slot==1?vec3(1.,.46,.03):vec3(1.,.027,.004);
          float lit=crosswalk?(t<16.?float(slot==0):float(slot==2)):float(slot==signal);
          bulb=disc*tint*(.018+2.6*lit);
          diffuseColor.rgb=mix(diffuseColor.rgb,tint*.15,disc);
        }else if(vPart==4.||vPart==9.){
          bool metro=vPart==9.;
          diffuseColor.rgb=boardArt(metro?vec4(0.,1024.,1024.,128.):vec4(768.,512.,256.,512.));
          bulb=diffuseColor.rgb*(metro?.84:0.)*uEastGlow;
        }else if(vPart==19.||vPart==20.||vPart==21.||vPart==26.||vPart==11.||vPart==12.||vPart==27.){
          // The same overhead sign serves both travel directions.
          float front=cross(dFdx(vStation),dFdy(vStation)).z;
          vec4 rect=vPart==21.?vec4(0.,512.,256.,512.):
            vPart==26.||vPart==11.?vec4(vPart==26.?256.:512.,512.,256.,512.):
            vPart==20.||vPart==12.?vec4(768.,vPart==20.?0.:256.,256.,256.):
            vec4(0.,front>0.?0.:256.,768.,256.);
          diffuseColor.rgb=boardArt(rect);
          bulb=diffuseColor.rgb*(vPart==26.||vPart==11.?.78:vPart==21.?.43:.24)*uEastGlow;
        }else if(vPart==23.){
          vec2 road=vec2(dot(vStation.xz,vec2(.946,-.324)),dot(vStation.xz,vec2(.324,.946)));
          float stripe=abs(fract(road.y*.2857)-.5)*3.5;
          float aa=clamp(fwidth(road.y),.018,.6);
          diffuseColor.rgb+=vec3(.41)*step(.42,fract(road.x*.11))*(1.-smoothstep(.02,.1+aa,stripe))*(1.-aa);
        }else if(vPart==24.){
          float bands=step(.72,fract(vStation.y*3.2));
          diffuseColor.rgb*=.8+bands*.27;
          bulb+=bands*.053*uEastGlow*vec3(.93,.77,.43);
        }else if(vPart==5.||vPart==17.)sheen=1.;`)
      .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        roughnessFactor=mix(roughnessFactor,.187,sheen);`)
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        totalEmissiveRadiance+=bulb;`)
  }
  return {material,illumination,time}
}


type EastMesh=ReturnType<typeof stations>
function stations(bytes:ArrayBuffer,film:Texture){
  const {geo,bridges,lights,full}=streetGeometry(bytes)
  const {material,illumination,time}=streetMaterial(film)
  const mesh=new Mesh(geo,material)
  mesh.name='Shibuya · Meiji road survey'
  mesh.receiveShadow=true
  const eye=new Vector3()
  let high=true
  function prepare(camera:Camera){
    const parent=mesh.parent
    if(!parent)return
    parent.worldToLocal(eye.copy(camera.position))
    // Keep steel decks in the skyline. Resolve rail tubes, post caps and
    // small utility boxes only on foot or within a block of the boulevard.
    const z=Math.min(170,Math.max(-255,eye.z))
    const x=z>0?184+.362*z:179+.046*z
    const d=Math.hypot(eye.x-x,eye.z-z,eye.y*.8)
    const auxiliary=!camera.layers.isEnabled(0)
    const count=high&&!auxiliary&&d<133?full:d<(auxiliary?68:high?253:174)?lights:bridges
    geo.setDrawRange(0,count)
  }
  mesh.onBeforeRender=(_,__,camera)=>prepare(camera)
  return {
    mesh,prepare,
    update(dt:number,night:number,fine:boolean){
      high=fine
      illumination.value=night
      time.value=(time.value+dt)%46
    },
    dispose(){
      mesh.removeFromParent()
      geo.dispose()
      film.dispose()
      material.dispose()
    },
  }
}

export function eastStreet(root:Group,load=readPacked,boards:()=>Texture=stationBoards){
  const request=new AbortController()
  let current:EastMesh|undefined
  let phase=0,light=0,detail=true
  const ready=load(street,request.signal,2400000).then(bytes=>{
    if(request.signal.aborted)return false
    const film=boards()
    try{
      current=stations(bytes,film)
    }catch(error){
      film.dispose()
      throw error
    }
    current.update(phase,light,detail)
    root.add(current.mesh)
    return true
  }).catch(()=>false)
  return {
    ready,
    update(dt:number,night:number,high:boolean){
      phase=(phase+dt)%46
      light=night
      detail=high
      current?.update(dt,night,high)
    },
    dispose(){
      request.abort()
      current?.dispose()
      current=undefined
    },
  }
}
