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

/** A one-row polar depth panorama of the street at the player's position.
 * Each angular sample stores range, roof height, distance along the real
 * facade and an appearance seed. Static blocks only refresh after moving
 * 1.5 m. This map stays available during high-speed travel and while
 * the slow colour probe is between complete exposures. */
export class CityStrip {
  readonly mirror=new CoachMirror()
  private readonly data = new Float32Array(STEPS*4)
  readonly texture = new DataTexture(this.data,STEPS,1,RGBAFormat,FloatType)
  private readonly origin = new Vector2()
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

  update(active:boolean, car:Vector3, revision:number, cells:Iterable<Cell>) {
    if (!active) { this.enabled.value = false; return }
    if (this.enabled.value && this.revision===revision &&
        (this.origin.x-car.x)**2+(this.origin.y-car.z)**2<2.25) return
    this.enabled.value = true
    this.revision = revision
    this.origin.set(car.x,car.z)
    this.data.fill(0)
    for (const {root,data} of cells) {
      const rings = data?.plan
      if (!root || !rings) continue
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
    this.texture.needsUpdate=true
  }

  apply(shader: WebGLProgramParametersWithUniforms) {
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
        uniform samplerCube uCoatLocal;
        uniform float uCoatMix;
        uniform vec3 uCoatOrigin;
        uniform sampler2D uCityDepth;
        uniform vec2 uSurveyPosition;
        vec4 wallAt(vec2 v) {
          return texture2D(uCityDepth,vec2(atan(v.y,v.x)*.159154943+.5/${STEPS}.0,.5));
        }`)
      .replace('#include <opaque_fragment>', `
        vec3 relative=vPaintWorld-uCoatOrigin;
        vec3 surfaceRay=world;
        if (uReflectCity && world.y > .015) {
          vec2 dir = world.xz/max(.001,length(world.xz));
          vec2 rel = vPaintWorld.xz-uSurveyPosition;
          vec4 guess = wallAt(dir);
          // The bonnet and rear glass see the same wall from different
          // positions. One parallax step keeps the two images aligned.
          vec4 hit = wallAt(rel+dir*max(1.,guess.x-dot(rel,dir)));
          float dist = max(0.,hit.x-dot(rel,dir));
          float y = vPaintWorld.y+dist*world.y/max(.001,length(world.xz));
          float mask = smoothstep(1.,4.,dist)*(1.-smoothstep(61.,92.,dist)) *
                       (1.-smoothstep(hit.y-.75,hit.y+.75,y))*smoothstep(.02,.12,world.y);
          vec2 grid = vec2(hit.z*.38,(y-1.1)*.285);
          vec2 uv = fract(grid);
          vec2 aa = min(vec2(.5),fwidth(grid)*.55+vec2(.05,.06));
          vec2 opening = smoothstep(vec2(.03),.07+aa,uv)*(1.-smoothstep(.69-aa,.84+aa,uv));
          float bay = fract(sin(dot(floor(grid)+hit.w,vec2(29.97,57.23)))*411.7);
          float pattern = opening.x*opening.y;
          float windowLight = pattern*smoothstep(.55,.83,bay);
          float unlit = mix(.032,.18,1.-uCarNight);
          vec3 wall = vec3(.61,.77,.96)*unlit*(1.-pattern*.63);
          vec3 room = mix(vec3(1.,.61,.32),vec3(.56,.84,1.),step(.8,bay));
          wall += room*(.10+1.22*uCarNight)*windowLight;
          wall += room*stripLight(y,3.2,.52)*(.32+.65*uCarNight);
          float resolve = 1.-smoothstep(.56,2.,max(fwidth(grid.x),fwidth(grid.y)));
          float cover = mask*(.35+.65*resolve);
          if (uCoatMix>.0) {
            vec4 f=wallAt(dir);
            float path=max(1.5,(f.x-dot(relative.xz,dir))/max(.001,length(world.xz)));
            float planeY=vPaintWorld.y+path*world.y;
            float hitWall=step(1.,f.x)*(1.-smoothstep(f.y-.3,f.y+.5,planeY));
            surfaceRay=world+relative*(hitWall/path);
            cover*=1.-uCoatMix;
          }
          outgoingLight *= 1.-(.15+.33*vGlass)*cover;
          outgoingLight += wall*(fresnel+.067*vGlass)*cover;
        }
        if(uCoatMix>.0) {
          // Match the lower hemisphere to the road plane. Integrate the
          // reflected city with a wider lobe on paint than polished glass.
          if(world.y<-.08) {
            float path=max(.65,(vPaintWorld.y-uCoatOrigin.y+.982)/(-world.y));
            surfaceRay=world+relative*(smoothstep(.08,.33,-world.y)/path);
          }
          vec3 coatRadiance=textureCube(uCoatLocal,surfaceRay,mix(.62,-.29,vGlass)).rgb;
          float peak=max3(coatRadiance);
          if(peak>3.)coatRadiance*=(3.+2.*(1.-exp(-.5*(peak-3.))))/peak;
          float coverage=smoothstep(.178,.51,vPanel.y)*uCoatMix;
          float glint=clamp((.049+fresnel*1.14+vGlass*.203)*(.91+.63*uCarNight),.06,.89);
          outgoingLight*=1.-coverage*mix(.157,.559,vGlass);
          outgoingLight+=coverage*glint*coatRadiance;
        }
        #include <opaque_fragment>`)
  }

  dispose() { this.mirror.dispose();this.texture.dispose() }
}
