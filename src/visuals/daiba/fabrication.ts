import type { Camera, Group, WebGLProgramParametersWithUniforms } from 'three'
import type { Assembly } from '../assembly'
import { coating,mount } from '../harbour/fabric'
import { pageMesh,pageFittings } from '../pages'
import { letterSheet } from './expressSigns'
import { Structure } from '../structure'

function concrete(s:WebGLProgramParametersWithUniforms){
  s.fragmentShader=s.fragmentShader
    .replace('#include <common>',`#include <common>
      float aggregate(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1067,.1357,.093));
        q+=dot(q,q.yzx+28.37);
        return fract((q.x+q.y)*q.z);
      }
    `)
    .replace('#include <color_fragment>',`
      #include <color_fragment>
      float kind=vAlloy.x;
      vec2 uv=vLocal;
      vec2 aa=clamp(fwidth(uv)*.517,vec2(.0001),vec2(2.));
      float fade=1.-smoothstep(.098,.53,aa.x+aa.y);
      if(kind>.5&&kind<4.5){
        float panel=6.05;
        float edge=abs(fract((uv.x-.1)/panel)-.5)*panel;
        float fillet=1.-smoothstep(.014-aa.x,.023+aa.x,edge);
        float n=aggregate(floor(uv*vec2(14.,6.)));
        float fleck=aggregate(floor(uv*vec2(134.,121.)));
        float grime=aggregate(vec2(floor(uv.x*9.),0.));
        float panelTint=aggregate(vec2(floor((uv.x-.1)/panel+.5),vAlloy.y));
        float stain=grime*grime*smoothstep(.19,.75,uv.y);
        diffuseColor.rgb*=.826+.202*panelTint+(.105*n+.139*fleck-.147*stain-.558*fillet)*fade;
        if(kind<1.5){
          float stud=length(vec2(abs(edge-.182),abs(uv.y-.561)));
          diffuseColor.rgb*=1.-.625*(1.-smoothstep(.018-aa.x,.03+aa.x,stud))*fade;
        }else if(kind<2.5){
          float groove=abs(mod(uv.x,3.1)-1.55);
          float rib=1.-smoothstep(.061-aa.x,.083+aa.x,groove);
          diffuseColor.rgb*=.79+(.176+.37*rib)*fade;
        }else if(kind<3.5){
          float notch=abs(fract((uv.x-vAlloy.y*uv.y)*.67)-.5);
          float red=1.-smoothstep(.236-aa.x,.261+aa.x,notch);
          diffuseColor.rgb*=mix(vec3(1.31),vec3(1.176,.081,.039),red);
        }
      }else if(kind==5.){
        diffuseColor.rgb*=.72+.9*smoothstep(.57,.914,uv.y);
      }
    `)
    .replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      if(kind==8.){
        float wall=abs(mod(uv.x,2.84)-1.42);
        float seam=1.-smoothstep(.01-aa.x,.042+aa.x,wall);
        float rim=abs(mod(uv.y+1.265,2.53)-1.265);
        float shadow=1.-smoothstep(.2,.63,rim);
        diffuseColor.rgb*=.82+fade*(.133*aggregate(floor(uv*1.73))-.32*seam);
        if(vAlloy.y<1.5)diffuseColor.rgb*=1.-.39*shadow;
        float sideGlow=.39+.68*exp2(-abs(mod(uv.x,12.5)-6.25)*.359);
        totalEmissiveRadiance+=diffuseColor.rgb*(vec3(.18,.22,.259)+vec3(.147,.224,.311)*marquee*sideGlow);
      }
      if(kind>=9.&&kind<=10.){
        float clip=1.-smoothstep(.051,.91,max(aa.x,aa.y));
        vec2 foil=smoothstep(.018-aa,.035+aa,abs(fract(uv+.5)-.5));
        diffuseColor.rgb*=1.-.55*clip*(1.-foil.x*foil.y);
        if(kind==9.){
          float glint=pow(1.-abs(dot(normalize(normal),normalize(vViewPosition))),3.);
          totalEmissiveRadiance+=vec3(.17,.311,.48)*(.63+.36*marquee)*(glint+.63);
          totalEmissiveRadiance+=vec3(.277,.739,.974)*marquee*clip*(1.-foil.x);
        }
      }
      if(kind==16.){
        float edge=abs(vAlloy.y-abs(uv.y)-.25);
        float road=1.-smoothstep(.063-aa.y,.085+aa.y,edge);
        float lane=(1.-smoothstep(.072-aa.y,.094+aa.y,abs(uv.y)))*step(4.1,vAlloy.y);
        float lit=exp2(-abs(mod(uv.x,37.)-18.)*.168)*marquee;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.591,.61,.59),max(road,lane)*fade);
        totalEmissiveRadiance+=vec3(.094,.067,.036)*lit;
      }
      if(kind==17.){
        vec2 p=fract(uv*1.672);
        float bevel=1.-smoothstep(.017,.039,min(p.x,p.y));
        diffuseColor.rgb*=1.-.55*fade*bevel;
      }
      if(kind==18.){
        float strip=1.-smoothstep(.07-aa.x,.137+aa.x,abs(mod(uv.x,5.7)-2.85));
        diffuseColor.rgb*=.76+.24*step(1.1,uv.y)-.26*strip;
      }
      if(kind==19.){
        float stripe=1.-smoothstep(.006-aa.x,.015+aa.x,min(min(uv.x,1.-uv.x),uv.y));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.61,.608,.598),stripe*fade);
      }
      if(kind==11.){
        vec2 plate=vec2(mod(vAlloy.y,4.),7.-floor(vAlloy.y*.25));
        vec2 sampleAt=(plate+clamp(uv,.012,.988))*vec2(.25,.125);
        vec3 sign=texture2D(directionInk,sampleAt).rgb;
        float lit=.22+.79*uv.y+.32*smoothstep(.3,.48,.5-abs(uv.x-.5));
        diffuseColor.rgb=sign*.76;
        totalEmissiveRadiance+=sign*(.25+marquee*lit);
      }
      if(kind==12.){
        float r=length(uv-.5);
        float on=1.-smoothstep(.41,.43,r);
        if(gantryLights<0.)on=0.;
        else if(gantryLights>=1.)on*=step(vAlloy.y,5.-gantryLights);
        vec3 lamps=gantryLights>0.?vec3(5.,.025,.013):vec3(.031,4.,.363);
        totalEmissiveRadiance+=on*lamps;
      }
      if(kind>0.&&kind<5.5){
        float incident=exp2(-abs(mod(uv.x,36.)-18.)*.23);
        totalEmissiveRadiance+=diffuseColor.rgb*marquee*vec3(.077,.064,.047)*(.38+incident);
      }
    `)
}

export function deckModel(root:Group,night:{value:number},kit:Assembly){
  const ink=letterSheet(),lights={value:-1}
  const mat=coating('In situ concrete, zinc and reflective sheeting',night,s=>{
    s.uniforms.directionInk={value:ink}
    s.uniforms.gantryLights=lights
    s.fragmentShader='uniform sampler2D directionInk;uniform float gantryLights;\n'+s.fragmentShader
    concrete(s)
  },true)
  const [b,d]=kit.meshes
  const main=mount(root,b,mat,'Shuto · piers and cantilevers')
  const detail=mount(root,d,mat,'Shuto · guard rails and guide bars',false,true)
  pageMesh(main,71,3670,950,true)
  pageMesh(detail,41,446,81)
  const parts=Structure.components(kit.components!).join(root,true)
  const batches=parts.batches.map(pageFittings)
  let fine=true
  return {
    prepareView(cam:Camera){for(const fit of batches)fit(cam,fine)},
    update(high:boolean,start:number){fine=high;parts.light(night.value);lights.value=start},
    dispose(){
      root.remove(main,detail)
      b.dispose();d.dispose()
      ink.dispose()
      mat.dispose()
      parts.dispose()
    },
  }
}
