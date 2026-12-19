import {
  BoxGeometry, Color, CylinderGeometry, Group, InstancedBufferAttribute, InstancedMesh,
  MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking,
} from 'three'

import { mountainHaze } from './aerial'

export type Point3=[number,number,number]
export const signs=[-1,1]
export function lerp(a:Point3,b:Point3,t:number):Point3 {
  return [a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]
}

type Component={matrix:number[];color:number[];finish:number[]}
class Members {
  matrix:number[]=[]
  color:number[]=[]
  finish:number[]=[]
  private readonly essential=new Set<number>()
  mark(from:number) {
    for(let i=from;i<this.matrix.length/16;i++)this.essential.add(i)
  }
  add(tint:number,emission:number,stone:number) {
    this.color.push(...rgb.setHex(tint).toArray())
    this.finish.push(emission,stone)
  }
  build(group:Group,material:MeshStandardMaterial,depth:MeshDepthMaterial,round:boolean,coarse:number,area:number) {
    if (!this.matrix.length) return
    const geometry=round?new CylinderGeometry(.5,.5,1,8):new BoxGeometry()
    const mesh=new InstancedMesh(geometry,material,this.matrix.length/16)
    mesh.name=round?'Suspension cables and fittings':'Girders and masonry'
    mesh.layers.enable(1)
    if(coarse){
      // Long beams first. Tiny fasteners never enter a planar reflection,
      // while the driving pass retains every instance and a single draw.
      const m=this.matrix,limit=coarse*coarse
      const tier=new Uint8Array(mesh.count)
      for(let i=0;i<mesh.count;i++){
        const glow=this.finish[2*i]>1.76
        let longest=0,second=0
        for(let j=16*i;j<16*i+12;j+=4){
          const q=m[j]*m[j]+m[j+1]*m[j+1]+m[j+2]*m[j+2]
          second=Math.max(second,Math.min(q,longest))
          longest=Math.max(longest,q)
        }
        // Surface area matters on kilometre-long spans. A thin hanger
        // may be very long but subpixel in the 128 px car reflection.
        const footprint=longest*second
        const broad=longest>limit&&footprint>=area*area
        // The light's orthographic pass needs the main shape, not
        // every bracket. Do retain long cables for the driving view.
        const medium=(area>3&&longest>3.5&&footprint>1.41)||this.finish[i*2+1]>.5
        tier[i]=glow||broad||this.essential.has(i)?0:medium?1:2
      }
      let n=0
      const keep=(level:number)=>{
        for(let i=n;i<mesh.count;i++){
          if(tier[i]!==level)continue
          tier[i]=tier[n]
          if(i!==n)for(const [a,stride] of [[m,16],[this.color,3],[this.finish,2]] as const){
            for(let k=0;k<stride;k++){
              const u=i*stride+k,v=n*stride+k
              const temp=a[u];a[u]=a[v];a[v]=temp
            }
          }
          n++
        }
        return n
      }
      const low=keep(0),middle=keep(1),all=mesh.count
      mesh.onBeforeRender=(_,__,cam)=>{
        mesh.count=!cam.layers.isEnabled(0)||mesh.userData.coarse?low:mesh.userData.medium?middle:all
      }
      mesh.onBeforeShadow=()=>{mesh.count=middle}
      mesh.onAfterShadow=mesh.onAfterRender=()=>{mesh.count=all}
    }
    mesh.instanceMatrix.array.set(this.matrix)
    mesh.instanceColor=new InstancedBufferAttribute(new Float32Array(this.color),3)
    geometry.setAttribute('lampAndStone',new InstancedBufferAttribute(new Float32Array(this.finish),2))
    mesh.customDepthMaterial=depth
    mesh.castShadow=mesh.receiveShadow=true
    mesh.computeBoundingSphere()
    group.add(mesh)
    return mesh
  }
}
const rgb=new Color()

/** Fabricate inclined, vertical and horizontal members in the same two
 * instance buffers. No scene node, geometry or draw per girder or lamp. */
export class Structure {
  mirrorCutoff=0
  mirrorArea=0
  private prism=new Members()
  private pipe=new Members()
  /** Only numeric data crosses the worker boundary. Re-create the
   * operations and materials in the receiving WebGL context. */
  components(){
    const copy=({matrix,color,finish}:Component)=>({
      matrix:Float32Array.from(matrix),color:Float32Array.from(color),finish:Float32Array.from(finish),
    })
    return {prism:copy(this.prism),pipe:copy(this.pipe)}
  }
  static components(parts:ReturnType<Structure['components']>){
    const kit=new Structure()
    Object.assign(kit.prism,parts.prism)
    Object.assign(kit.pipe,parts.pipe)
    return kit
  }
  private ox=0
  private oz=0
  offset(x:number,z:number) {this.ox=x;this.oz=z}
  /** A light cannot lose its arm and post when dropping small members.
   * Retain each fixture as a unit, even across the two primitive batches. */
  fixture(emit:()=>void) {
    const a=this.prism.matrix.length/16,b=this.pipe.matrix.length/16
    emit()
    this.prism.mark(a)
    this.pipe.mark(b)
  }

  box(x:number,y:number,z:number,w:number,h:number,d:number,color:number,glow=0,stone=0,yaw=0) {
    const c=Math.cos(yaw),s=Math.sin(yaw)
    this.prism.matrix.push(w*c,0,-w*s,0, 0,h,0,0, d*s,0,d*c,0, x+this.ox,y,z+this.oz,1)
    this.prism.add(color,glow,stone)
  }
  /** Bridge-coordinate cross sections stay at constant station, even
   * through curves. Adjacent skewed plates share their end planes. */
  chord(a:Point3,b:Point3,width:number,h:number,color:number,glow=0) {
    this.prism.matrix.push(width,0,0,0, 0,h,0,0, b[0]-a[0],b[1]-a[1],b[2]-a[2],0,
      this.ox+(a[0]+b[0])*.5,(a[1]+b[1])*.5,this.oz+(a[2]+b[2])*.5,1)
    this.prism.add(color,glow,0)
  }
  post(x:number,y:number,z:number,diameter:number,h:number,color:number,glow=0,stone=0) {
    this.pipe.matrix.push(diameter,0,0,0, 0,h,0,0, 0,0,diameter,0, x+this.ox,y,z+this.oz,1)
    this.pipe.add(color,glow,stone)
  }
  rod(a:Point3,b:Point3,r:number,color:number,glow=0) {this.beam(a,b,r,r,color,glow,true)}
  beam(a:Point3,b:Point3,width:number,depth:number,color:number,glow=0,round=false) {
    const dx=b[0]-a[0],dy=b[1]-a[1],dz=b[2]-a[2]
    const planar=Math.hypot(dx,dz),len=Math.hypot(planar,dy)
    if (len<.0001) return
    const ux=planar>1e-6?dz/planar:1,uz=planar>1e-6?-dx/planar:0
    const vx=-uz*dy/len,vy=(uz*dx-ux*dz)/len,vz=ux*dy/len
    const set=round?this.pipe:this.prism
    set.matrix.push(ux*width,0,uz*width,0, dx,dy,dz,0, vx*depth,vy*depth,vz*depth,0,
      this.ox+a[0]+dx*.5,a[1]+dy*.5,this.oz+a[2]+dz*.5,1)
    set.add(color,glow,0)
  }
  /** Fit a model made in its own orthogonal plan to a survey point.
   * Transform tangents as directions, only the last column as a point. */
  site(x:number,z:number,yaw:number,emit:()=>void){
    const start=[this.prism.matrix.length,this.pipe.matrix.length]
    const c=Math.cos(yaw),s=Math.sin(yaw)
    emit()
    for(const [index,part] of [this.prism,this.pipe].entries()){
      const mat=part.matrix
      for(let i=start[index];i<mat.length;i+=4){
        const a=mat[i],b=mat[i+2],w=mat[i+3]
        mat[i]=c*a+s*b+w*x
        mat[i+2]=c*b-s*a+w*z
      }
    }
  }
  /** Grade a completed span before uploading either instance buffer. Split
   * long horizontal deck runs into short chords. Every angled cable keeps
   * its two attachment heights so the stays meet the sloping rail. */
  followSpan(profile:(z:number)=>number){
    for(const set of [this.prism,this.pipe]){
      const matrix=set.matrix
      const length=matrix.length
      for(let i=0;i<length;i+=16){
        const z=matrix[i+14],d=matrix[i+10]
        if(Math.abs(d)>60&&Math.abs(matrix[i+8])<.001){
          const n=Math.ceil(Math.abs(d)/9)
          const at=i/16,part=matrix.slice(i,i+16)
          part[10]=d/n
          for(let j=0;j<n;j++){
            const left=z+d*(j/n-.5),right=left+part[10]
            part[14]=(left+right)*.5
            part[13]=matrix[i+13]+(profile(left)+profile(right))*.5
            part[9]=profile(right)-profile(left)
            if(j+1===n){
              for(let k=0;k<16;k++)matrix[i+k]=part[k]
            }else{
              matrix.push(...part)
              set.color.push(...set.color.slice(at*3,at*3+3))
              set.finish.push(set.finish[2*at],set.finish[2*at+1])
            }
          }
          continue
        }
        const dz=Math.abs(matrix[i+6])>Math.abs(d)?matrix[i+6]:d
        matrix[i+13]+=(profile(z+dz*.5)+profile(z-dz*.5))*.5
        for(let j=0;j<12;j+=4){
          const half=matrix[i+j+2]*.5
          matrix[i+j+1]+=profile(z+half)-profile(z-half)
        }
      }
    }
  }
  join(group:Group,canyon=false,decorate?:(shader:import('three').WebGLProgramParametersWithUniforms)=>void,variant='shelf-details') {
    const night={value:1}
    const material=new MeshStandardMaterial({roughness:.52,metalness:.19})
    const depth=new MeshDepthMaterial({depthPacking:RGBADepthPacking})
    material.name='Painted structural steel and cut stone'
    material.customProgramCacheKey=()=>decorate?variant:canyon?'concrete-arches':'structural-frame'
    material.onBeforeCompile=shader=>{
      shader.uniforms.uFloodlights=night
      const varying='varying vec3 vFramePos; flat varying vec2 vFinish; flat varying float vPlane;'
      shader.vertexShader=shader.vertexShader
        .replace('#include <common>',`#include <common>
          attribute vec2 lampAndStone; ${varying}`)
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          vFinish=lampAndStone;
          vPlane=abs(normal.y);
          vFramePos=(instanceMatrix*vec4(position,1.)).xyz;`)
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>',`#include <common>
          uniform float uFloodlights; ${varying}
          float fleck(vec2 i){
            vec3 v=fract(vec3(i.xyx)*vec3(.11369,.11923,.13987));
            return fract(dot(v,v.zxy+21.32)*11.543);
          }`)
        .replace('#include <color_fragment>',`#include <color_fragment>
          if(vFinish.y>.01){
            vec2 uv=(vPlane>.5?vFramePos.xz:vec2(vFramePos.x+vFramePos.z,vFramePos.y))/vec2(1.38,.53)*vFinish.y;
            uv.x+=.5*mod(floor(uv.y),2.);
            vec2 aa=clamp(fwidth(uv),.001,.22);
            vec2 mortar=smoothstep(.02-aa,.026+aa,abs(fract(uv+.5)-.5));
            float stone=.78+.38*fleck(floor(uv));
            float erosion=.88+.18*fleck(floor(uv*vec2(56.,28.)));
            diffuseColor.rgb*=stone*erosion*mix(.56,1.,mortar.x*mortar.y);
          }`)
        .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
          if(vFinish.y<-.5)roughnessFactor=.136;`)
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          totalEmissiveRadiance+=vFinish.x*diffuseColor.rgb*uFloodlights;`)
        .replace('#include <fog_fragment>',canyon?mountainHaze:`
          #ifdef USE_FOG
            float haze=1.-exp(-.19*pow(max(0.,fogDensity*vFogDepth),2.));
            gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,haze);
          #endif`)
      decorate?.(shader)
    }
    const beams=[this.prism.build(group,material,depth,false,this.mirrorCutoff,this.mirrorArea),this.pipe.build(group,material,depth,true,this.mirrorCutoff,this.mirrorArea)]
    return {
      batches:beams.filter((mesh):mesh is NonNullable<typeof mesh>=>!!mesh),
      light(factor:number) { night.value=factor },
      reduced(coarse:boolean,medium=false) {
        for(const mesh of beams)if(mesh){
          mesh.userData.coarse=coarse
          mesh.userData.medium=medium
        }
      },
      dispose() {
        for (const mesh of beams) if (mesh) {
          mesh.removeFromParent()
          mesh.dispose()
          mesh.geometry.dispose()
        }
        material.dispose()
        depth.dispose()
      },
    }
  }
}
