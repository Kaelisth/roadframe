import {
  BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, type Group,
} from 'three'
import type { Structure } from './structure'
import { playbills } from './playbills'

type Edge=readonly [number,number,number,number]
/** Endpoints run clockwise around a building in a north-up X/Z chart.
 * Facing out, the first endpoint is at the viewer's right. */
export function frontage(edge:Edge,structure:Structure) {
  const [x,z,X,Z]=edge
  const len=Math.hypot(X-x,Z-z),a=(X-x)/len,b=(Z-z)/len
  const yaw=Math.atan2(b,-a)
  function at(u:number,d:number) {return [x+u*a+b*d,z+u*b-a*d] as const}
  function bar(u:number,y:number,v:number,w:number,h:number,d:number,color:number,glow=0,recipe=0) {
    const [cx,cz]=at(u,v)
    structure.box(cx,y,cz,w,h,d,color,glow,recipe,yaw)
  }
  return {len,yaw,bar,at}
}

const metal=0x333945,back=0x141623,edge=0x777888
export class Marquee {
  private readonly pos:number[]=[]
  private readonly uv:number[]=[]
  private readonly index:number[]=[]
  private readonly faces:number[]=[]
  private readonly sizes:number[]=[]
  private readonly night={value:1}
  private readonly time={value:0}
  constructor(private m:Structure,readonly art=playbills(),private label='Times Square · theatre programmes') {}

  panel(wall:Edge,y:number,height:number,id:number,options:{from?:number;to?:number;out?:number;
    lights?:number;brightness?:number;sag?:number;feet?:boolean;flush?:boolean}={}) {
    const {bar,len,at}=frontage(wall,this.m)
    const {out=.79,sag=0,brightness=1,lights=0,from=0,to=len,feet=false}=options
    const w=to-from
    const steps=sag?Math.min(24,Math.max(8,Math.ceil(w/1.8))):1
    const n=this.pos.length/3
    const rise=(u:number)=>out+sag*4*u*(1-u)
    for(let i=0;i<=steps;i++) {
      const t=i/steps,d=rise(t)
      const [x,z]=at(from+w*t,d)
      this.pos.push(x,y,z,x,y+height,z)
      this.uv.push(1-t,0,1-t,1)
      const box=this.art.cells[id]
      this.faces.push(...box,...box)
      this.sizes.push(w,height,id,brightness,w,height,id,brightness)
      if (!i) continue
      const k=n+(i-1)*2
      this.index.push(k,k+1,k+3,k,k+3,k+2)
      if(options.flush)continue
      const [X,Z]=at(from+w*(i-1)/steps,rise((i-1)/steps))
      const trim=frontage([X,Z,x,z],this.m)
      trim.bar(trim.len/2,y+height*.5,-.184,trim.len+.04,height+.266,.312,back)
      for(const v of [y-.037,y+height+.037])
        trim.bar(trim.len/2,v,-.063,trim.len+.028,.08,.135,metal)
    }
    if(options.flush)return
    const legs=Math.max(2,Math.ceil(w/7))
    for(let i=0;i<=legs;i++) {
      const t=i/legs,u=from+t*w,d=rise(t)
      bar(u,y+height*.5,(d-.245)*.5,.26,height+.58,d-.14,metal)
      if(feet)bar(u,y-1,d-.403,.38,3.1,.424,back)
      for(const v of [y+.2,y+height-.2])bar(u,v,d-.417,.524,.24,.382,edge)
    }
    for(const u of [from,to])bar(u,y+height/2,out-.113,.107,height+.19,.285,metal)
    if(lights) {
      for(const v of [y-.24,y+height+.24]) {
        bar((from+to)/2,v,out-.049,w+.37,.14,.21,back)
        bar((from+to)/2,v,out+.064,w+.23,.075,.041,lights,1.32)
      }
      for(const u of [from-.131,to+.131])bar(u,y+height*.5,out,.067,height+.555,.149,lights,1.21)
    }
  }
  build(group:Group) {
    const g=new BufferGeometry()
    g.setIndex(this.index)
    g.setAttribute('position',new Float32BufferAttribute(this.pos,3))
    g.setAttribute('uv',new Float32BufferAttribute(this.uv,2))
    g.setAttribute('cell',new Float32BufferAttribute(this.faces,4))
    g.setAttribute('dims',new Float32BufferAttribute(this.sizes,4))
    const m=new MeshBasicMaterial({map:this.art.texture})
    m.name=this.label+' · LED cabinets'
    m.onBeforeCompile=s=>{
      s.uniforms.uHour=this.night
      s.uniforms.uShow=this.time
      const varyings='flat varying vec4 vPanel; flat varying vec4 vCell;'
      s.vertexShader=s.vertexShader
        .replace('#include <common>',`#include <common>
          attribute vec4 cell; attribute vec4 dims;
          ${varyings}`)
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          vPanel=dims; vCell=cell;`)
      s.fragmentShader=s.fragmentShader
        .replace('#include <common>',`#include <common>
          uniform float uHour; uniform float uShow;
          ${varyings}`)
        .replace('#include <map_fragment>',`
          vec2 q=vMapUv;
          vec2 p=q*vPanel.xy;
          float slot=vPanel.z;
          bool ticker=abs(slot-8.)<.3;
          // Explicit gradients across the wrap prevent a moving smear on the ticker.
          if (ticker) q.x=q.x*max(1.,round(vPanel.x/(vPanel.y*9.))) + uShow*.058;
          vec2 dx=dFdx(q)*vCell.zw;
          vec2 dy=dFdy(q)*vCell.zw;
          if (ticker) q.x=fract(q.x);
          vec3 col=textureGrad(map,vCell.xy+q*vCell.zw,dx,dy).rgb;
          // Quiet movement, no strobing or abrupt cuts. Avoid a moiré pattern
          // as soon as the individual diode pitch is smaller than a pixel.
          vec2 pitch=p*25.;
          vec2 grid=cos(pitch*6.2831853)*(1.-smoothstep(vec2(.18),vec2(.58),fwidth(pitch)));
          col*=1.-.134*(grid.x+grid.y);
          float phase=slot*3.82+vPanel.x*.43;
          float sweep=fract(uShow*.092+phase);
          float lamp=exp2(-136.*pow(abs(q.x*.82+q.y*.18-sweep),2.));
          if (!ticker && slot<8.) col*=.93+.11*sin(uShow*.96+phase)+.42*lamp;
          if (abs(slot-5.)<.2) {
            float bars=.29+.22*sin(floor(q.x*28.)*.45+uShow*2.08);
            col+=vec3(.2,.6,.85)*(.09+.19*lamp)*step(.04,fract(q.x*28.))*step(abs(q.y-.6),bars*.41);
          }
          float rim=1.-smoothstep(.0,.13,min(min(p.x,p.y),min(vPanel.x-p.x,vPanel.y-p.y)));
          diffuseColor.rgb=(col*(1.-rim*.24)+vec3(.003,.003,.011))*vPanel.w*mix(.92,1.76,uHour);
        `)
    }
    const mesh=new Mesh(g,m)
    mesh.name=this.label
    mesh.layers.enable(1)
    group.add(mesh)
    const time=this.time,night=this.night
    return {
      update(dt:number,factor:number) { time.value=(time.value+dt)%2000;night.value=factor },
      dispose() { mesh.removeFromParent();g.dispose();m.map?.dispose();m.dispose() },
    }
  }
}
