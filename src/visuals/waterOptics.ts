/**
 * Filter in metres, not at arbitrary camera distances. Near the horizon a
 * single screen pixel can cover tens of metres of water along the view ray.
 * A faint, broad solar path carries the energy of unresolved glints.
 */
export const waterOptics=/*glsl*/`
  float waterSpan(vec2 metres, float distanceToEye) {
    return max(max(length(dFdx(metres)),length(dFdy(metres))),distanceToEye*.00068);
  }
  float resolveSwell(float span,float cycles) {
    return 1.-smoothstep(.17,.85,span*cycles);
  }
  float sunGlitter(float cosine,float power,float span) {
    float variance=.00019+.0027*smoothstep(.062,1.12,span)+.0063*smoothstep(.6,6.,span);
    float fraction=1./(1.+power*variance);
    return fraction*pow(clamp(cosine,0.,1.),power*fraction);
  }
`

/**
 * The mirror has its own view, a deliberately modest resolution, and a
 * complete mip chain. Do not drive implicit LOD from discontinuous wave
 * slopes: a glint on the opposite bank would change brightness each frame.
 */
export const reflectedShore=/*glsl*/`
  vec3 shoreImage(sampler2D panorama,vec4 clip,vec3 sky,vec2 perturb,float span,float weight) {
    vec2 footprint=clip.xy/max(.01,clip.w)*.5+.5;
    float edge=max(abs(footprint.x-.5),abs(footprint.y-.5));
    float blur=smoothstep(.11,2.7,span);
    float distant=smoothstep(1.45,9.,span);
    vec2 uv=footprint+perturb*(1.-.68*blur-.26*distant);
    float size=float(textureSize(panorama,0).y);
    float level=log2(max(1.,size*(.0037+.008*blur+.012*distant)))+.23;
    vec3 captured=textureLod(panorama,clamp(uv,.003,.997),level).rgb;
    float peak=max(max(captured.r,captured.g),captured.b);
    // A shoulder keeps the colour of bright beacons without a hard RGB cut.
    if(peak>1.64)captured*=(1.64+1.48*(1.-exp((1.64-peak)*.676)))/peak;
    float visible=smoothstep(.01,.6,clip.w)*(1.-smoothstep(.396,.493,edge));
    return mix(sky,captured,weight*visible);
  }
`

/** Use anisotropic footprints on two Fourier bands to keep lateral detail
 * at grazing incidence. Integer wind numbers make the field periodic on
 * the 8,192 m chart. The fine lobes travel independently of the swell. */
export const windTrains=/*glsl*/`
  uniform sampler2D uWaterWaves;
  vec2 windSlope(vec2 p,float t,float span) {
    vec2 chart=p/8192.;
    mat2 flow=mat2(21.,-23.,23.,21.);
    mat2 breeze=mat2(72.,53.,-53.,72.);
    vec2 u=flow*chart-t*vec2(.01683,.00286);
    vec2 v=breeze*chart-t*vec2(.02757,-.00463);
    // Explicit footprints keep the reflection independent of neighbouring
    // primitive IDs and the branches selecting a particular body of water.
    vec3 longSea=textureGrad(uWaterWaves,u,dFdx(u)*1.35,dFdy(u)*1.35).rgb-.5;
    vec3 shortSea=textureGrad(uWaterWaves,v,dFdx(v)*1.38,dFdy(v)*1.38).rgb-.5;
    vec2 a=transpose(flow)*longSea.gb*.0054;
    vec2 b=transpose(breeze)*shortSea.gb*.00195;
    return a*resolveSwell(span,.028)+b*resolveSwell(span,.095);
  }
`

/** Both the surveyed Marin relief and the resident chart describe the
 * same water. Use one far radiance function across their depth crossover.
 * This runs in both the real eye and the reflected view. */
export const goldenGateSea=/*glsl*/`
  vec3 strait(vec3 eye,vec3 mist,float d,float dusk,float night,float weather) {
    vec3 ray=normalize(eye);
    float elevation=clamp(abs(ray.y),0.,1.);
    float haze=1.-exp(-.000215*d);
    vec3 horizon=mix(vec3(.17,.335,.509),vec3(.41,.214,.178),dusk);
    horizon=mix(horizon,vec3(.012,.034,.076),night);
    vec3 sun=normalize(mix(vec3(45.,75.,-40.),vec3(-75.,24.,-48.),dusk));
    float radial=length(ray.xz);
    float alignment=clamp(dot(-ray.xz,normalize(sun.xz))/max(.001,radial),0.,1.);
    float path=pow(alignment,41.)*.31+pow(alignment,176.)*.34;
    vec3 shaft=path*mix(vec3(.108,.165,.219),vec3(1.35,.71,.27),dusk)*(1.-night);
    vec3 sky=mix(horizon,mist,.29+.32*(1.-smoothstep(.01,.13,elevation)));
    return mix(sky+shaft,mist,clamp(haze+.64*weather,0.,1.));
  }
`
