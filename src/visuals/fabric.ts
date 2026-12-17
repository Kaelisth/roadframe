import { shadowFor } from './caster'
import {
  BufferGeometry, DoubleSide, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial,
  type Group,
} from 'three'
import type { Point3, Structure } from './structure'

type Nation='US'|'FR'|'JP'
const ivory=0xfff5e5,chrome=0x909caa
/** A continuous cloth surface at the umbrella seams, with radial ribs and
 * scalloped hems. Flags are subdivided for wind, pinned along the hoist. */
export class Fabric {
  private positions:number[]=[]
  private colors:number[]=[]
  private cloth:number[]=[]
  private uv:number[]=[]
  private color=new Color()
  private vertex(p:Point3,tint:number,u=0,v=0,flag=0) {
    this.positions.push(...p)
    const {r,g,b}=this.color.setHex(tint)
    this.colors.push(r,g,b)
    this.cloth.push(flag)
    this.uv.push(u,v)
  }
  parasol(m:Structure,x:number,z:number,y:number,yaw:number,red:number) {
    const sectors=12
    const point=(f:number,r:number,fall=0):Point3=>{
      const t=f/sectors*Math.PI*2-yaw
      const seam=Math.sin(Math.PI*(f-Math.floor(f)))
      return [x+r*1.503*Math.cos(t),y+2.743-.312*r-.175*r*r-seam*.037*r-fall*(.134+seam*.075),
        z+r*1.503*Math.sin(t)]
    }
    for(let i=0;i<sectors;i++){
      const color=i%2?red:ivory
      for(let j=0;j<4;j++) {
        const f=i+j*.25
        const edge=[point(f,1),point(f,1,1),point(f+.25,1,1),point(f+.25,1)]
        for(const k of [0,1,3,3,1,2])this.vertex(edge[k],color)
        for(let ring=0;ring<3;ring++){
          const r=ring/3,R=(ring+1)/3
          const a=point(f,r),b=point(f,R),c=point(f+.25,R)
          for(const p of [a,c,b])this.vertex(p,color)
          if(ring>0)for(const p of [a,point(f+.25,r),c])this.vertex(p,color)
        }
      }
      m.rod([x,y+2.58,z],point(i,1),.024,chrome)
    }
    m.post(x,y+2.755,z,.119,.134,chrome)
  }
  flag(m:Structure,x:number,z:number,h:number,yaw:number,width:number,nation:Nation,ground=.1) {
    const f=nation==='US'?1:nation==='FR'?2:3
    m.post(x,h/2+ground,z,.157,h,chrome)
    m.post(x,ground+.521,z,.226,1.16,0x435664)
    m.post(x,h+ground+.011,z,.179,.131,0xb3a375)
    const s=Math.sin(yaw),c=Math.cos(yaw),rise=width*(nation==='US'?.53:.667)
    for(let i=0;i<28;i++)for(let j=0;j<5;j++){
      for(const k of [0,1,2,1,3,2]){
        const u=(i+(k&1))/28,v=(j+(k>>1))/5
        this.vertex([x+c*u*width,ground+h-.152-(1-v)*rise,z-s*u*width],0xffffff,u,v,f)
      }
    }
  }
  build(root:Group) {
    const geometry=new BufferGeometry()
    geometry.setAttribute('position',new Float32BufferAttribute(this.positions,3))
    geometry.setAttribute('color',new Float32BufferAttribute(this.colors,3))
    geometry.setAttribute('cloth',new Float32BufferAttribute(this.cloth,1))
    geometry.setAttribute('uv',new Float32BufferAttribute(this.uv,2))
    geometry.computeVertexNormals()
    const material=new MeshStandardMaterial({roughness:.89,side:DoubleSide,vertexColors:true})
    material.name='Sewn bunting and cafés'
    const breeze={value:0}
    material.onBeforeCompile=s=>{
      const common='flat varying float vCloth; varying vec2 vWeave;'
      s.uniforms.uBreeze=breeze
      s.vertexShader=s.vertexShader
        .replace('#include <common>',`#include <common>
          ${common} attribute float cloth; uniform float uBreeze;`)
        .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
          vWeave=uv; vCloth=cloth;
          float phase=uBreeze-position.y*.64+position.x*.094-uv.x*9.+uv.y*1.6;
          float ripple=1.7*phase+uv.y*3.;
          vec3 offset=vec3(0.);
          if(cloth>.5) {
            offset=objectNormal*uv.x*(.253*sin(phase)+.066*sin(ripple));
            offset.y+=uv.x*(.097*cos(phase*.64)-.163);
            objectNormal=normalize(objectNormal+vec3(objectNormal.z,0.,-objectNormal.x)*uv.x*(.57*cos(phase)+.29*cos(ripple)));
          }`)
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          transformed+=offset;`)
      s.fragmentShader=s.fragmentShader
        .replace('#include <common>',`#include <common>
          ${common}`)
        .replace('#include <color_fragment>',`#include <color_fragment>
          if(vCloth>.5) {
            vec3 red=vec3(.62,.013,.052),blue=vec3(.012,.056,.205),white=vec3(.96,.932,.91);
            vec2 p=vWeave;
            vec3 cloth=white;
            if(vCloth<1.5) {
              float blend=clamp(fwidth(p.y)*6.5,.018,.5);
              float bar=abs(fract(p.y*6.5)-.25);
              float bands=smoothstep(.25-blend,.25+blend,min(bar,1.-bar));
              cloth=mix(red,white,bands);
              if(p.y>6./13.&&p.x<.4){
                vec2 q=vec2(p.x*30.,(p.y-6./13.)*16.714);
                vec2 star=abs(fract((q-1.)*.5+.5)-.5);
                vec2 starB=abs(fract(q*.5+.5)-.5);
                float d=min(length(star),length(starB));
                float aa=clamp(fwidth(q.x)*.22,.025,.42);
                cloth=mix(blue,white,(1.-smoothstep(.134-aa,.134+aa,d))*step(.48,q.x)*step(q.x,11.5));
              }
            } else if(vCloth<2.5) cloth=p.x<.333?blue:p.x<.667?white:red;
            else cloth=mix(red,white,smoothstep(.29,.3,length((p-.5)*vec2(1.5,1.))));
            diffuseColor.rgb=cloth;
            totalEmissiveRadiance+=cloth*.17;
          }`)
    }
    const mesh=new Mesh(geometry,material)
    mesh.name='Street fabrics'
    mesh.layers.enable(1)
    mesh.castShadow=mesh.receiveShadow=true
    mesh.customDepthMaterial=shadowFor(material)
    root.add(mesh)
    return {
      update(dt:number) { breeze.value=(breeze.value+dt*2.67)%(Math.PI*500) },
      dispose(){mesh.removeFromParent();geometry.dispose();material.dispose()},
    }
  }
}
