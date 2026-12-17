import { shadowFor } from './caster'
import {
  BufferGeometry,Color,Float32BufferAttribute,Mesh,MeshStandardMaterial,type Group,
} from 'three'
import surface from '../data/scans/courses.jpg?url'
import data from '../data/scans/courses.bin?url&inline'
import { detailSample,finish } from './finish'
import { mountainHaze } from './aerial'

const course=atob(data.slice(data.indexOf(',')+1))
const n=48

function sample(u:number,v:number) {
  const x=(u-Math.floor(u))*n-.5,y=(v-Math.floor(v))*n-.5
  const i=Math.floor(x),j=Math.floor(y),s=x-i,t=y-j
  const p=(i+n)%n,q=(j+n)%n,r=(p+1)%n,h=(q+1)%n
  return ((course.charCodeAt(q*n+p)*(1-s)+course.charCodeAt(q*n+r)*s)*(1-t)
    +(course.charCodeAt(h*n+p)*(1-s)+course.charCodeAt(h*n+r)*s)*t)/255-.5
}

export type Opening={u:number;y:number;w:number;h:number}
const color=new Color()

/** Coarse displacement + tangent detail from the same measured slate
 * courses. Trim and setbacks use real openings, not a printed elevation.
 * Fixed axes in UV space keep the scale of the stone constant on a slope. */
export class Masonry {
  private xyz:number[]=[]
  private tint:number[]=[]
  private st:number[]=[]
  private index:number[]=[]

  wall(edge:readonly [number,number,number,number],low:number,top:number,rgb:number,
    holes:readonly Opening[]=[],size=3.68,pitch=.221,drop=0,phase=0){
    const [x,z,X,Z]=edge
    const len=Math.hypot(X-x,Z-z),a=(X-x)/len,b=(Z-z)/len
    const ticks=(length:number,axis:'u'|'y',offset:number)=>{
      const count=Math.ceil(length/pitch),values=new Set<number>([offset,offset+length])
      for(const {u,y,w,h} of holes){
        const c=axis==='u'?u:y,d=.5*(axis==='u'?w:h)
        for(const k of [c-d,c+d])if(k>offset&&k<length+offset)values.add(+k.toFixed(4))
      }
      const lines=Array.from(values)
      for(let j=1;j<count;j++){
        const q=j*length/count+offset
        if(lines.every(k=>Math.abs(k-q)>.062))values.add(q)
      }
      return [...values].sort((l,r)=>l-r)
    }
    const us=ticks(len,'u',0),ys=ticks(top-low,'y',low)
    color.setHex(rgb)
    const base=this.xyz.length/3
    for(let j=0;j<ys.length;j++)for(let i=0;i<us.length;i++){
      const u=us[i],y=ys[j],h=y-drop*u/len
      const s=(phase-u)/size,t=h/size
      const d=sample(s,t)*Math.min(.089,pitch*.4)*Math.min(1,u*7,(len-u)*7,(top-y)*10)
      const occlusion=(.87+d*4)*(.69+.31*Math.min(1,(top-y)*1.25,(y-low)*.82))
      this.xyz.push(x+a*u+b*d,h,z+b*u-a*d)
      this.tint.push(color.r*occlusion,color.g*occlusion,color.b*occlusion)
      this.st.push(s,t)
      if(i===0||j===0)continue
      const U=(u+us[i-1])*.5,Y=(y+ys[j-1])*.5
      if(holes.some(o=>Math.abs(o.u-U)<o.w*.5&&Math.abs(o.y-Y)<o.h*.5))continue
      const k=base+j*us.length+i,m=k-us.length
      this.index.push(m-1,k-1,m,m,k-1,k)
    }
  }

  build(group:Group) {
    const g=new BufferGeometry()
    g.setAttribute('position',new Float32BufferAttribute(this.xyz,3))
    g.setAttribute('uv',new Float32BufferAttribute(this.st,2))
    g.setAttribute('color',new Float32BufferAttribute(this.tint,3))
    g.setIndex(this.index)
    g.computeVertexNormals()
    const trim=finish(surface,'Furka · hewn slate',6)
    const m=new MeshStandardMaterial({roughness:.82,vertexColors:true})
    m.customProgramCacheKey=()=>'coursed-slate'
    m.onBeforeCompile=shader=>{
      shader.uniforms.uCourses=trim.map
      shader.uniforms.uHasCourses=trim.ready
      shader.vertexShader='varying vec2 vStones;\n'+shader.vertexShader.replace('#include <begin_vertex>',
        '#include <begin_vertex>\n vStones=uv;')
      shader.fragmentShader=`varying vec2 vStones;
        uniform sampler2D uCourses;
        uniform bool uHasCourses;
        ${detailSample}
      `+shader.fragmentShader.replace('#include <color_fragment>',`#include <color_fragment>
        vec3 slate=uHasCourses?mineralSample(texture2D(uCourses,vStones).rgb):vec3(0.);
        diffuseColor.rgb*=clamp(1.+slate.z*2.82,.28,1.87);`)
        .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
          vec3 along=normalize(cross((viewMatrix*vec4(0.,1.,0.,0.)).xyz,normal));
          vec3 up=cross(normal,along);
          normal=normalize(normal+1.09*(slate.x*along+slate.y*up));`)
        .replace('#include <fog_fragment>',mountainHaze)
    }
    const mesh=new Mesh(g,m)
    mesh.layers.enable(1)
    mesh.castShadow=mesh.receiveShadow=true
    mesh.customDepthMaterial=shadowFor(m)
    mesh.name='Pennine slate · split face'
    group.add(mesh)
    return {quality:trim.enable,dispose(){mesh.removeFromParent();trim.dispose();g.dispose();m.dispose()}}
  }
}
