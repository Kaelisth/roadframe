import {
  BufferAttribute,BufferGeometry,Color,DoubleSide,FrontSide,Mesh,MeshLambertMaterial,
  type Group,type WebGLProgramParametersWithUniforms,
} from 'three'
import { shadowFor } from '../caster'
import { hazeOnPass } from '../aerial'

export type Point=[number,number,number]
export const colorTable=new Map<number,Color>()
export function tint(number:number){
  let c=colorTable.get(number)
  if(!c)colorTable.set(number,c=new Color(number))
  return c
}
export function random(n:number){
  let a=Math.imul(n^(n>>>16),0x7feb352d)
  a=Math.imul(a^(a>>>15),0x846ca68b)
  return ((a^(a>>>16))>>>0)/4294967296
}
type MaterialSetup=(s:WebGLProgramParametersWithUniforms)=>void
export const distantClip=/*glsl*/`
  #include <project_vertex>
  float d=length(mvPosition.xyz),r=max(0.,d-560.);
  gl_Position=projectionMatrix*vec4(mvPosition.xyz*min(1.,(560.+1000.*r/(r+1200.))/max(.01,d)),1.);
`
const varyings=/*glsl*/`
  varying vec2 vLocal;
  flat varying vec2 vAlloy;
  varying vec3 vDistrict;
  varying vec3 vFace;
`
export function coating(name:string,night:{value:number},detail:MaterialSetup,reverse=false) {
  const material=new MeshLambertMaterial({side:reverse?DoubleSide:FrontSide,vertexColors:true})
  material.name=name
  material.customProgramCacheKey=()=>name
  material.onBeforeCompile=s=>{
    s.uniforms.marquee=night
    s.vertexShader=`attribute vec4 stock;
      ${varyings}${s.vertexShader}`.replace('#include <project_vertex>',`
      ${distantClip}
      vFace=normal;
      vLocal=stock.xy;
      vAlloy=stock.zw;
      vDistrict=position;`)
    s.fragmentShader=`uniform float marquee;
      ${varyings}${s.fragmentShader}`.replace('#include <fog_fragment>',hazeOnPass('.124'))
    detail(s)
  }
  return material
}

/** A small, indexed, hard-normal sheet builder shared by the masonry,
 * quays and temporary works. Four metric attributes replace one material
 * per finish. Winding is retained for buildings and two-sided for banners. */
export class Sheets {
  private p:Float32Array
  private n:Int8Array
  private rgb:Uint8Array
  private uv:Float32Array
  private idx:Uint32Array
  private count=0
  vertices=0
  constructor(reserve=4096){
    this.p=new Float32Array(reserve*3)
    this.n=new Int8Array(reserve*3)
    this.rgb=new Uint8Array(reserve*3)
    this.uv=new Float32Array(reserve*4)
    this.idx=new Uint32Array(reserve*2)
  }
  private grow() {
    const reserve=Math.ceil(this.p.length*.49)
    const p=new Float32Array(reserve*3),n=new Int8Array(reserve*3)
    const rgb=new Uint8Array(reserve*3),uv=new Float32Array(reserve*4)
    p.set(this.p);n.set(this.n);rgb.set(this.rgb);uv.set(this.uv)
    this.p=p;this.n=n;this.rgb=rgb;this.uv=uv
  }
  index(value:number){
    if(this.count===this.idx.length){
      const next=new Uint32Array(Math.ceil(this.count*1.49))
      next.set(this.idx)
      this.idx=next
    }
    this.idx[this.count++]=value
  }
  point(a:Point,n:Point,color:number,u:number,v:number,mode=0,id=0,shade=1) {
    const i=this.vertices++,k=i*3,j=i*4
    if(k>=this.p.length)this.grow()
    this.p[k]=a[0];this.p[k+1]=a[1];this.p[k+2]=a[2]
    this.n[k]=Math.round(n[0]*127);this.n[k+1]=Math.round(n[1]*127);this.n[k+2]=Math.round(n[2]*127)
    const c=tint(color),level=255*shade
    this.rgb[k]=Math.min(255,Math.round(c.r*level))
    this.rgb[k+1]=Math.min(255,Math.round(c.g*level))
    this.rgb[k+2]=Math.min(255,Math.round(c.b*level))
    this.uv[j]=u;this.uv[j+1]=v;this.uv[j+2]=mode;this.uv[j+3]=id
  }
  quad(a:Point,b:Point,c:Point,d:Point,color:number,mode=0,id=0,u=1,v=1,u0=0,v0=0,ao=1) {
    const j=this.vertices
    const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2]
    const dx=d[0]-a[0],dy=d[1]-a[1],dz=d[2]-a[2]
    const nx=y*dz-z*dy,ny=z*dx-x*dz,nz=x*dy-y*dx,scale=1/(Math.hypot(nx,ny,nz)||1)
    const n:Point=[nx*scale,ny*scale,nz*scale]
    this.point(a,n,color,u0,v0,mode,id,ao)
    this.point(b,n,color,u0,v,mode,id)
    this.point(c,n,color,u,v,mode,id)
    this.point(d,n,color,u,v0,mode,id,ao)
    this.index(j);this.index(j+1);this.index(j+2)
    this.index(j);this.index(j+2);this.index(j+3)
  }
  geometry(){
    const g=new BufferGeometry()
    g.setAttribute('position',new BufferAttribute(this.p.subarray(0,3*this.vertices),3))
    g.setAttribute('normal',new BufferAttribute(this.n.subarray(0,3*this.vertices),3,true))
    g.setAttribute('color',new BufferAttribute(this.rgb.subarray(0,3*this.vertices),3,true))
    g.setAttribute('stock',new BufferAttribute(this.uv.subarray(0,4*this.vertices),4))
    const i=this.idx.subarray(0,this.count)
    g.setIndex(new BufferAttribute(this.vertices>=65535?i:Uint16Array.from(i),1))
    g.computeBoundingSphere()
    return g
  }
}

export function mount(root:Group,g:BufferGeometry,material:MeshLambertMaterial,name:string,cast=true,reflect=true){
  const mesh=new Mesh(g,material)
  mesh.name=name
  if(reflect)mesh.layers.enable(1)
  if(cast)mesh.customDepthMaterial=shadowFor(material)
  mesh.castShadow=cast
  mesh.receiveShadow=true
  root.add(mesh)
  return mesh
}
