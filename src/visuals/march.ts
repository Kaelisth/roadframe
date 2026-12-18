import {
  Camera, Mesh, NoBlending, PlaneGeometry, RepeatWrapping, ShaderMaterial, Vector2, Vector3, Vector4,
  WebGLRenderTarget, type Texture, type WebGLRenderer,
} from 'three'

/** Integrate water and diffuse and direct irradiance in an upper-hemisphere
 * atlas. The result is linear light weights, not an image of the sky. The
 * same ray is then very cheap to look up in glass, water, stars and mirrors. */
const integrate=/*glsl*/`
  varying vec2 arc;
  uniform highp sampler3D density;
  uniform sampler2D grain;
  uniform vec3 origin,source;
  uniform float storm,scaleSamples;
  void main(){
    // Elevation samples are 3x more closely spaced along the horizon.
    float inclination=arc.y*(.67+.90079633*arc.y);
    float h=sin(inclination);
    if(h<.03){gl_FragColor=vec4(0.);return;}
    float yaw=arc.x*6.28318531;
    vec2 along=vec2(sin(yaw),cos(yaw))*cos(inclination);
    const float scale=1./10900.;
    float base=origin.z;
    const float depth=1030.;
    float near=smoothstep(.063,.38,h);
    float count=(58.-34.*near)*scaleSamples;
    float stride=depth/(count*sqrt(h*h+(base+depth*.35)*2./6370000.));
    float mip=clamp(log2(stride/104.)*.81-.15,.0,1.96);
    vec3 toward=source.xzy*vec3(scale,scale,1./depth);
    float through=1.;
    vec3 light=vec3(0.);
    float extinction=.0083+.003*storm;
    for(int i=0;i<58;i++){
      float z=(float(i)+.5)/count;
      if(z>=1.)break;
      // Curved shell, stable roots even at the zenith.
      float y=base+depth*z;
      float x=2.*y/(h+sqrt(h*h+2.*y/6370000.));
      if(x>27500.)break;
      vec2 p=origin.xy+along*x*scale;
      vec3 u=vec3(p,z);
      vec2 fog=textureLod(density,u,mip).rg;
      if(fog.r<.004)continue;
      float water=max(0.,fog.r-.033*mip*(1.-storm));
      if(near>.0){
        vec2 uv=p*181.+z*vec2(-2.71,6.16);
        float e=textureLod(grain,uv/128.,0.).r*.63+textureLod(grain,(uv.yx*2.91)/128.,.0).r*.37;
        water=clamp(water+near*(e-.562)*.434*smoothstep(.0,.133,water),0.,1.);
      }
      float a=textureLod(density,u+toward*112.,mip+.22).r;
      float b=textureLod(density,u+toward*388.,mip+1.35).r;
      float path=.28*water+1.01*a+2.17*b;
      float beam=exp2(-2.64*path);
      float rim=clamp(.45+.93*(water-a),0.,1.);
      float access=fog.g;
      float ambient=clamp(.32*access+.42*z+.26*beam,0.,1.);
      float mass=1.-exp2(-stride*water*extinction);
      float strength=(.694+.303*smoothstep(.0,.448,z)+.112*access)*mass*through;
      light+=vec3(1.-ambient,ambient,(beam+.064*access)*(.63+rim))*strength;
      through*=1.-mass;
      if(through<.007)break;
    }
    // Store low and high sky, direct-energy weights and opacity. Square
    // root encoding conserves range in the wispy edges with just RGBA8.
    gl_FragColor=vec4(sqrt(light*vec3(.78,.78,.5)),1.-through);
  }
`

class Sweep{
  readonly origin=new Vector3()
  readonly buffer:WebGLRenderTarget
  constructor(width:number){
    this.buffer=new WebGLRenderTarget(width,width*9/32,{wrapS:RepeatWrapping,depthBuffer:false})
    this.buffer.texture.name='Cumulus · sky transport'
    this.buffer.scissorTest=true
  }
  dispose(){this.buffer.dispose()}
}

/** A partial sweep is never visible. Integrate one slice per driving frame,
 * morph between two completed sweeps and reproject both to the current eye.
 * This makes a turning camera instantaneous, independent of refresh rate. */
export class SkyTransport {
  readonly shadow=new CloudShadow()
  readonly uniforms={
    cloudA:{value:null as Texture|null},cloudB:{value:null as Texture|null},
    driftA:{value:new Vector3()},driftB:{value:new Vector3()},blendCloud:{value:0},
  }
  private readonly camera=new Camera()
  private readonly optics={
    density:{value:null as Texture|null},grain:{value:null as Texture|null},
    origin:{value:new Vector3()},source:{value:new Vector3()},
    storm:{value:0},scaleSamples:{value:1},
  }
  private readonly quad=new Mesh(new PlaneGeometry(2,2),new ShaderMaterial({
    uniforms:this.optics,depthWrite:false,depthTest:false,blending:NoBlending,
    vertexShader:`varying vec2 arc;
      void main(){arc=uv;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:integrate,
  }))
  private first?:Sweep
  private last?:Sweep
  private staging?:Sweep
  private readonly position=new Vector3()
  private slice=0
  private readonly slices=24
  private completed=false
  private stamp=-Infinity
  private print?:Sweep
  private width=0
  constructor(){
    this.quad.name='Cumulus · sliced optical integration'
    this.quad.frustumCulled=false
    this.quad.onAfterRender=()=>{this.completed=true}
  }
  private reproject(from:Sweep,to:Vector3){
    const p=from.origin,now=this.position
    const denom=1/(p.z+309)
    const x=now.x-p.x,y=now.y-p.y
    // Both surface coordinates are periodic; choose the short way across
    // a volume wrap. Camera, velocity and wind remain in metric space.
    to.set((x-Math.round(x))*10900*denom,(y-Math.round(y))*10900*denom,(now.z+309)*denom)
  }
  private draw(renderer:WebGLRenderer,t:Sweep,slice:number,count:number){
    const target=t.buffer,w=target.width
    const x=Math.round(slice*w/count)
    target.scissor.set(x,0,Math.round((slice+1)*w/count)-x,target.height)
    const old=renderer.getRenderTarget(),clear=renderer.autoClear
    this.completed=false
    try {
      renderer.autoClear=false
      renderer.setRenderTarget(target)
      renderer.render(this.quad,this.camera)
    }finally{
      renderer.setRenderTarget(old)
      renderer.autoClear=clear
    }
    return this.completed
  }
  render(renderer:WebGLRenderer,density:Texture,grain:Texture,eye:Vector3,sun:Vector3,storm:number,clock:number,paper=false){
    const u=this.uniforms,o=this.optics
    cloudBase(eye,storm,clock,this.position)
    // A still frame may change the key light without advancing the
    // simulation clock. Never display slices from two sun angles. While
    // dragging a lighting dial reuse the small first-sweep attachment.
    if(!paper&&this.last&&(o.source.value.distanceToSquared(sun)>.000001||o.storm.value!==storm)){
      const reuse=this.last.buffer.width===864?this.last:undefined
      this.first?.dispose()
      this.staging?.dispose()
      if(!reuse)this.last.dispose()
      u.cloudA.value=u.cloudB.value=null
      this.first=this.last=undefined
      this.staging=reuse
      this.slice=0
    }
    if(paper){
      const t=this.print??=new Sweep(Math.min(2560,renderer.capabilities.maxTextureSize))
      // Do not disturb an in-progress driving sweep or advance the sky
      // clock during a long exposure. Restore the exact view on return.
      const snapshot=o.source.value.clone(),origin=o.origin.value.clone(),old=o.storm.value,n=o.scaleSamples.value
      o.source.value.copy(sun)
      o.origin.value.copy(this.position)
      o.storm.value=storm
      o.density.value=density
      o.grain.value=grain
      o.scaleSamples.value=1
      try{
        if(this.draw(renderer,t,0,1)){
          u.cloudA.value=u.cloudB.value=t.buffer.texture
          u.driftA.value.set(0,0,1)
          u.driftB.value.set(0,0,1)
          u.blendCloud.value=0
          return
        }
      }finally{
        o.source.value.copy(snapshot)
        o.origin.value.copy(origin)
        o.storm.value=old
        o.scaleSamples.value=n
      }
    }
    this.endPrint()
    const prime=!this.last
    if(!this.width)this.width=Math.max(renderer.domElement.width,renderer.domElement.height)<810?1280:1792
    if(prime || clock!==this.stamp){
      const t=this.staging??=new Sweep(prime?864:this.width)
      if(this.slice===0){
        o.origin.value.copy(this.position)
        t.origin.copy(this.position)
        o.density.value=density
        o.grain.value=grain
        o.source.value.copy(sun)
        o.storm.value=storm
        o.scaleSamples.value=prime?.78:1
      }
      const steps=prime?1:this.slices
      if(this.draw(renderer,t,this.slice,steps)){
        this.stamp=clock
        if(++this.slice===steps){
          const idle=this.first
          this.first=this.last
          this.last=t
          this.staging=idle
          if(idle&&idle.buffer.width!==this.width){
            idle.dispose()
            this.staging=undefined
          }
          this.slice=0
        }
      }
    }
    if(!this.last)return
    const a=this.first??this.last
    u.cloudA.value=a.buffer.texture
    u.cloudB.value=this.last.buffer.texture
    this.reproject(a,u.driftA.value)
    this.reproject(this.last,u.driftB.value)
    u.blendCloud.value=this.slice/this.slices
  }
  endPrint(){
    if(!this.print)return
    this.print.dispose()
    this.print=undefined
    this.uniforms.cloudA.value=this.uniforms.cloudB.value=null
  }
  clear(){
    this.endPrint()
    this.first?.dispose()
    this.last?.dispose()
    this.staging?.dispose()
    this.first=this.last=this.staging=undefined
    this.optics.density.value=this.optics.grain.value=null
    this.shadow.clear()
    this.uniforms.cloudA.value=this.uniforms.cloudB.value=null
    this.width=this.slice=0
    this.stamp=-Infinity
  }
  dispose(){
    this.clear()
    this.quad.material.dispose()
    this.quad.geometry.dispose()
  }
}

function cloudBase(eye:Vector3,storm:number,clock:number,out:Vector3){
  out.set(.7173+eye.x-10.3*clock/10900,.473+eye.y+3.87*clock/10900,
    Math.max(490,eye.z-1830*(.29+.26*storm)))
}

/** Project the very same water voxels onto the terrain, in world space,
 * including in views rendered from below a lake or mirror plane. The
 * shadow has no offscreen pass, shadow camera or additional texture. */
export class CloudShadow {
  readonly uHumidity={value:null as Texture|null}
  readonly uCloudBase={value:new Vector4(0,0,0,0)}
  readonly uLightSlope={value:new Vector2()}
  private readonly base=new Vector3()
  set(map:Texture|null,position:Vector3,eye:Vector3,time:number,sun:Vector3,storm:number,opacity:number){
    cloudBase(eye,storm,time,this.base)
    this.uHumidity.value=map
    this.uCloudBase.value.set(this.base.x-position.x/10900,this.base.y-position.z/10900,
      this.base.z+position.y,map?opacity*Math.min(1,Math.max(0,(sun.y-.081)*4.2)):0)
    this.uLightSlope.value.set(sun.x,sun.z).multiplyScalar(1/Math.max(.08,sun.y))
  }
  clear(){
    this.uHumidity.value=null
    this.uCloudBase.value.w=0
  }
}
export const uplight=/*glsl*/`
  uniform highp sampler3D uHumidity;
  uniform vec4 uCloudBase;
  uniform vec2 uLightSlope;
  float cloudShadow(vec3 viewRay) {
    if(uCloudBase.w<=.001)return .0;
    vec3 p=cameraPosition-viewRay*mat3(viewMatrix);
    float mass=.0;
    // Downfiltered layers include lateral diffusion. Omit the immediate
    // street and the region above condensation on very high mountain peaks.
    for(int i=0;i<5;i++){
      float w=(float(i)+.5)*.2;
      float y=uCloudBase.z-p.y+1030.*w;
      vec2 uv=uCloudBase.xy+(p.xz+uLightSlope*y)/10900.;
      mass+=textureLod(uHumidity,vec3(uv,w),2.29).r*smoothstep(.0,155.,y);
    }
    return (1.-exp2(-2.8*mass))*uCloudBase.w*smoothstep(36.,190.,length(viewRay));
  }
`
