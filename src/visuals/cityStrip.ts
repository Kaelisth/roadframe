import {
  DataTexture, FloatType, RepeatWrapping, RGBAFormat, Vector2,
  type Group, type Vector3, type WebGLProgramParametersWithUniforms,
} from 'three'
import { CoachMirror } from './coachMirror'
import type { TileData } from '../map/types'

const STEPS = 512
const STEP = 2*Math.PI/STEPS
const MAX_RANGE = 92
const directions = Array.from({length:STEPS},(_,i)=>[Math.cos(i*STEP),Math.sin(i*STEP)])
type Cell = { root?: Group; data?: TileData }

/** Two consecutive surveys share one 16 KiB texture. Each sample stores
 * range, height, facade distance and seed. Reproject both from the moving
 * body, then blend their *radiance*, never depths through a street gap. */
export class CityStrip {
  readonly mirror=new CoachMirror()
  private readonly data = new Float32Array(STEPS*8)
  readonly texture = new DataTexture(this.data,STEPS,2,RGBAFormat,FloatType)
  private readonly origin = new Vector2()
  private readonly previous=new Vector2()
  private readonly baseline={value:0}
  private readonly motion={value:0}
  private readonly balance={value:1}
  private elapsed=1
  private readonly enabled = {value:false}
  private revision = -1

  constructor() {
    this.texture.name = 'Local facade reflections'
    this.texture.wrapS = RepeatWrapping
    this.texture.needsUpdate = true
  }

  private edge(ax:number,az:number,bx:number,bz:number,height:number,seed:number) {
    if (Math.min(ax,bx)>MAX_RANGE || Math.max(ax,bx)<-MAX_RANGE ||
        Math.min(az,bz)>MAX_RANGE || Math.max(az,bz)<-MAX_RANGE) return
    const a = Math.atan2(az,ax)/STEP, b = Math.atan2(bz,bx)/STEP
    const end = b + Math.round((a-b)/STEPS)*STEPS
    const first = Math.ceil(Math.min(a,end)), last = Math.floor(Math.max(a,end))
    const x=bx-ax,z=bz-az, area=ax*z-az*x
    const length=Math.sqrt(x*x+z*z)
    for (let j=first;j<=last;j++) {
      const column=(j+STEPS)%STEPS, i=4*column
      const [dx,dz] = directions[column]
      const det = dx*z-dz*x
      if (Math.abs(det)<1e-6) continue
      const depth=area/det
      if (depth<1.7 || depth>=MAX_RANGE || this.data[i]>0 && this.data[i]<=depth) continue
      this.data[i]=depth
      this.data[i+1]=height
      this.data[i+2]=length*(ax*dz-az*dx)/det
      this.data[i+3]=seed
    }
  }

  private clearSurvey(){
    if(!this.enabled.value)return
    this.enabled.value=false
    this.data.fill(0)
    this.balance.value=this.elapsed=1
    this.texture.needsUpdate=true
  }

  reset(){
    this.clearSurvey()
    this.mirror.invalidate()
  }

  shift(dx:number,dz:number) {
    this.origin.x+=dx; this.origin.y+=dz
    this.previous.x+=dx; this.previous.y+=dz
  }

  update(active:boolean, car:Vector3, revision:number, cells:Iterable<Cell>, speed=0, dt=1/60, datum=0) {
    this.motion.value=Math.abs(speed)
    this.baseline.value=datum
    if (!active) { this.clearSurvey(); return }
    const d2=(this.origin.x-car.x)**2+(this.origin.y-car.z)**2
    // Loading another block at a tile seam can change the road revision
    // without changing cities. Cross-fade that update just like motion.
    const continuing=this.enabled.value && d2<16**2
    // Keep even a motorway survey for at least three 30 Hz frames. Delay
    // its successor until the previous row cannot contribute any longer.
    this.elapsed=Math.min(1,this.elapsed+Math.max(0,dt)*10)
    this.balance.value=this.elapsed*this.elapsed*(3-2*this.elapsed)
    if (continuing && this.revision===revision && (this.elapsed<.99999||d2<1.5**2))return
    if(continuing && this.elapsed<.99999){
      // Leave a pending blend alone while at least one tile is resident.
      // A full detach must remove both measurements immediately.
      for(const cell of cells)if(cell.root&&cell.data)return
      this.reset()
      return
    }
    if(continuing){
      this.data.copyWithin(STEPS*4,0,STEPS*4)
      this.previous.copy(this.origin)
      this.elapsed=this.balance.value=0
    } else {
      this.data.fill(0,STEPS*4)
      this.previous.set(car.x,car.z)
      this.elapsed=this.balance.value=1
    }
    this.enabled.value = true
    this.revision = revision
    this.origin.set(car.x,car.z)
    this.data.fill(0,0,STEPS*4)
    let resident=false
    for (const {root,data} of cells) {
      if(!root||!data)continue
      resident=true
      const rings=data.plan
      if(!rings)continue
      const step=root.scale.x/8
      const x=root.position.x-car.x,z=root.position.z-car.z
      if (x>MAX_RANGE || z>MAX_RANGE) continue
      for (let i=0;i<rings.length;) {
        const count=Math.abs(rings[i++]), height=rings[i++], end=i+count*2
        if (height>=3) {
          let ax=x+rings[end-2]*step, az=z+rings[end-1]*step
          const seed=(rings[i]*103 + rings[i+1]*211)&255
          for(let k=i;k<end;k+=2) {
            const bx=x+rings[k]*step, bz=z+rings[k+1]*step
            this.edge(ax,az,bx,bz,height,seed)
            ax=bx
            az=bz
          }
        }
        i=end
      }
    }
    if(!resident)this.reset()
    else this.texture.needsUpdate=true
  }

  apply(shader: WebGLProgramParametersWithUniforms) {
    shader.uniforms.uCoatPrevious=this.mirror.previous
    shader.uniforms.uCoatThen={value:this.mirror.previousEye}
    shader.uniforms.uCoatBlend=this.mirror.transition
    shader.uniforms.uStreetSpeed=this.motion
    shader.uniforms.uSurveyDatum=this.baseline
    shader.uniforms.uPreviousSurvey={value:this.previous}
    shader.uniforms.uSurveyBalance=this.balance
    shader.uniforms.uCoatLocal=this.mirror.texture
    shader.uniforms.uCoatOrigin={value:this.mirror.eye}
    shader.uniforms.uCoatMix=this.mirror.mix
    shader.uniforms.uCityDepth = {value:this.texture}
    shader.uniforms.uSurveyPosition = {value:this.origin}
    shader.uniforms.uReflectCity = this.enabled
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPaintWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaintWorld=(modelMatrix*vec4(position,1.)).xyz;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPaintWorld;
        uniform bool uReflectCity;
        uniform samplerCube uCoatLocal, uCoatPrevious;
        uniform float uCoatMix, uCoatBlend, uStreetSpeed, uSurveyDatum, uSurveyBalance;
        uniform vec3 uCoatOrigin, uCoatThen;
        uniform sampler2D uCityDepth;
        uniform vec2 uSurveyPosition, uPreviousSurvey;

        vec4 wallAt(vec2 v,int row) {
          float f=atan(v.y,v.x)*(${STEPS}.*.159154943);
          int i=int(floor(f))+${STEPS};
          vec4 a=texelFetch(uCityDepth,ivec2(i%${STEPS},row),0);
          vec4 b=texelFetch(uCityDepth,ivec2((i+1)%${STEPS},row),0);
          // Only interpolate positions on the same wall. Otherwise a
          // distant building would be stretched across a near silhouette.
          bool continuous=a.w==b.w && abs(a.x-b.x)<1.6 && abs(a.z-b.z)<2.;
          return mix(a,b,continuous?fract(f):step(.5,fract(f)));
        }

        vec4 streetImage(vec3 ray,vec2 at,int row,float night,float footprint) {
          float width=max(.001,length(ray.xz));
          vec2 dir=ray.xz/width, rel=vPaintWorld.xz-at;
          vec4 guess=wallAt(dir,row);
          vec2 axis=dir*max(2.,guess.x-dot(rel,dir))+rel;
          vec4 hit=wallAt(axis+dir*.0001,row);
          float dist=max(0.,hit.x-dot(rel,dir));
          float y=vPaintWorld.y-uSurveyDatum+dist*ray.y/width;
          float detail=1.-smoothstep(1.5,32.,uStreetSpeed);
          // Ray-cone footprint + shutter travel, in metres. Derivatives
          // of the raw hit ID / stepped depths would flicker at corners.
          float cone=clamp(.48*footprint*dist/width+.017*uStreetSpeed,.03,3.5);
          float mask=smoothstep(1.,4.,dist)*(1.-smoothstep(61.,92.,dist))*
            (1.-smoothstep(hit.y-1.-cone,hit.y+1.+cone,y))*smoothstep(.018,.15,ray.y);
          vec2 grid=vec2(hit.z*.38,(y-1.1)*.285);
          vec2 edge=min(fract(grid),1.-fract(grid));
          vec2 aa=vec2(.06)+min(vec2(.34),cone*vec2(.38,.285));
          vec2 clearPane=smoothstep(.133-aa,.133+aa,edge);
          float bay=fract(sin(dot(floor(grid)+hit.w,vec2(29.97,57.23)))*411.7);
          float pane=clearPane.x*clearPane.y;
          // Band-limit the repetitive window pattern to its mean at
          // distance. Avoid changing colour outside the illuminated pane.
          float sharp=(1.-smoothstep(.28,1.26,cone))*(.19+.81*detail);
          float ink=mix(.54,pane,sharp);
          vec3 wall=vec3(.61,.77,.96)*mix(.18,.032,night)*(1.-ink*.56);
          vec3 warm=vec3(1.,.65,.39),cool=vec3(.56,.84,1.);
          vec3 lit=mix(warm,cool,step(.8,bay))*pane*smoothstep(.55,.83,bay);
          wall+=mix(vec3(.13,.12,.12),lit,sharp)*(.078+.84*night);
          float sill=(y-3.2)/(.72+.5*cone);
          wall+=vec3(.99,.81,.67)*exp2(-sill*sill)*(.17+.42*night)/(1.+cone);
          return vec4(wall,1.)*mask;
        }

        vec3 localImage(samplerCube tex,vec3 origin,vec3 world,float lod) {
          vec3 rel=vPaintWorld-origin;
          // Finite, continuous parallax. Never use a newer facade survey
          // to bend an older cubemap at a rapidly moving silhouette.
          float reach=mix(26.,15.,1.-smoothstep(.06,.82,world.y));
          float road=max(.65,(rel.y+.982)/max(.001,-world.y));
          vec3 ray=world+rel*mix(1./reach,1./road,smoothstep(.06,.35,-world.y));
          return textureLod(tex,ray,lod).rgb;
        }`)
      .replace('#include <opaque_fragment>', `
        float cone=max(length(dFdx(world)),length(dFdy(world)));
        if (uReflectCity && world.y>.018 && world.y<.99997 && uCoatMix<1.) {
          vec4 wall=streetImage(world,uSurveyPosition,0,uCarNight,cone);
          if(uSurveyBalance<1.)
            wall=mix(streetImage(world,uPreviousSurvey,1,uCarNight,cone),wall,uSurveyBalance);
          wall*=1.-uCoatMix;
          outgoingLight*=1.-(.15+.33*vGlass)*wall.a;
          outgoingLight+=wall.rgb*(fresnel+.067*vGlass);
        }
        if(uCoatMix>.0) {
          float lod=clamp(log2(max(1.,cone*73.))+.28,mix(1.08,.74,vGlass),4.);
          vec3 coatRadiance=localImage(uCoatLocal,uCoatOrigin,world,lod);
          if(uCoatBlend<1.)
            coatRadiance=mix(localImage(uCoatPrevious,uCoatThen,world,lod),coatRadiance,uCoatBlend);
          float peak=max3(coatRadiance);
          if(peak>2.6)coatRadiance*=(2.6+1.7*(1.-exp(-.588*(peak-2.6))))/peak;
          float coverage=smoothstep(.178,.51,vPanel.y)*uCoatMix;
          float glint=clamp((.049+fresnel*1.14+vGlass*.203)*(.91+.63*uCarNight),.06,.89);
          outgoingLight*=1.-coverage*mix(.157,.559,vGlass);
          outgoingLight+=coverage*glint*coatRadiance;
        }
        #include <opaque_fragment>`)
  }

  dispose() { this.mirror.dispose();this.texture.dispose() }
}
