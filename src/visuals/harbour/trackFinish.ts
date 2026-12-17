import type { WebGLProgramParametersWithUniforms,Texture } from 'three'

export function raceday(atlas:Texture,lamps:{value:number},clock:{value:number}){
  return (s:WebGLProgramParametersWithUniforms)=>{
    s.uniforms.banners={value:atlas}
    s.uniforms.formation=lamps
    s.uniforms.raceClock=clock
    s.vertexShader='uniform float raceClock;\n'+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      if(stock.z==12.)transformed.z+=.175*sin(position.x*1.496+position.z*1.026-raceClock*3.06);
    `)
    s.fragmentShader=`uniform sampler2D banners;
      uniform float raceClock;
      uniform float formation;
      float softLine(float f,float w,float aa){return 1.-smoothstep(w-aa,w+aa,abs(f));}
      float grain(vec2 p){
        vec3 v=fract(p.xyx*vec3(.121,.163,.153));
        v+=dot(v,v.zyx+16.47);
        return fract((v.x+v.y)*v.z);
      }
      ${s.fragmentShader}`
      .replace('#include <color_fragment>',`#include <color_fragment>
        float mode=vAlloy.x,style=vAlloy.y;
        vec2 uv=vLocal;
        vec2 aa=max(vec2(.00048),fwidth(uv)*.61);
        vec3 addLight=vec3(0.);
        float coating=0.;
        float lowPass=1.-smoothstep(.07,.34,max(aa.x,aa.y));
        if(mode==1.){
          float flute=uv.y*3.;
          float roll=sin(6.283185*flute);
          float seam=softLine(fract(flute+.5)-.5,.059,aa.y*3.);
          float bolt=length(vec2((fract(uv.x*.5+.5)-.5)*2.,(fract(flute)-.5)*.333));
          float stud=softLine(bolt,.023,max(aa.x,aa.y));
          float join=softLine(fract(uv.x*.25+.5)-.5,.006,aa.x*.25);
          float variation=grain(floor(uv*vec2(.25,3.)));
          float age=(1.-smoothstep(.004,.16,aa.y))*(roll*.18-.34*seam-.3*join);
          diffuseColor.rgb*=(.876+.164*variation+age-.42*lowPass*stud)*(.61+.39*uv.y);
          coating=.243+.479*max(.0,roll);
        }else if(mode==2.){
          // Galvanised catch fence. Fade through fewer coarse strands
          // before the pitch falls below a pixel.
          vec2 q=vec2(uv.y+uv.x,uv.y-uv.x)*7.73;
          float footprint=max(aa.x,aa.y)*7.73;
          float link=min(abs(fract(q.x)-.5),abs(fract(q.y)-.5));
          float chain=softLine(link,.024,min(.34,footprint));
          chain*=1.-smoothstep(.079,.37,footprint);
          float wire=softLine(fract(uv.y*2.)-.5,.034,min(.42,aa.y*2.))*(1.-smoothstep(.081,.24,aa.y));
          float vertical=softLine(fract(uv.x/3.+.5)-.5,.011,min(.21,aa.x/3.));
          if(max(max(chain,wire),vertical)<.397)discard;
          diffuseColor.rgb*=mix(.83,1.52,chain);
          coating=.39;
        }else if(mode==3.){
          vec2 cell=vec2(mod(style,2.),floor(style*.5));
          vec2 scale=vec2(.5,.125);
          vec2 f=mix(vec2(.013,.049),vec2(.987,.951),vec2(fract(uv.x),1.-clamp(uv.y,0.,1.)));
          vec2 st=(f+cell)*scale;
          st.y=1.-st.y;
          vec3 printed=textureGrad(banners,st,dFdx(uv)*scale,dFdy(uv)*scale).rgb;
          diffuseColor.rgb*=printed*(.912+.086*uv.y);
          float hem=softLine(fract(uv.x+.5)-.5,.0024,min(.14,aa.x))*lowPass;
          diffuseColor.rgb*=1.-.27*hem;
          addLight=diffuseColor.rgb*(.058+.54*marquee);
        }else if(mode==4.){
          // Ribbed soffit and white ceramic tunnel lining.
          float tube=1.-smoothstep(1513.,1524.,uv.x)+smoothstep(1855.,1862.,uv.x);
          vec2 tile=vec2(uv.x/.625,uv.y/.314);
          vec2 gap=abs(fract(tile+.5)-.5);
          vec2 grouted=smoothstep(vec2(.021)-aa*2.,vec2(.024)+aa*2.,gap);
          float ceramic=.53+.107*grain(floor(tile));
          float wash=1.-smoothstep(.0,.47,abs(uv.y-1.46));
          diffuseColor.rgb*=ceramic*(1.-.31*lowPass*(1.-grouted.x*grouted.y));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.137,.164,.142),wash*.56);
          float pool=pow(.5+.5*cos(uv.x*.785398),2.);
          addLight+=diffuseColor.rgb*(.234+.385*pool)*vec3(1.06,.665,.403);
          diffuseColor.rgb*=.323+.26*tube;
        }else if(mode==5.){
          vec2 p=uv*vec2(.739,1.82);
          p.x+=.5*mod(floor(p.y),2.);
          vec2 line=abs(fract(p+.5)-.5);
          float joint=softLine(min(line.x,line.y),.014,min(.16,max(aa.x,aa.y)));
          diffuseColor.rgb*=.89+.14*grain(floor(p))+.09*grain(floor(uv*81.))*lowPass-.43*joint*lowPass;
        }else if(mode==6.){
          float rib=softLine(fract(uv.y*9.)-.5,.047,min(.27,aa.y*9.));
          float window=smoothstep(.59,.611,uv.y)*(1.-smoothstep(.79,.807,uv.y));
          diffuseColor.rgb*=1.-.27*rib*lowPass;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.023,.041,.053),window*.91);
          addLight=vec3(.61,.51,.39)*window*marquee;
        }else if(mode==7.){
          float dx=fract(uv.x)-.5;
          float dy=fract(uv.y)-.5;
          float ring=softLine(length(vec2(dx,dy)),.39,max(aa.x,aa.y));
          float idx=floor(uv.x);
          float stop=step(.5,formation)*step(idx,5.-formation);
          float go=step(-.5,formation)*(1.-step(.5,formation))*step(1.,uv.y);
          vec3 led=vec3(.154,.006,.004)+vec3(5.15,.061,.021)*stop+vec3(.017,3.681,.814)*go;
          addLight=led*ring;
        }else if(mode==8.){
          addLight=diffuseColor.rgb*(style+marquee*.48);
        }else if(mode==9.){
          float stripe=softLine(fract(uv.y*9.)-.5,.039,min(.29,aa.y*8.));
          diffuseColor.rgb*=1.-.136*stripe*lowPass;
          addLight=vec3(.294,.412,.441)*marquee*(.54+.46*grain(floor(uv.x*.5)*vec2(4.,11.)));
          coating=.81;
        }else if(mode==10.){
          vec2 p=uv-.5;
          float r=length(p);
          if(r>.497)discard;
          float tick=softLine(fract(atan(p.y,p.x)*1.90986+.5)-.5,.072,aa.x*2.)*step(.278,r);
          float hands=softLine(dot(p,vec2(.78,-.625)),.017,aa.x)*step(0.,p.x)*step(r,.283);
          hands=max(hands,softLine(dot(p,vec2(.696,.718)),.016,aa.x)*step(p.x,0.)*step(r,.187));
          float shine=(1.-max(hands,tick))*step(r,.373);
          vec3 gold=vec3(.599,.361,.119);
          diffuseColor.rgb=mix(r<.406?vec3(.039,.046,.049):gold,vec3(.847,.717,.478),shine);
          addLight=vec3(1.37,1.19,.687)*shine*marquee;
        }else if(mode==11.){
          float gap=abs(fract(uv.x*4.7)-.5);
          if(gap>.146&&uv.y<.86)discard;
          coating=.373;
        }else if(mode==14.){
          vec2 scale=vec2(.0625,.125);
          vec2 st=(vec2(8.+style,0.)+mix(vec2(.029),vec2(.971),uv))*scale;
          diffuseColor.rgb*=textureGrad(banners,st,dFdx(uv)*scale,dFdy(uv)*scale).rgb;
          addLight=diffuseColor.rgb*(.14+.714*marquee);
        }else if(mode==15.){
          float divot=sin(uv.x*39.4);
          float red=smoothstep(-.099,.099,sin(uv.x*2.0943951));
          float low=1.-smoothstep(.31,1.08,aa.x);
          diffuseColor.rgb*=mix(vec3(.736,.375,.358),mix(vec3(.92,.898,.824),vec3(.682,.031,.038),red),low);
          diffuseColor.rgb*=.91+.05*divot*low+.078*grain(floor(uv*17.));
          coating=.24;
        }else if(mode==13.){
          float hue=.5+.25*sin(uv.x*7.+.718*raceClock)+.25*sin(4.66*uv.y-.74*raceClock);
          diffuseColor.rgb*=.75+.29*hue;
          addLight=vec3(.007,.166,.187)*marquee;
          coating=.61;
        }
      `)
      .replace('#include <opaque_fragment>',`
        if(coating>.001){
          vec3 n=normalize(mat3(viewMatrix)*vFace);
          float rayFactor=1.-min(1.,abs(dot(n,normalize(vViewPosition))));
          outgoingLight+=vec3(.216,.259,.29)*(.18+.82*rayFactor*rayFactor)*coating*(1.-marquee*.71);
        }
        outgoingLight+=addLight;
        #include <opaque_fragment>`)
  }
}
