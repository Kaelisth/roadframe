import { stationHaze } from './aerial'
import { Matrix4, type MeshLambertMaterial, type Texture, type Vector3 } from 'three'

/** Water and quays use the existing vertex-colour batch. Their elevation tag
 * is local, so shifting the city and mirroring the camera do not change it.
 * Only the four featured crossings need a second, slower planar capture. */
export class WaterFinish {
  private phase={value:0}
  private projection={value:new Matrix4()}
  private target={value:null as Texture|null}
  private elevation={value:0}

  get optics(){return {projector:this.projection,enabled:this.elevation,skyline:this.target,phase:this.phase}}

  constructor(surface:MeshLambertMaterial,chart:{value:Vector3},night:{value:number},style={value:0},valley={value:false}) {
    surface.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{
        uStationGrade:valley,uRiverCity:style,uWaterTime:this.phase,uCurrentChart:chart,uWaterNight:night,
        uRiver:this.target,uRiverMatrix:this.projection,uRiverPlane:this.elevation,
      })
      shader.vertexShader=shader.vertexShader
        .replace('#include <common>',`#include <common>
          uniform bool uStationGrade;
          varying vec3 shore;
          varying float waterType;`)
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          shore=(modelMatrix*vec4(position,1.)).xyz;
          waterType=normal.y<.4 ? -1. : (position.y<-.6 || abs(position.y-.04)<.001 ? 1. : 0.);
          #ifdef USE_COLOR
            if(uStationGrade)waterType=step(color.r*1.11,color.b);
          #endif`)
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>',`#include <common>
          uniform bool uStationGrade;
          varying vec3 shore;
          varying float waterType;
          uniform float uWaterTime, uWaterNight, uRiverPlane,uRiverCity;
          uniform vec3 uCurrentChart;
          uniform sampler2D uRiver;
          uniform mat4 uRiverMatrix;
          float whash(vec2 i){
            vec3 a=fract(vec3(i.xyx)*vec3(.1727,.1161,.1419));
            a+=dot(a,a.yzx+21.71);
            return fract((a.x+a.y)*a.z);
          }
          float swell(vec2 p,vec2 period) {
            vec2 i=floor(p),f=fract(p);
            f=f*f*(3.-2.*f);
            vec2 a=mod(i,period),b=mod(i+1.,period);
            return mix(mix(whash(a),whash(vec2(b.x,a.y)),f.x),
                       mix(whash(vec2(a.x,b.y)),whash(b),f.x),f.y)-.5;
          }
          vec3 ripple(vec2 p,vec3 incident) {
            // Directional swells plus shorter, wind-driven capillary ripples.
            // Coordinates repeat every 8192 metres like the road chart.
            float t=uWaterTime;
            vec2 q=vec2(p.x+p.y,p.y-p.x);
            float longW=swell(q*vec2(.125,.25)+t*vec2(.08,-.19),vec2(1024.,2048.));
            float chop=swell(q*vec2(.5,1.)+t*vec2(-.09,.39)+longW,vec2(4096.,8192.));
            float wave=swell(p*vec2(1.,4.)+t*vec2(-.32,.35)+chop*1.4,vec2(8192.,32768.));
            float d=length(shore-cameraPosition);
            float dusk=1.-abs(uWaterNight*2.-1.);
            float day=max(1.-2.*uWaterNight,0.);
            float dark=max(2.*uWaterNight-1.,0.);
            float pulse=chop*.56+longW+wave*(.53-.38*smoothstep(50.,250.,d));
            vec3 n=normalize(vec3((longW-chop)*.19,1.,pulse*.22));
            float angle=clamp(dot(incident,n),0.,1.);
            float fresnel=pow(1.-angle,3.);
            vec3 sky=vec3(.31,.54,.76)*day+vec3(.64,.33,.24)*dusk+vec3(.038,.069,.132)*dark;
            vec3 light=vec3(.012,.132,.184)*day+vec3(.046,.071,.106)*dusk+vec3(.004,.016,.039)*dark;
            vec3 reflected=sky;
            if (uRiverPlane>.5 && shore.y<-.6) {
              vec4 clip=uRiverMatrix*vec4(shore,1.);
              vec2 uv=clip.xy/max(.01,clip.w)*.5+.5;
              uv+=vec2(chop*.012,pulse*.046)*mix(1.,.29,smoothstep(100.,680.,d));
              float edge=max(abs(uv.x-.5),abs(uv.y-.5));
              vec3 sampleLight=texture2D(uRiver,uv).rgb;
              reflected=mix(sky,min(sampleLight,vec3(4.)),.94*(1.-smoothstep(.40,.5,edge)));
            }
            vec3 color=mix(light,reflected,.14+.71*fresnel);
            float glint=pow(max(0.,dot(reflect(-incident,n),normalize(vec3(.48-1.31*dusk,.79-.54*dusk,-.47)))),132.);
            color+=glint*(day*vec3(2.9,2.7,1.96)+dusk*vec3(4.3,1.8,.54)+dark*vec3(.29,.42,.61));
            return max(vec3(0.),color*(.97+pulse*.37));
          }`)
        .replace('#include <opaque_fragment>',`
          vec2 wp=shore.xz*uCurrentChart.z+uCurrentChart.xy;
          if(waterType>.5) {
            outgoingLight=ripple(wp,normalize(cameraPosition-shore));
          } else if(waterType<-.5) {
            float joints=abs(fract(shore.y*.57+.47)-.5);
            float wetLine=smoothstep(.51,.7,max(-shore.y*.01,0.));
            outgoingLight*=mix(.32,.65,smoothstep(.014,.065,joints))*(1.-wetLine*.4)
              *(.97+.19*swell(wp*.25,vec2(2048.)));
          } else {
            float s=swell(wp,vec2(8192.));
            outgoingLight*=.96+.28*s+.27*swell(wp*.0625+s*.4,vec2(512.));
          }
          #include <opaque_fragment>`)
        .replace('#include <fog_fragment>',`
          #ifdef USE_FOG
            if(uStationGrade) {
              ${stationHaze('length(shore.xz-cameraPosition.xz)')}
            }else{
            float factor=waterType<-.5 ? .048 : waterType>.5 && shore.y<-.6 ? .109 : .36;
            float haze=factor*pow(fogDensity*vFogDepth,2.);
            if(uRiverCity==3.||uRiverCity==4.){
              float weather=max(0.,fogDensity-.00305);
              haze=max(0.,vFogDepth)*(.168*fogDensity+.63*weather);
            }
            gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,1.-exp(-haze));
            }
          #endif`)
    }
  }

  reflect(texture:Texture|null,projection?:Matrix4) {
    this.target.value=texture
    this.elevation.value=texture?1:0
    if (projection) this.projection.value.copy(projection)
  }
  advance(dt:number) { this.phase.value=(this.phase.value+Math.min(.1,Math.max(0,dt)))%8192 }
}
