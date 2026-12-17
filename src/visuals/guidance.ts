import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, Scene, ShaderMaterial,
} from 'three'
import type { Grade } from '../map/grade'
import { drape } from '../workers/drape'
import { pointAt } from '../game/itinerary'
import type { Guide } from '../game/session'
import type { Point, Route, RoutePoint } from '../game/roadGraph'

/** A single depth-tested ribbon. All markers share one buffer; only cursor
 * and clock change while driving. Layer selection comes from the route. */
function ribbon(route:Route, goal:RoutePoint,grade?:Grade,cursor=0) {
  const suspended=new Set<number>()
  const xyz:number[]=[], st:number[]=[], indices:number[]=[]
  function pair(p:Point,y:number,nx:number,nz:number,s:number,kind:number,weld:boolean) {
    const i=xyz.length/3
    for (const side of [-1,1]) {
      if((kind?goal:(p as RoutePoint)).absolute)suspended.add(xyz.length/3)
      xyz.push(p.x+side*nx,y,p.z+side*nz)
      st.push(side,s,kind)
    }
    if (weld) indices.push(i-2,i-1,i,i,i-1,i+1)
  }
  const path=route.path
  // Avoid subdividing kilometres of already completed mountain road.
  let start=path.findIndex(p=>p.s>=cursor-75)
  start=Math.max(0,start-1)
  for (let i=start;i<path.length;i++) {
    const current=path[i]
    const a=pointAt(route,current.s-1.1), b=pointAt(route,current.s+1.1)
    const scale=.67/Math.max(.1,Math.hypot(b.x-a.x,b.z-a.z))
    pair(current,Math.max(current.y,a.y)+.042,(b.z-a.z)*scale,(a.x-b.x)*scale,current.s,0,i>start)
    if (current.s>goal.s+22) break
  }
  const a=pointAt(route,goal.s-1.4), b=pointAt(route,goal.s+1.4)
  const k=1/Math.max(.01,Math.hypot(b.x-a.x,b.z-a.z))
  const tx=(b.x-a.x)*k,tz=(b.z-a.z)*k
  const half=Math.max(1.5,Math.min(6.65,goal.width*.435)), floor=goal.y+.061
  for (const f of [-1,1]) {
    pair({x:goal.x+tx*f*.64,z:goal.z+tz*f*.64},floor,-tz*half,tx*half,f,1,f>0)
    const post={x:goal.x-tz*half*f,z:goal.z+tx*half*f}
    for (const j of [0,1]) {
      pair(post,floor+j*3.65,tz*.29,-tx*.29,j,2,j>0)
    }
  }
  if(grade)drape({suspended,positions:xyz,normals:[],indices,cut(a,b,t){
    const i=xyz.length/3
    for (const data of [xyz,st])for(let j=0;j<3;j++)
      data.push(data[a*3+j]+t*(data[b*3+j]-data[a*3+j]))
    return i
  }},grade)
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(xyz,3))
  geo.setAttribute('stamp',new Float32BufferAttribute(st,3))
  geo.setIndex(indices)
  return geo
}

export class Guidance {
  private active?:{mesh:Mesh<BufferGeometry,ShaderMaterial>; route:Route; goal:RoutePoint}
  private time=0
  constructor(private scene:Scene) {}
  update(dt:number,guide?:Guide,delivery=false,grade?:Grade) {
    if (!guide) { this.dispose();return }
    this.time+=dt
    if (!this.active || this.active.route!==guide.route || this.active.goal!==guide.goal) {
      const shape=ribbon(guide.route,guide.goal,grade,guide.cursor)
      const previous=this.active?.mesh
      if(previous) {
        previous.geometry.dispose()
        previous.geometry=shape
        previous.material.uniforms.warm.value=delivery?1:0
        this.active={mesh:previous,route:guide.route,goal:guide.goal}
      }else{
        const material=new ShaderMaterial({
        name:'Route • lane & timing gate',
        transparent:true,depthWrite:false,side:DoubleSide,forceSinglePass:true,
        polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
        uniforms:{cursor:{value:0},time:{value:0},warm:{value:delivery?1:0}},
        vertexShader:/* glsl */`
          attribute vec3 stamp;
          varying vec3 vInk;
          varying float vDepth;
          void main() {
            vec4 p=modelViewMatrix*vec4(position,1.);
            vInk=stamp;
            vDepth=-p.z;
            gl_Position=projectionMatrix*p;
          }`,
        fragmentShader:/* glsl */`
          varying vec3 vInk;
          varying float vDepth;
          uniform float cursor,time,warm;
          void main() {
            float r=abs(vInk.x), s=vInk.y;
            float fade=1.-smoothstep(112.,190.,vDepth);
            vec3 ink=mix(vec3(.015,1.22,.96),vec3(1.7,.41,.035),warm);
            float alpha=0.;
            if (vInk.z<.5) {
              fade*=smoothstep(cursor-3.,cursor+2.,s);
              float band=abs(fract((s+r*.82-time*1.1)/6.8)-.5);
              float arrow=1.-smoothstep(.024,.041+fwidth(band)*.62,band);
              alpha=.21*(1.-smoothstep(.3,.67,r))+.68*arrow*(1.-smoothstep(.76,.98,r));
              ink+=vec3(.39)*arrow;
            } else if (vInk.z<1.5) {
              alpha=.39+.48*smoothstep(.66,.9,abs(s));
            } else {
              alpha=(1.-smoothstep(.14,1.,r))*(1.-smoothstep(.34,1.,s));
              ink*=1.73+.27*sin(time*4.-s*7.);
            }
            gl_FragColor=vec4(ink,alpha*fade);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      })
      const mesh=new Mesh(shape,material)
      mesh.name='City run'
      mesh.renderOrder=2
      this.scene.add(mesh)
      this.active={mesh,route:guide.route,goal:guide.goal}
      }
    }
    const u=this.active.mesh.material.uniforms
    u.cursor.value=guide.cursor
    u.time.value=this.time
  }
  invalidate() { this.dispose() }
  dispose() {
    const mesh=this.active?.mesh
    if (!mesh) return
    mesh.removeFromParent()
    mesh.geometry.dispose()
    mesh.material.dispose()
    this.active=undefined
  }
}
