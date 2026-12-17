import type { WebGLProgramParametersWithUniforms } from 'three'

/** Fenestration in bays and storeys. The shutters, transoms, balustrades
 * and limestone all follow the *measured wall*, not world-aligned noise.
 * The same approach works on curves and the harbour's long tiered hotels. */
export function limestone(s:WebGLProgramParametersWithUniforms){
  s.fragmentShader=s.fragmentShader
    .replace('#include <common>',`#include <common>
      float mcRand(vec2 p) {
        vec3 k=fract(p.xyx*vec3(.12931,.1789,.1321));
        k+=dot(k,k.yxz+27.129);
        return fract((k.x+k.y)*k.z);
      }
      float ink(float i,float radius,float aa) {
        return 1.-smoothstep(radius-aa,radius+aa,abs(i));
      }
    `)
    .replace('#include <color_fragment>',`#include <color_fragment>
      vec3 sparkle=vec3(0.);
      float mode=vAlloy.x,id=vAlloy.y;
      if(mode>.5&&mode<3.5) {
        vec2 p=vLocal;
        vec2 a=clamp(fwidth(p),.001,.318)*.57;
        vec2 f=fract(p),c=f-.5,k=floor(p);
        float fidelity=1.-smoothstep(.053,.244,max(a.x,a.y));
        float salt=mcRand(k+id);
        float hall=(1.-step(.96,p.y))*step(-.001,p.y);
        float face=dot(normalize(vFace),vec3(.618,0.,-.786));
        float classic=1.-step(.42,abs(mode-2.));
        float deco=step(2.6,mode);
        float modern=1.-classic;
        float span=mix(.434,.251,classic)+hall*.054;
        float spring=mix(.313,.364,classic);
        float arch=classic*(.086-.122*pow(min(1.,abs(c.x)/span),2.))*step(.13,c.y);
        float reveal=ink(c.x,span+.036,a.x)*ink(c.y-arch*.5,spring+.044+arch*.5,a.y);
        float pane=ink(c.x,span,a.x)*ink(c.y-arch*.5,spring+arch*.5,a.y);
        float frame=max(ink(c.x,.010,a.x),ink(c.y-.147,.009,a.y));
        if(modern>.5)frame=max(frame,ink(abs(c.x)-.218,.008,a.x));
        frame*=fidelity;
        float ledge=ink(c.y+.397,.032,a.y);
        float mortar=max(ink(abs(c.y)-.49,.009,a.y),ink(abs(c.y)-.253,.004,a.y));
        float joint=max(ink(abs(c.x)-.49,.009,a.x),mortar);
        // A shallow projection on the sky lobe. Parallax uses the actual
        // direction of the reflected ray and stays fixed through a rebase.
        vec3 eye=normalize(vViewPosition);
        vec3 N=normalize(mat3(viewMatrix)*vFace);
        vec3 ray=vec3(vec4(reflect(-eye,N),0.)*viewMatrix);
        float gleam=smoothstep(-.14,.56,ray.y+.23*ray.x+.11*face);
        vec3 daylight=mix(vec3(.023,.054,.076),vec3(.228,.359,.426),gleam);
        float blind=step(f.y,.897)*step(.921-.73*salt*salt,f.y);
        daylight*=.72+.56*salt;
        daylight=mix(daylight,vec3(.261,.242,.21),blind*.71);
        daylight*=.69+.31*(1.-smoothstep(.19,.349,c.y));
        vec3 wall=diffuseColor.rgb;
        float angle=abs(face);
        wall*=.94+.048*salt;
        wall*=1.-.19*joint*fidelity;
        wall*=1.-.39*reveal*fidelity;
        wall=mix(wall,wall*1.145+.021,ledge);
        // Green louvers on a subset of ochre and pink villas.
        float slats=.81+.18*sin(f.y*105.)*fidelity;
        float shutter=ink(abs(c.x)-.374,.087,a.x)*ink(c.y,.34,a.y)*classic*step(.51,fract(.618*id));
        wall=mix(wall,vec3(.041,.129,.113)*slats,shutter*fidelity);
        float column=classic*ink(abs(c.x)-.443,.043,a.x);
        wall+=column*vec3(.068,.059,.040)*fidelity;
        float warm=mcRand(vec2(floor(p.x/3.),k.y*.91-id));
        float lit=smoothstep(.536,.856,salt+.127*warm+.29*hall);
        vec3 lamp=mix(vec3(1.824,.861,.291),vec3(1.06,1.252,1.371),warm*warm*.719);
        float curtain=.64+.36*ink(abs(c.x)-.056,.162,a.x);
        lamp*=curtain*(.8+.41*f.y);
        float film=mix(.62,1.,fidelity);
        diffuseColor.rgb=mix(wall,daylight,pane*(1.-frame*.79)*film);
        float cornice=deco*ink(c.y+.326,.045,a.y);
        diffuseColor.rgb=mix(diffuseColor.rgb,wall*.93,cornice);
        sparkle=lamp*pane*(1.-frame)*lit*marquee*(1.-blind*.62)*(1.-cornice);
        sparkle+=daylight*(1.-marquee)*(.12+.38*gleam)*pane;
        diffuseColor.rgb*=mix(.746,1.,smoothstep(-.3,.21,p.y));
        diffuseColor.rgb=mix(wall*.49,diffuseColor.rgb,smoothstep(-.147,.003,p.y));
        sparkle*=step(-.02,p.y);
      }else if(mode>3.5&&mode<4.5){
        vec2 p=vDistrict.xz;
        vec2 edge=fwidth(p);
        float row=fract(p.y*3.34+.084*p.x);
        float roof=sin((p.x*6.425+p.y*.272+id)*6.283);
        float visible=1.-smoothstep(.032,.207,max(edge.x,edge.y));
        diffuseColor.rgb*=1.+visible*(.151*roof-.35*(1.-smoothstep(.011,.135,row)));
      }else if(mode>4.5&&mode<5.5){
        float u=vLocal.x;
        float rail=ink(fract(u*5.87)-.5,.066,min(.22,fwidth(u)*2.48));
        float beam=step(.91,vLocal.y);
        float bars=mix(.37,rail,1.-smoothstep(.06,.17,fwidth(u)));
        diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.29,.47,.517),diffuseColor.rgb,max(beam,bars));
      }else if(mode>5.5&&mode<6.5){
        float stripe=ink(fract(vLocal.x*3.26)-.5,.213,min(.27,fwidth(vLocal.x)*2.));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.724,.698,.591),stripe*.74);
      }
    `)
    .replace('#include <opaque_fragment>',`
      outgoingLight+=sparkle;
      #include <opaque_fragment>`)
}
