import { Color,DoubleSide,Mesh,ShaderMaterial,Vector3,type BufferGeometry,type Group } from 'three'
import { composeAtmosphere,type LightingPreset,type WeatherKind } from '../atmosphere'
import { pageMesh } from '../pages'
import { shadowFor } from '../caster'

const vertexShader=/*glsl*/`
  attribute vec4 tint;
  attribute float crest;
  flat varying vec4 palette;
  flat varying float high;
  varying vec3 p,view;
  void main(){
    palette=tint;high=crest/32.;
    p=position;
    view=cameraPosition-(modelMatrix*vec4(position,1.)).xyz;
    vec3 v=(modelViewMatrix*vec4(p,1.)).xyz;
    float d=length(v),r=max(0.,d-560.);
    gl_Position=projectionMatrix*vec4(v*min(1.,(560.+1000.*r/(r+1200.))/max(.01,d)),1.);
  }
`

const fragmentShader=/*glsl*/`
  flat varying vec4 palette;
  flat varying float high;
  varying vec3 p,view;
  uniform vec3 sun,mist;
  uniform float clockHour,blueHour,haze;
  float hash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1067,.1357,.093));
    q+=dot(q,q.yzx+28.37);
    return fract((q.x+q.y)*q.z);
  }
  float glass(float t,float w,float a){return 1.-smoothstep(w-a,w+a,abs(t));}
  void main(){
    vec3 crossV=cross(dFdx(p),dFdy(p));
    vec3 n=crossV*inversesqrt(max(1.e-24,dot(crossV,crossV)));
    if(dot(n,view)<0.)n=-n;
    float d=length(view);
    vec3 v=view/max(.01,d);
    float kind=floor(palette.w/64.);
    float seed=fract(palette.w/64.);
    float sky=clamp(.258+.742*n.y,.0,1.);
    float sunlit=max(.0,dot(sun,n));
    float reflectance=pow(1.-clamp(dot(v,n),0.,1.),4.);
    vec3 photo=palette.rgb/255.;
    vec3 base=clamp(.203+photo*.51+1.36*(photo-vec3(dot(photo,vec3(.31,.52,.17)))),.174,.821);
    if(kind<.5)base=mix(base,vec3(.52,.58,.617),.31);
    vec3 key=mix(vec3(.795,.822,.84),vec3(1.72,.792,.396),blueHour);
    vec3 fill=mix(vec3(.29,.408,.59),vec3(.415,.359,.39),blueHour);
    vec3 lit=mix(fill*(.557+.52*sky)+key*sunlit,vec3(.031,.066,.143)*(.63+.42*sky+sunlit*.75),clockHour);
    float up=smoothstep(0.,min(116.,high),p.y);
    float contact=mix(.387,1.,smoothstep(-3.,17.,p.y));
    vec3 color=base*base*lit*(.623+.398*up)*contact;
    if(abs(n.y)<.57){
      bool tower=kind<.5;
      bool office=tower||kind<1.5;
      float amenity=1.-smoothstep(3.47,4.2,p.y);
      float spacing=tower?mix(1.58,2.65,seed):mix(2.14,3.79,seed);
      float storey=high/max(1.,floor(.5+high/(tower?3.88:3.34)));
      // A derived normal changes by tiny amounts on a projected triangle.
      // Never multiply those errors by kilometres of world position.
      float facade=abs(n.x)>abs(n.z)?p.z:p.x;
      vec2 uv=vec2(facade/spacing+seed*12.,p.y/max(2.63,storey));
      vec2 tile=floor(uv),local=fract(uv)-.5;
      vec2 aa=max(vec2(.001),fwidth(uv)*.53);
      float fine=1.-smoothstep(.09,.667,max(aa.x,aa.y));
      float lamp=hash(tile+13.17*seed);
      float row=hash(vec2(floor(tile.x*.234),tile.y)+28.*seed);
      float w=tower?.474:office?.42:kind<2.5?.341:.399;
      float h=tower?.381:office?.345:kind<2.5?.322:.184;
      vec2 drift=vec2(.12*dot(v,vec3(n.z,0.,-n.x)),.109*v.y);
      float i=glass(local.x,w,aa.x)*glass(local.y,h,aa.y);
      float window=mix(4.*w*h,i,fine);
      float inner=glass(local.x-drift.x,w-.041,aa.x)*glass(local.y-drift.y,h-.039,aa.y);
      float frame=glass(local.x,w+.024,aa.x)*glass(local.y,h+.021,aa.y);
      float frame2=glass(local.x,w-.033,aa.x)*glass(local.y,h-.023,aa.y);
      float mullion=glass(local.x,.012,aa.x);
      float track=smoothstep(.37,.471,abs(local.y))*fine;
      float openness=clamp(.53+.54*row-.44*lamp,.0,1.);
      float blind=smoothstep(openness-.54-aa.y,openness-.53+aa.y,local.y-drift.y);
      float room=(.54+.46*inner)*(1.-.43*blind);
      vec3 r=reflect(-v,n);
      float reflection=smoothstep(-.03,.44,r.y+.006*sin(uv.x*1.96));
      vec3 blue=mix(vec3(.111,.292,.452),vec3(.64,.365,.241),blueHour);
      vec3 mirror=mix(vec3(.036,.073,.112),blue,reflection)*(.285+.71*reflectance);
      vec3 pane=mix(mirror,vec3(.012,.034,.074)*(.34+reflection),clockHour);
      float sunGlow=pow(max(.0,dot(r,sun)),73.);
      pane+=key*(1.-clockHour)*sunGlow*1.44;
      pane*=mix(.79+.24*seed,.695+.334*row+.17*blind,fine);
      float litRow=tower?step(.479,row+.024*seed):step(.598,row);
      float on=step(.31,lamp)*litRow;
      if(amenity>.5)on=max(on,step(.39,lamp));
      vec3 warmth=mix(vec3(1.0,.469,.19),vec3(.586,.832,1.),smoothstep(.34,.84,seed+.27*(row-.5)));
      float evening=max(clockHour,blueHour*.597);
      // When a single pixel contains several windows, shade the wing and
      // floor as a unit instead of smearing every tower to the same grey.
      vec2 blockUV=uv/vec2(6.,2.);
      vec2 id=floor(blockUV);
      float wing=hash(id+seed*81.);
      float awning=step(.54,wing);
      float floorAA=1.-smoothstep(.23,1.04,aa.y*.5);
      float floorLamp=step(.686,hash(vec2(seed*100.,tile.y)));
      float variation=mix(.47,.107+.205*wing+.45*awning+.74*floorLamp,floorAA);
      float glow=tower?(.175+.45*seed):(.077+.216*seed);
      float emission=mix(glow*variation,on*(.44+lamp*lamp*1.46),fine);
      pane+=warmth*evening*emission*mix(.85,room,fine)*(1.+.425*amenity);
      float beam=(1.-smoothstep(.0,.07,abs(local.y-.365)))*window;
      color*=1.-.271*track;
      color=mix(color,pane,window);
      color*=1.-.64*fine*clamp(mullion*i+frame-frame2,0.,1.);
      color+=lit*base*.147*beam*fine;
      // Ventilation grilles on the penthouse and amber emergency levels.
      if(tower){
        float floorLine=glass(local.y+.44,.027,aa.y);
        float belt=step(.968,hash(vec2(seed,floor(uv.y))))*floorLine;
        color+=evening*vec3(.827,.437,.134)*belt*fine;
        float crown=glass(high-p.y-2.96,.62,max(.3,aa.y*3.5));
        color+=evening*mix(vec3(.611,.219,.114),vec3(.105,.375,.71),seed)*crown*step(.41,seed);
      }
    }else{
      float zinc=hash(floor(p.xz*.54)+vec2(seed));
      color*=.747+.239*zinc;
    }
    float transmission=exp(-d*haze);
    gl_FragColor=vec4(mix(mist,color,transmission),1.);
  }
`

export class Skyline {
  readonly material=new ShaderMaterial({
    name:'Kantō · surveyed panels and faceted roofs',vertexShader,fragmentShader,side:DoubleSide,
    uniforms:{sun:{value:new Vector3()},mist:{value:new Color()},clockHour:{value:0},blueHour:{value:0},haze:{value:0}},
  })
  readonly blocks:Mesh[]=[]
  private key=''
  add(root:Group,g:BufferGeometry,central:boolean){
    const mesh=new Mesh(g,this.material)
    mesh.name=central?'Shiodome · PLATEAU streets':'Kantō · PLATEAU skyline'
    mesh.frustumCulled=false
    mesh.layers.enable(1)
    mesh.castShadow=true
    mesh.customDepthMaterial=shadowFor(this.material)
    root.add(mesh)
    pageMesh(mesh,central?91:192,central?1120:4900,central?461:2110,true)
    this.blocks.push(mesh)
  }
  update(preset:LightingPreset,weather:WeatherKind){
    if(this.key===preset+weather)return
    this.key=preset+weather
    const u=this.material.uniforms
    const air=composeAtmosphere(preset,weather)
    u.sun.value.fromArray(air.sunPosition).normalize()
    u.mist.value.setHex(air.background)
    u.clockHour.value=Number(preset==='night')
    u.blueHour.value=Number(preset==='dusk')
    u.haze.value=weather==='fog'?.0063:weather==='rain'?.00126:preset==='night'?.000642:.000541
  }
  dispose(){
    for(const part of this.blocks){
      part.removeFromParent()
      part.geometry.dispose()
    }
    this.material.dispose()
  }
}
