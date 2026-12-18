/** Common to the sun, stellar field and every view of the sky. Resolve
 * the physical sky from the two nearest irradiance captures. A small
 * turbulent displacement survives the angular filtering at telephoto. */
export const volumeGLSL=/*glsl*/`
  uniform sampler2D cloudA,cloudB;
  uniform vec3 driftA,driftB;
  uniform float blendCloud,massMix;
  uniform vec2 glide;
  vec4 captureCloud(sampler2D field,vec3 ray,vec3 drift){
    vec3 d=normalize(vec3(ray.xz*drift.z+drift.xy*ray.y,ray.y));
    float a=asin(clamp(d.z,0.,1.));
    vec2 uv=vec2(atan(d.x,d.y)*.159154943,2.*a/(.67+sqrt(.4489+3.60318532*a)));
    vec4 s=textureLod(field,uv,0.);
    return vec4(s.rgb*s.rgb*vec3(1.282,1.282,2.),s.a);
  }
  vec3 cumulus(vec3 ray,vec3 sky,float angle,out float cover){
    float h=max(.001,ray.y);
    vec2 wind=vec2(-10.3,3.87)*clock;
    vec2 w=ray.xz/(h+.067)+wind*.00061+glide*5.;
    vec2 v=w*vec2(79.,82.)+vec2(-1.68,.43)*clock*.1;
    vec2 wisps=vec2(billow(v),billow(v.yx*1.04+6.7))-.5;
    vec2 chip=v*2.62+wisps*2.32;
    float detail=billow(chip)*.53+billow(chip.yx*2.34)*.31+billow(chip*4.74)*.16-.5;
    vec3 dir=normalize(ray+vec3(wisps.x,detail,wisps.y)*(.0038+.011*h));
    vec4 s=mix(captureCloud(cloudA,dir,driftA),captureCloud(cloudB,dir,driftB),blendCloud);
    float erosion=1.04*detail+.767*wisps.x+.41*wisps.y;
    float edge=smoothstep(.012,.215,h);
    float a=smoothstep(.031,.953,s.a+erosion*.46*edge*s.a*(1.-s.a));
    s.rgb*=a/max(.025,s.a);
    s.a=a;
    vec3 penumbra=mix(vec3(.133,.223,.39),vec3(.157,.092,.167),dusk);
    penumbra=mix(penumbra,vec3(.008,.016,.037),night);
    vec3 bright=mix(vec3(1.176,1.237,1.494),vec3(.705,.376,.487),dusk);
    bright=mix(bright,vec3(.045,.089,.17),night);
    vec3 direct=mix(vec3(1.,.96,.878),vec3(1.,.503,.237),dusk);
    direct=mix(direct,vec3(.074,.112,.208),night);
    float glow=.81+pow(angle,9.)*.64+pow(angle,38.)*.81+pow(angle,127.)*.827;
    vec3 light=penumbra*s.r+bright*s.g+direct*s.b*glow*(1.-.68*overcast);
    light*=1.+(.114*detail+.132*wisps.x)*edge;
    float sea=smoothstep(.029,.126,h);
    float air=mix(.583,.999,smoothstep(.041,.221,h))*sea;
    vec3 plume=sky*(1.-s.a*air)+light*air;
    // Cirrus shear with the upper wind, decoupled from lower cumulus.
    vec2 veil=ray.xz/(h+.065)*vec2(2.064,7.87)+wind*.00112+glide*1.1;
    float drag=billow(veil*.39)+billow(veil*.76)*.49;
    float white=smoothstep(.51,.78,cell(veil+drag))*.249*(1.-s.a);
    cover=clamp((s.a+white)*sea,0.,1.);
    return mix(plume,cloudLight*(1.11+.43*angle),white*sea);
  }
`
