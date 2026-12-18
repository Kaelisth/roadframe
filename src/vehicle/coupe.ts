import {
  BufferAttribute, type BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, Object3D, ShaderChunk, SpotLight, Vector3,
} from 'three'
import { alloyColor, original, wraps, type Decoration, type Rim } from './options'
import {sidewall,lettering} from './sidewall'
import { vinyl,works } from './livery'
import { frontAxle,rearAxle,frontTrack,rearTrack,frontWidth,rearWidth,stopLight } from './singleSeater'
import { models, type VehicleModel } from './garage'
import { AirBrake,wingShader } from './airBrake'
import { vxTail } from './veloce'
import { merge } from '../visuals/shapes'
import { CityStrip } from '../visuals/cityStrip'
import { AXLES, makeBodywork, tailStrip, wheelGeometry, WHEEL_RADIUS } from './coachwork'
export { WHEEL_RADIUS } from './coachwork'

export const finishes = {
  ember: '#ff590f', alpine: '#c4d3df', riviera: '#00a5ad', garnet: '#b61936', graphite: '#434d5d',
  iris:'#7957e3',jade:'#047b58',aurum:'#e9912b',flare:'#bb1b46',cobalt:'#1546d7',aurora:'#06595e',
}
export type Finish = keyof typeof finishes

/** Materials sharing a lighting model can share a draw. Keep the original
 * independent normals at panel edges. Each triangle has one finish throughout. */
function panels(...parts: BufferGeometry[]) {
  parts.forEach((part,i) => {
    const ids = new Uint8Array(part.getAttribute('position').count).fill(i)
    const marks=part.userData.marks as [number,number][]|undefined
    const tag=new Uint8Array(ids.length)
    if(marks)for(let j=0;j<marks.length;j++)tag.fill(marks[j][1],marks[j][0],marks[j+1]?.[0])
    part.setAttribute('panelId',new BufferAttribute(tag,1))
    part.setAttribute('surfaceId',new BufferAttribute(ids,1))
  })
  return merge(parts)
}

// In motion the clear coat integrates a slightly wider cone of incident
// light. The shader never derives reflected radiance from wheel rotation.
const driverClip=`#include <project_vertex>
  if(uSeat && panelId>=7.)gl_Position=vec4(2.,2.,2.,1.);
`
function lacquer(strip: CityStrip, night: {value:number}, style:{value:number},pearl:{value:Color},wrap:{value:number},studio:boolean,stencil:typeof sidewall,seat:{value:boolean},wing:AirBrake) {
  const material = new MeshPhysicalMaterial({
    side: DoubleSide, vertexColors: true, color: finishes.ember,
    metalness: .53, roughness: .25,
    clearcoat: 1, clearcoatRoughness: .104,
  })
  // The opaque body panels precede the glazing within this indexed draw.
  // The driver, wheel, seats and carbon trim have already filled the depth
  // buffer; blend the glass over them without a separate transparency pass.
  material.transparent=true
  material.forceSinglePass=true
  material.depthWrite=true
  material.name = 'Pearlescent enamel and smoked glass'
  material.onBeforeCompile = shader => {
    shader.uniforms.uAirfoil=wing.uniform
    shader.uniforms.uSeat=seat
    shader.uniforms.uStencil={value:stencil()}
    shader.uniforms.uPearl=pearl
    shader.uniforms.uWrap=wrap
    shader.uniforms.uStudio={value:studio?1:0}
    shader.uniforms.uCarStyle=style
    shader.uniforms.uCarNight = night
    shader.uniforms.uGlazing = { value: new Color(0x1c2b38) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float surfaceId, panelId; uniform bool uSeat;\nvarying float vGlass; varying float vRegion;\nvarying vec3 vPanel;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPanel = position; vGlass=surfaceId; vRegion=panelId;')
      .replace('#include <project_vertex>',driverClip)
    shader.vertexShader=wingShader(shader.vertexShader)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPanel;
        varying float vGlass, vRegion;
        uniform float uCarNight, uCarStyle, uWrap, uStudio;
        uniform vec3 uGlazing, uPearl;
        uniform sampler2D uStencil;
        float stencil(vec2 uv,float from,float to){
          vec2 st=uv+.5;
          vec2 p=vec2(mix(from,to,st.x)/2048.,st.y);
          vec2 w=smoothstep(vec2(0.),vec2(.024),.5-abs(uv));
          return texture2D(uStencil,p).b*w.x*w.y*(1.-smoothstep(.17,.85,fwidth(uv.y)));
        }
        float stripLight(float a, float centre, float spread) {
          float d = (a - centre) / spread;
          return exp2(-d*d);
        }`)
      .replace('#include <color_fragment>', `
        // Angle-dependent interference layer. Preserve dark trim and the
        // original GT/R stripes by applying it before the livery.
        if (uPearl.g>0. && vGlass<.5) {
          float angle=abs(dot(normalize(vNormal),normalize(vViewPosition)));
          float hue=.84*(1.-smoothstep(.05,.90,angle));
          diffuseColor.rgb=mix(diffuseColor.rgb,uPearl,hue);
        }
        ${vinyl}
        ${works}
        if(uWrap<.5 && uCarStyle>3.5 && uCarStyle<4.5 && vGlass<.5){
          // The two diagonals run over the actual wing boxes. Use
          // derivative-aware edges at both chase and diorama distances.
          vec3 marine=vec3(.009,.040,.117),blaze=vec3(.910,.063,.019);
          vec3 snow=vec3(.866,.914,.9),mint=vec3(.046,.667,.638);
          float top=1.-smoothstep(.69,.89,abs(vPanel.x));
          float strake=vPanel.z-.97*vPanel.y+.094*vPanel.x+.056;
          float track=abs(vPanel.x+.07*vPanel.z)-.092;
          bool bonnet=vPanel.z< -1.03 && vPanel.y>.724 && top>.76;
          float d=vPanel.y>1.31&&top>.7?track:bonnet?abs(vPanel.x)-.08:strake;
          float aa=max(.003,min(.044,fwidth(d)*.63));
          float band=1.-smoothstep(.110-aa,.110+aa,abs(d));
          float red=1.-smoothstep(.036-aa,.036+aa,abs(d-.158));
          float teal=1.-smoothstep(.043-aa,.043+aa,abs(d+.162));
          float back=1.-smoothstep(.227-aa,.227+aa,abs(d));
          if(vPanel.z < -1.75 && vPanel.y<.42 || vPanel.y<.245)
            diffuseColor.rgb=mix(diffuseColor.rgb,marine,.75);
          diffuseColor.rgb=mix(diffuseColor.rgb,snow,back);
          diffuseColor.rgb=mix(diffuseColor.rgb,marine,band);
          diffuseColor.rgb=mix(diffuseColor.rgb,blaze,red);
          diffuseColor.rgb=mix(diffuseColor.rgb,mint,teal);
        }
        if(uWrap<.5 && uCarStyle>2.5 && uCarStyle<3.5 && vGlass<.5){
          float w=max(.002,fwidth(vPanel.x));
          vec3 black=vec3(.009,.013,.018);
          vec3 cream=vec3(.79,.69,.49);
          // The 1970s coachline wraps over the cowl, roof and deck.
          if(vPanel.y>.746 && abs(vPanel.x)<.51){
            float t=abs(abs(vPanel.x)-.142);
            float racing=1.-smoothstep(.103-w,.103+w,t);
            float pin=1.-smoothstep(.005,.007+w,abs(t-.123));
            diffuseColor.rgb=mix(diffuseColor.rgb,black,racing);
            diffuseColor.rgb=mix(diffuseColor.rgb,cream,pin);
          }
          if(abs(vPanel.x)>.749&&abs(vPanel.z)<1.288){
            float sk=abs(vPanel.y-.324-.034*vPanel.z);
            diffuseColor.rgb=mix(diffuseColor.rgb,black,1.-smoothstep(.067,.074+w,sk));
            diffuseColor.rgb=mix(diffuseColor.rgb,cream,1.-smoothstep(.006,.008+w,abs(sk-.087)));
          }
        }
        if (uWrap<.5 && uCarStyle>.5 && uCarStyle<1.5 && vGlass<.5) {
          float stripe=abs(vPanel.x+.224);
          float belt=abs(vPanel.z+vPanel.y*.69-.39);
          float fade=max(.002,fwidth(stripe));
          vec3 chartreuse=vec3(.71,.85,.056);
          if (vPanel.y>.61) {
            float panelMask=1.-smoothstep(.107-fade,.107+fade,stripe);
            float edgeMask=1.-smoothstep(.008,.014+fade,abs(stripe-.138));
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.012,.016,.021),panelMask);
            diffuseColor.rgb=mix(diffuseColor.rgb,chartreuse,edgeMask);
          }
          if (abs(vPanel.x)>.855) {
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.011,.015,.022),1.-smoothstep(.122,.128,belt));
            diffuseColor.rgb=mix(diffuseColor.rgb,chartreuse,1.-smoothstep(.009,.017,abs(belt-.15)));
          }
        }
        diffuseColor.rgb = mix(diffuseColor.rgb,uGlazing,vGlass);
        #include <color_fragment>`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness,.135,vGlass)+.04*smoothstep(2.,42.,uStreetSpeed);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = mix(metalness,.24,vGlass);')
      .replace('#include <lights_physical_fragment>', ShaderChunk.lights_physical_fragment
        .replace('= clearcoatRoughness;', `= mix(clearcoatRoughness,.045,vGlass);
          // The inspection studio has a stationary camera and broad lights.
          // In the street, integrate a finite disk as the body moves.
          material.clearcoatRoughness=max(material.clearcoatRoughness,
            (1.-uStudio)*(mix(.126,.102,vGlass)+.058*smoothstep(2.,44.,uStreetSpeed)));`))
      .replace('#include <opaque_fragment>', `
        vec3 ray = normalize(vViewPosition);
        vec3 world = inverseTransformDirection(reflect(-ray, normal), viewMatrix);
        float grazing = 1. - saturate(dot(normal,ray));
        float fresnel = .065 + .42 * pow(grazing,3.) + vGlass*.046;
        vec2 pano = vec2(atan(world.z, world.x)*.15915494+.5, world.y);
        float phi = pano.x*6.283185;
        float offset = vPanel.z*.034 + .052*sin(phi*4.) + .015*vPanel.x;
        float h = pano.y + offset;
        // Broad, stationary sky lobes. Fine windows below come only from
        // actual walls, so the effect disappears naturally in open country.
        float blur=.032*smoothstep(2.,40.,uStreetSpeed);
        float canopy = stripLight(h,.32+.12*cos(phi*3.),.096+blur);
        float rim = stripLight(h,.18,.064+blur)*(.68+.32*sin(phi*5.));
        float overhead = stripLight(world.y,.81+.08*cos(phi*2.),.074+blur);
        vec3 streak = vec3(.48,.76,1.)*(.82*canopy+.38*overhead)
                    + vec3(1.,.64,.32)*rim*.91;
        outgoingLight += streak*fresnel*(.45+.51*uCarNight)*(1.-.9*uCoatMix)*(1.-uStudio);
        outgoingLight += diffuseColor.rgb*(1.-vGlass)*(.19+.23*max(0.,-world.y))*uCarNight;
        outgoingLight *= mix(.56,1.,smoothstep(.16,.63,vPanel.y));
        // Rear demister in glass space. Analytic coverage survives pixel-size
        // changes at grazing angles without subpixel geometry crossing the pane.
        if (vGlass > .5 && vPanel.z > (uCarStyle>3.5?1.33:.66) && vPanel.z < (uCarStyle>3.5?1.94:1.64) && abs(vPanel.x) < (uCarStyle>3.5?.72:.59)) {
          float wire = (vPanel.z-.69)/.102;
          float d = abs(fract(wire+.5)-.5);
          float w = max(.006,fwidth(wire)*.5);
          float coverage = (1.-smoothstep(.013-w,.013+w,d))*min(1.,.026/w);
          outgoingLight = mix(outgoingLight,vec3(.050,.049,.041),coverage*.58);
        }
        if (vGlass>.5) {
          float smoked=mix(.48,.79,grazing);
          // Slightly blue laminated glass and the long grazing reflections
          // of overhead diffusers. Keep the actual occupants visible beneath.
          float wave=.034*vPanel.x-.073*vPanel.z+.048*sin(phi*3.);
          float value=world.y+wave;
          float roofline=smoothstep(.13,.75,value);
          float strip=stripLight(value,.64,.074)+.28*stripLight(value,.756,.017);
          float outer=1.-smoothstep(.027,.048,abs(value-.187));
          vec3 cool=vec3(.61,.79,1.);
          outgoingLight+=cool*((.015+.061*roofline)+(.17*strip+.063*outer)*uStudio)
            *(1.-.68*uCarNight);
          diffuseColor.a=uCarStyle>2.5?mix(.38,.726,grazing):uCarStyle>1.5?mix(.23,.62,grazing):smoked;
          diffuseColor.a=mix(diffuseColor.a,.82,uStudio*.348);
        }
        // Finite sun disk. Subpixel clear-coat highlights at a glancing
        // angle should retain their shape instead of flooding bloom.
        float hotSpot=max3(outgoingLight);
        if(hotSpot>1.94)outgoingLight*=(1.94+3.2*(1.-exp(-(hotSpot-1.94)*.3125)))/hotSpot;
        #include <opaque_fragment>`)
    strip.apply(shader)
  }
  return material
}

// The rims, carbon trim and both light groups share a second indexed mesh.
// LED pixels use their unlit, linear HDR colour before the common fog/output path.
function details(head: Color, tail: Color, style:{value:number},seat:{value:boolean},wing:AirBrake) {
  const material = new MeshStandardMaterial({side:DoubleSide,vertexColors:true,roughness:.38,metalness:.28})
  material.name = 'Carbon, alloy and LED optics'
  material.onBeforeCompile = shader => {
    shader.uniforms.uAirfoil=wing.uniform
    shader.uniforms.uSeat=seat
    shader.uniforms.uHead = {value:head}
    shader.uniforms.uTail = {value:tail}
    shader.uniforms.uSeries = style
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float surfaceId, panelId; uniform bool uSeat;\nvarying float vPart; varying vec3 vFit;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = surfaceId; vFit = position;')
      .replace('#include <project_vertex>',driverClip)
    shader.vertexShader=wingShader(shader.vertexShader)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vPart; varying vec3 vFit;\nuniform float uSeries; uniform vec3 uHead, uTail;')
      .replace('#include <color_fragment>',`#include <color_fragment>
        float resin=0.;
        if (uSeries>4.5 && vPart<.5 && max3(diffuseColor.rgb)<.092) {
          // A diagonal twill under the clear resin. In the driver's view
          // there are enough pixels to see it on the halo and links.
          vec2 p=vec2(vFit.x+.73*vFit.y,vFit.z+.42*vFit.y)*167.;
          float fade=1.-smoothstep(.116,.664,max(fwidth(p.x),fwidth(p.y)));
          float tilt=cos((p.x+p.y)*6.28);
          float strand=sin((p.y-p.x)*12.56637);
          diffuseColor.rgb*=1.+(.274*tilt+.164*strand)*fade;
          resin=1.;
        }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vPart > .5 ? .24 : roughness-.063*resin;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vPart > .5 ? .62 : metalness;')
      .replace('#include <opaque_fragment>', `
        if (vPart<.5 && max3(diffuseColor.rgb)<.031 && vFit.y<.53 &&
            abs(abs(vFit.z)-1.335)<.454 && abs(vFit.x)<.965) {
          // Shield the recessed wheel tubs from direct environment light.
          outgoingLight*=.126;
        }
        float trimPeak=max3(outgoingLight);
        if(trimPeak>2.)outgoingLight*=(2.+2.8*(1.-exp(-(trimPeak-2.)/2.8)))/trimPeak;
        if (vPart > 1.5) outgoingLight = diffuseColor.rgb * (vPart < 2.5 ? uHead : uTail);
        if(uSeries>4.5&&uSeries<5.5&&vPart>2.5&&abs(vFit.x)>.245)outgoingLight*=.56;
        if(uSeries>5.5&&vPart>2.5)outgoingLight*=vec3(.54,.29,.22);
        if(uSeries>3.5 && uSeries<4.5 && vPart>1.5) {
          if(vPart<2.5 && vFit.z< -2.181) {
            float outboard=step(.251,abs(vFit.x));
            vec2 xy=vec2(abs(vFit.x),vFit.y)-mix(vec2(.126,.753),vec2(.377,.714),outboard);
            float d=length(xy)*mix(8.59,9.88,outboard);
            float rib=cos(722.*xy.x)*(1.-smoothstep(.001,.008,fwidth(xy.x)));
            outgoingLight*=.47+.96*exp2(-d*d*5.)+.21*rib+.38*smoothstep(.7,1.,d);
          }
          if(vPart>2.5&&vFit.y<.91){
            vec2 q=vFit.xy*vec2(61.,51.);
            float grid=cos(q.x*6.283)*cos(q.y*6.283);
            outgoingLight*=.55+.19*grid*(1.-smoothstep(.31,.96,fwidth(q.x)));
          }
        }
        if(uSeries>2.5 && uSeries<3.5 && vPart>1.5){
          vec2 lightPos=vec2(abs(vFit.x),vFit.y);
          if(vPart<2.5 && vFit.y>.466 && vFit.z<-2.19){
            float lamp=step(.595,lightPos.x);
            vec2 p=(lightPos-vec2(.481+.225*lamp,.603+.007*lamp))/(.088+.013*lamp);
            float r=length(p);
            float pattern=p.x*4.72;
            float fade=1.-smoothstep(.05,.66,fwidth(pattern));
            float groove=.5+.5*sin(pattern*6.283);
            float hot=.63+1.56*exp2(-r*r*8.);
            float bowl=.41+.19*groove*fade+.37*smoothstep(.64,.93,r);
            outgoingLight*=bowl*hot;
          }
          if(vPart>2.5){
            float lens=step(.543,lightPos.x);
            vec2 v=lightPos-vec2(.406+lens*.275,.652);
            float k=atan(v.y,v.x)*5.093;
            float fade=1.-smoothstep(.11,.76,fwidth(k));
            float energy=.60+.28*cos(6.283*k)*fade+.79*exp2(-pow(abs(length(v)-.084)*96.,2.));
            outgoingLight*=vec3(.66,.27,.23)*energy;
          }
        }
        #include <opaque_fragment>`)
  }
  return material
}

export class Coupe {
  readonly body = new Group()
  readonly wheels = new Group()
  readonly foil=new AirBrake()
  private readonly night = {value:1}
  private readonly travel = {value:0}
  readonly seat={value:false}
  private readonly style={value:0}
  private model:VehicleModel='gt'
  private side:1|-1=1
  private readonly shell:Mesh
  private readonly fittings:Mesh
  readonly strip = new CityStrip()
  private readonly pearl={value:new Color(0)}
  private readonly wrap={value:0}
  private readonly alloy={value:new Color(0)}
  private rim:Rim='stock'
  private readonly paint: MeshPhysicalMaterial
  private readonly head = new Color()
  private readonly tail = new Color()
  private rubber?:ReturnType<typeof sidewall>
  private readonly wheelFinish = new MeshStandardMaterial({ side: DoubleSide, vertexColors:true, roughness:.46, metalness:.31 })
  private readonly beam = new SpotLight('#e0eeff', 0, 54, Math.PI*.179, .77, 2)
  private readonly wheelBatch = new InstancedMesh(wheelGeometry(), this.wheelFinish, 4)
  private readonly pivots: { steer: Group; roll: Object3D; front: boolean }[] = []
  private readonly wheelMatrix = new Matrix4()
  private braking = false
  private lastSteer = NaN
  private lastSpin = NaN

  constructor(studio=false) {
    this.paint=lacquer(this.strip,this.night,this.style,this.pearl,this.wrap,studio,()=>this.rubber??=sidewall(),this.seat,this.foil)
    const parts = makeBodywork()
    this.body.name = 'Coupe · sprung body'
    this.shell=new Mesh(panels(parts.paint,parts.glass),this.paint)
    this.fittings=new Mesh(panels(parts.trim,parts.metal,parts.head,parts.rear),details(this.head,this.tail,this.style,this.seat,this.foil))
    this.body.add(this.shell,this.fittings)
    this.decorateWheels()
    this.wheels.name = 'Coupe · axles'
    this.wheelBatch.name = 'Coupe · four wheels'
    this.wheelBatch.instanceMatrix.setUsage(DynamicDrawUsage)
    this.wheelBatch.frustumCulled = false
    this.wheels.add(this.wheelBatch)
    for (const axle of AXLES) {
      for (const side of [-1,1]) {
        const steer = new Group(), roll = new Object3D()
        steer.position.set(side*(axle<0 ? .839 : .877), WHEEL_RADIUS, axle)
        steer.add(roll)
        this.wheels.add(steer)
        this.pivots.push({ steer, roll, front: axle < 0 })
      }
    }
    this.beam.name = 'Coupe · dipped beam'
    this.beam.position.set(0,.58,-2.31)
    this.beam.target.position.set(0,-1.05,-18)
    this.body.add(this.beam, this.beam.target)
    for (const part of this.body.children) {
      part.layers.enable(1)
      part.receiveShadow = true
    }
    this.wheelBatch.layers.enable(1)
    this.setNightFactor(1)
    this.animateWheels(0,0)
  }

  configure(model:VehicleModel,side:1|-1,trim:Decoration=original) {
    this.wrap.value=wraps.indexOf(trim.wrap)
    this.alloy.value.setHex(alloyColor[trim.alloy])
    if(model!==this.model)this.foil.reset()
    if (model!==this.model || side!==this.side) {
      const parts=makeBodywork(model,side)
      this.shell.geometry.dispose()
      this.fittings.geometry.dispose()
      this.shell.geometry=panels(parts.paint,parts.glass)
      this.fittings.geometry=panels(parts.trim,parts.metal,parts.head,parts.rear)
    }
    if (model!==this.model || trim.rim!==this.rim) {
      this.wheelBatch.geometry.dispose()
      this.wheelBatch.geometry=wheelGeometry(model,trim.rim)
      this.rim=trim.rim
    }
    this.side=side
    const open=model==='f6'
    for(const [i,{steer,front}] of this.pivots.entries()){
      steer.position.set((i%2?1:-1)*(open?front?frontTrack:rearTrack:front?.839:.877),WHEEL_RADIUS,
        open?front?frontAxle:rearAxle:front?AXLES[0]:AXLES[1])
      steer.scale.x=open?front?frontWidth:rearWidth:1
    }
    const steering=this.lastSteer,spin=this.lastSpin
    this.lastSteer=NaN
    this.animateWheels(steering,spin)
    this.model=model
    this.style.value=models.indexOf(model)
    this.setNightFactor(this.night.value)
  }

  private decorateWheels() {
    this.wheelFinish.onBeforeCompile=shader=>{
      shader.uniforms.uRotorAngle=this.travel
      shader.uniforms.uSeries=this.style
      shader.uniforms.uAlloy=this.alloy
      shader.uniforms.uRubber={value:this.rubber??=sidewall()}
      shader.vertexShader=shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTire;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTire=position;')
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vTire; uniform float uRotorAngle, uSeries; uniform vec3 uAlloy; uniform sampler2D uRubber;')
        .replace('#include <color_fragment>',`#include <color_fragment>
          float radius=length(vTire.yz);
          float theta=atan(vTire.z,vTire.y);
          float axle=abs(vTire.x);
          if (radius<.249 && radius>.05 && axle>.119 && uAlloy.g>0.) {
            float lum=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
            diffuseColor.rgb=uAlloy*(.5+.72*sqrt(lum));
          }
          ${lettering}
          if (radius>.093 && radius<.217 && axle<.119) {
            float angle=theta-uRotorAngle;
            vec2 vents=vec2(radius*38.,theta*6.366);
            float dotDist=length(fract(vents)-.5);
            diffuseColor.rgb*=mix(.19,1.,smoothstep(.084,.186,dotDist));
            float clip=abs(atan(sin(angle-1.15),cos(angle-1.15)));
            if (clip<.44 && radius>.116) diffuseColor.rgb=vec3(.72,.065,.019);
          }`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=radius>.249?.76:.32;')
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=radius>.249?.025:.64;')
    }
  }

  setFinish(finish: Finish) {
    this.paint.color.set(finishes[finish])
    this.pearl.value.set(finish==='iris'?0x31bdfa:finish==='jade'?0x97e3ae:finish==='aurum'?0xffedd3:finish==='flare'?0xffb831:finish==='cobalt'?0xff76ee:finish==='aurora'?0x73ffad:0)
    this.paint.metalness=this.pearl.value.g?.69:.53
    this.paint.roughness=this.pearl.value.g?.197:.25
  }

  setNightFactor(value: number) {
    const n = this.night.value = Math.min(1,Math.max(0,value))
    this.beam.color.set(this.model==='s72'?0xffe2ae:0xe0eeff)
    this.beam.intensity = 448 * n**1.5
    this.head.setRGB(1.4,1.68,1.93).multiplyScalar(.62+2.4*n)
    this.updateTail()
  }

  setBraking(value: boolean) {
    if (this.braking === value) return
    this.braking = value
    this.updateTail()
  }

  getTailLightSpan(left: Vector3, right: Vector3) {
    this.body.updateWorldMatrix(true, false)
    const span=this.model==='vx'?vxTail:this.model==='f6'?stopLight:this.model==='r4'?{width:1.248,y:.767,z:2.105}:this.model==='spyder'?{width:1.126,y:.565,z:2.18}:this.model==='s72'?{width:1.36,y:.652,z:2.236}:tailStrip
    left.set(-span.width / 2, span.y, span.z).applyMatrix4(this.body.matrixWorld)
    right.set(span.width / 2, span.y, span.z).applyMatrix4(this.body.matrixWorld)
  }

  private updateTail() {
    this.tail.setRGB(1,.008,.013).multiplyScalar(this.braking ? 14 : 2.25 + 3*this.night.value)
  }

  animateWheels(steering: number, spin: number) {
    if (steering === this.lastSteer && spin === this.lastSpin) return
    this.lastSteer = steering
    this.lastSpin = spin
    this.travel.value = -spin
    for (const [i, pivot] of this.pivots.entries()) {
      pivot.steer.rotation.y = pivot.front ? -steering*.46 : 0
      pivot.roll.rotation.x = spin
      pivot.steer.updateMatrix()
      pivot.roll.updateMatrix()
      this.wheelBatch.setMatrixAt(i, this.wheelMatrix.multiplyMatrices(pivot.steer.matrix,pivot.roll.matrix))
    }
    this.wheelBatch.instanceMatrix.needsUpdate = true
  }

  dispose() {
    for (const part of this.body.children) {
      if (part instanceof Mesh) {
        part.geometry.dispose()
        part.material.dispose()
      }
    }
    this.wheelBatch.dispose()
    this.wheelBatch.geometry.dispose()
    this.rubber?.dispose()
    this.wheelFinish.dispose()
    this.beam.dispose()
    this.strip.dispose()
  }
}
