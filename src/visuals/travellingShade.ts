import {
  Camera,Color,CustomBlending,DoubleSide,DynamicDrawUsage,Float32BufferAttribute,
  InstancedBufferAttribute,InstancedBufferGeometry,LinearFilter,MaxEquation,Mesh,OneFactor,
  RedFormat,Scene,ShaderMaterial,Vector3,WebGLRenderTarget,type WebGLRenderer,
} from 'three'
import type { WalkPose } from '../map/footsteps'
import type { VehicleModel } from '../vehicle/garage'
import { atmospheres,type LightingPreset,type WeatherKind } from './atmosphere'

const span=55,pixels=1024,limit=1856
const frac=(n:number)=>n-Math.floor(n)
const cubic=(t:number)=>t*t*(3-2*t)

/** One monochrome moving field. Each instance is a section of a
 * projected silhouette with a bevel radius and height-dependent
 * penumbra. Max blending avoids black intersections between limbs.
 * No city geometry or main scene lights are drawn a second time. */
function receiver(chart:Vector3){
  const scene=new Scene(),camera=new Camera()
  const target=new WebGLRenderTarget(pixels,pixels,{
    format:RedFormat,depthBuffer:false,stencilBuffer:false,
    minFilter:LinearFilter,magFilter:LinearFilter,
  })
  target.texture.name='Rolling contact shadows'
  const g=new InstancedBufferGeometry()
  const a=new InstancedBufferAttribute(new Float32Array(limit*4),4).setUsage(DynamicDrawUsage)
  const b=new InstancedBufferAttribute(new Float32Array(limit*4),4).setUsage(DynamicDrawUsage)
  g.setAttribute('position',new Float32BufferAttribute([-1,-1,0,1,-1,0,-1,1,0,1,1,0],3))
  g.setIndex([0,1,2,2,1,3])
  g.setAttribute('ends',a)
  g.setAttribute('edge',b)
  const material=new ShaderMaterial({
    uniforms:{chart:{value:chart}},depthTest:false,depthWrite:false,toneMapped:false,side:DoubleSide,
    transparent:true,forceSinglePass:true,blending:CustomBlending,
    blendEquation:MaxEquation,blendSrc:OneFactor,blendDst:OneFactor,
    vertexShader:/*glsl*/`
      uniform vec3 chart;
      attribute vec4 ends,edge;
      varying vec2 pointAt,bounds;
      varying vec3 rim;
      void main(){
        vec2 delta=ends.zw-ends.xy;
        float len=length(delta);
        vec2 dir=len>.0001?delta/len:vec2(1.,0.);
        bounds=vec2(len*.5,edge.x);
        rim=edge.yzw;
        pointAt=position.xy*(bounds+edge.z);
        vec2 p=(ends.xy+ends.zw)*.5+mat2(dir,vec2(-dir.y,dir.x))*pointAt;
        gl_Position=vec4((p-chart.xy)*(chart.z*2.),0.,1.);
      }`,
    fragmentShader:/*glsl*/`
      varying vec2 pointAt,bounds;
      varying vec3 rim;
      void main(){
        vec2 q=abs(pointAt)-bounds+rim.x;
        float d=length(max(q,0.))+min(0.,max(q.x,q.y))-rim.x;
        float alpha=rim.z*(1.-smoothstep(-rim.y,rim.y,d));
        gl_FragColor=vec4(alpha,0.,0.,1.);
      }`,
  })
  const batch=new Mesh(g,material)
  batch.frustumCulled=false
  batch.name='Sun · moving silhouettes'
  scene.background=new Color(0)
  scene.add(batch)
  return {g,a,b,target,scene,camera,dispose(){
    scene.remove(batch)
    g.dispose();material.dispose();target.dispose()
  }}
}

export class TravellingShade{
  readonly chart={value:new Vector3()}
  readonly map:{value:WebGLRenderTarget['texture']|null}={value:null}
  private gpu?:ReturnType<typeof receiver>
  private count=0
  private dx=0
  private dz=0
  private alpha=0
  private wet=false
  private previousX=0
  private previousZ=0

  begin(x:number,z:number,preset:LightingPreset,weather:WeatherKind,sun?:Vector3){
    const gpu=this.gpu??=receiver(this.chart.value)
    this.map.value=gpu.target.texture
    const k=pixels/span
    this.chart.value.set(Math.round(x*k)/k,Math.round(z*k)/k,1/span)
    this.count=0
    const [sx,sy,sz]=atmospheres[preset].sunPosition
    const weight=preset==='dusk'?.586:preset==='day'?1:0
    this.dx=-(sun?sun.x/Math.max(.193,sun.y):sx/sy)*weight
    this.dz=-(sun?sun.z/Math.max(.193,sun.y):sz/sy)*weight
    this.wet=weather==='rain'
    this.alpha=weight?(preset==='day'?.51:.436)*(weather==='clear'?1:weather==='rain'?.46:.22):0
  }

  private visible(x:number,z:number){
    return Math.abs(x-this.chart.value.x)<30&&Math.abs(z-this.chart.value.y)<30
  }
  private imprint(x0:number,z0:number,x1:number,z1:number,r:number,round:number,soft:number,power:number) {
    if(!this.gpu||this.count>=limit||power<.002)return
    this.gpu.a.setXYZW(this.count,x0,z0,x1,z1)
    this.gpu.b.setXYZW(this.count++,r,round,soft,power)
  }
  /** Rounded segment in the projected limb, extended by its end caps. */
  private capsule(x:number,z:number,r:number,soft:number,weight:number){
    let dx=x-this.previousX,dz=z-this.previousZ
    const len=Math.hypot(dx,dz)
    if(len<.0001){dx=r;dz=0}
    else{dx*=r/len;dz*=r/len}
    this.imprint(this.previousX-dx,this.previousZ-dz,x+dx,z+dz,r,r,soft,weight)
    this.previousX=x;this.previousZ=z
  }

  /** Side, roof and wheel contact footprints for the moving fleet. Each
   * section is projected at its own height, preserving the low nose of
   * the sports cars and the overhang of the taller van. */
  vehicle(x:number,z:number,heading:number,scale=1,model?:number|VehicleModel) {
    if(!this.visible(x,z)||scale<.071)return
    const hero=typeof model==='string'
    const tx=Math.sin(heading)*scale,tz=-Math.cos(heading)*scale
    if(model==='f6'){
      // Leave slivers of daylight between the narrow tub, the four
      // freestanding tyres and both wings, including on the rival cars.
      const part=(l:number,r:number,w:number,h:number,k:number,power=this.alpha)=>{
        const a=x+tz*k+this.dx*h*scale,b=z-tx*k+this.dz*h*scale
        this.imprint(a+tx*l,b+tz*l,a+tx*r,b+tz*r,w*scale,
          Math.min(w,.129)*scale,.086+h*.105,power)
      }
      part(-1.052,.774,.76,0,0,.61*scale)
      part(-1.966,1.794,.245,.244,0)
      part(-1.157,.783,.841,.186,0)
      part(-.656,.568,.727,.492,0)
      part(-1.326,.373,.281,.739,0)
      part(-1.106,.136,.169,1.103,0)
      part(-2.199,-1.771,.587,.992,0)
      part(1.899,2.272,.968,.169,0)
      for(const sign of [-1,1])for(const axle of [1.39,-1.371]){
        const k=(axle>0?.834:.851)*sign
        part(axle-.226,axle+.226,.164,0,k,.732*scale)
        for(const h of [.183,.411,.604])part(axle-.315,axle+.315,axle>0?.151:.174,h,k)
      }
      return
    }
    const van=model===4,wagon=model===1,small=model===2
    const half=hero?2.197:small?1.834:van||wagon?2.327:2.092
    const width=hero?.951:van?.976:.878
    const top=hero?1.243:van?2.286:wagon?1.695:1.475
    if(!hero){
      // High-frequency contact under the floor pan plus a soft apron.
      this.imprint(x-tx*half,z-tz*half,x+tx*half,z+tz*half,
        width*scale,.31*scale,.54,.689*scale)
      this.imprint(x-tx*(half-.27),z-tz*(half-.27),x+tx*(half-.27),z+tz*(half-.27),
        width*scale,.18*scale,.195,.696*scale)
    }
    if(this.alpha<.002)return
    const skirt=hero?.72:van?1.21:.871
    // Four layers between tyre and belt line prevent a detached shadow
    // from appearing under a car in oblique, late afternoon light.
    const strips=Math.ceil(skirt*Math.hypot(this.dx,this.dz)/.34)+1
    for(let i=0;i<strips;i++){
      const h=(.16+skirt*i/strips)*scale
      const a=x+this.dx*h,b=z+this.dz*h
      this.imprint(a-tx*half,b-tz*half,a+tx*half,b+tz*half,width*scale,.209*scale,.072+h*.078,this.alpha)
    }
    const back=van?half-.06:wagon?half-.39:1.17
    const front=van?1.383:.614
    for(const f of [.32,.64,1]){
      const dy=(skirt+(top-skirt)*f)*scale
      const a=x+this.dx*dy,b=z+this.dz*dy
      const tail=half+(back-half)*f,bow=half+(front-half)*f
      this.imprint(a-tx*tail,b-tz*tail,a+tx*bow,b+tz*bow,
        (width-.169*f)*scale,.188*scale,.1+dy*.081,this.alpha)
    }
    for(const sign of [-1,1]){
      const a=x+.856*tz*sign,b=z-.856*tx*sign
      const h=half*.622
      for(const dir of [-1,1]){
        const k=h*dir
        this.imprint(a+tx*(k-.241),b+tz*(k-.241),a+tx*(k+.241),b+tz*(k+.241),
          .167*scale,.089*scale,.103,.692*scale)
      }
    }
  }

  /** Same gait clock, stride length and handedness as the animated
   * vertex skin. The sole is darkest at contact, never halfway through
   * the swing. Broad, short footprints remain on overcast nights. */
  person(person:WalkPose,seed:number,ox:number,oz:number,scale:number) {
    const x=ox+person.x*scale,z=oz+person.z*scale
    if(!this.visible(x,z))return
    const y=.914+.143*frac(seed*51.777)
    const step=1.188+.096*frac(seed*8.755)
    const stride=person.metres/(step*y)+seed
    const effort=person.gait,dx=this.dx*y,dz=this.dz*y
    const sx=Math.sin(person.yaw)*scale*y,sz=Math.cos(person.yaw)*scale*y
    const alpha=this.alpha
    for(let i=0;i<=1;i++){
      const s=1-i*2
      const phase=frac(stride+.5*i)
      const swing=Math.max(0,phase*2-1)
      const along=s*.044*(1-effort)+step*(.25-Math.min(.5,phase)+.5*cubic(swing))*effort
      const lift=Math.sin(swing*Math.PI)*effort
      const ax=x+sz*s*.091,az=z-sx*s*.091
      const footX=ax+along*sx,footZ=az+along*sz
      this.imprint(footX-sx*.104,footZ-sz*.104,footX+sx*.219,footZ+sz*.219,
        .089,.083,.098+.09*lift,.69-.43*lift)
      if(alpha<=.002)continue
      this.previousX=footX;this.previousZ=footZ
      const knee=along*.5+.058+lift*.092
      this.capsule(ax+sx*knee+dx*.47,az+sz*knee+dz*.47,.079,.073,alpha)
      this.capsule(ax+dx*.91,az+dz*.91,.095,.089,alpha)
    }
    if(alpha<=.002)return
    this.previousX=x+dx*.82;this.previousZ=z+dz*.82
    this.capsule(x+dx*1.33,z+dz*1.33,.218,.12,alpha)
    this.capsule(x+dx*1.68,z+dz*1.68,.13,.131,alpha)
    if(this.wet){
      this.imprint(x+dx*2-.524,z+dz*2,x+dx*2+.524,z+dz*2,.524,.522,.21,alpha)
    }
  }

  render(renderer:WebGLRenderer) {
    const gpu=this.gpu
    if(!gpu||!this.count){this.chart.value.z=0;return}
    for(const attr of [gpu.a,gpu.b]){
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,this.count*4)
      attr.needsUpdate=true
    }
    gpu.g.instanceCount=this.count
    const saved=renderer.getRenderTarget(),auto=renderer.autoClear,dirty=renderer.shadowMap.needsUpdate
    try{
      renderer.autoClear=true
      renderer.shadowMap.needsUpdate=false
      renderer.setRenderTarget(gpu.target)
      renderer.render(gpu.scene,gpu.camera)
    }finally{
      renderer.setRenderTarget(saved)
      renderer.shadowMap.needsUpdate=dirty
      renderer.autoClear=auto
    }
  }

  dispose(){
    this.chart.value.z=0
    this.map.value=null
    this.gpu?.dispose();this.gpu=undefined
    this.count=0
  }
}
