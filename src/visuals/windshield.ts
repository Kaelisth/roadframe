/** All positions and radii use screen height as a unit, matching the two
 * pivot arms in cabin/wiper. Only the clear area beyond the cabin depth
 * participates, so the rear view and instrument lights stay untouched. */
export const glassFilm=/*glsl*/`
uniform vec3 uWindshield;
vec3 beadSeed(vec2 id) {
  vec3 p=fract(vec3(id.xyx)*vec3(.1031,.11369,.13787));
  p+=dot(p,p.yzx+39.19);
  return fract((p.xxy+p.yzz)*p.zyx);
}

float bladePass(vec2 delta,float radius,float phase) {
  float r=length(delta)/radius;
  float a=atan(delta.y,delta.x);
  if(a<.042||a>2.094||r<.227||r>1.012)return 8.;
  float hit=acos(clamp(1.-2.*((a-.045)/2.036),-1.,1.))*.2928451;
  float back=1.84-hit;
  float elapsed=phase>=back ? phase-back : phase>=hit ? phase-hit : phase+2.6-back;
  float edge=smoothstep(.227,.244,r)*(1.-smoothstep(.989,1.012,r));
  return mix(5.,elapsed,edge);
}

// A rounded hanging bead and a finer trail anchored to a moving column.
// Return its surface slope, projected depth and the occluding meniscus.
vec4 lensBead(vec2 p,float scale,float drift,float clockT,float age,float pixels) {
  p*=scale;
  float streamId=floor(p.x);
  float key=fract(1.179*sin(streamId*1.754+34.));
  p.y+=drift*(.25+.75*key)*clockT;
  p.y+=key*12.;
  vec2 cell=floor(p);
  vec3 h=beadSeed(cell);
  if(h.x<.631)return vec4(0.);
  float growth=.5-.5*cos(6.283185*fract(clockT*(.197+.377*key)+h.z));
  float sizeR=(.078+.164*h.y*h.y)*(.74+.26*growth);
  vec2 offset=fract(p)-.5-(h.yz-.5)*.392;
  offset.y*=.96-.205*drift;
  offset.x+=offset.y*offset.y*.43*sin(6.28*h.y);
  float m=age<3.?smoothstep(.038,.431+.351*growth,age)*.903:1.;
  float r=sizeR*m;
  float aa=scale*pixels*.72;
  float len=length(offset);
  if(len>r+aa||r<.02)return vec4(0.);
  float mask=(1.-smoothstep(max(.0,r-aa),r+aa,len))*min(1.,r/max(.001,aa));
  vec2 n=offset/max(.001,r);
  float d=dot(n,n);
  return vec4(n,sqrt(max(.0,1.-d)),smoothstep(.034,.102,r)*mask);
}

vec3 rainOnGlass(vec2 uv,vec3 sceneRgb) {
  float t=uWindshield.x;
  if(t<0. || uv.y<.269 || -viewAt(uv).z<1.50)return sceneRgb;
  float aspect=resolution.y/resolution.x;
  vec2 at=vec2(uWindshield.y>0.?1.-uv.x:uv.x,uv.y);
  vec2 p=at*vec2(aspect,1.);
  float arm=min(.654,aspect*(aspect<1.?.786:.45));
  float phase=mod(t,2.6);
  bool visor=abs(uWindshield.y)<.5;
  float last=visor?5.:min(bladePass(p-vec2(.142*aspect,.304),arm,phase),
                 bladePass(p-vec2(.580*aspect,.304),arm,phase));
  float velocity=uWindshield.z;
  vec2 film=p;
  film.x+=.037*velocity*film.y;
  // The exposed helmet has no wipers. Airflow moves its fine droplets
  // up the curved shield and to either side of the driver's nose.
  if(visor)film.y+=.53*abs(film.x-.5*aspect)*velocity;
  vec4 a=lensBead(film,visor?29.:21.,visor?.217-1.48*velocity:.354,t,last,resolution.y);
  vec4 b=lensBead(film+vec2(.74,1.23),47.,visor?.078-.62*velocity:.078,t,last,resolution.y);
  vec4 bead=a.w>b.w?a:b;
  if(bead.w<.005)return sceneRgb;
  vec2 n=bead.xy;
  if(uWindshield.y>0.)n.x=-n.x;
  vec2 shift=n*vec2(1./aspect,1.)*(.014+.028*bead.z);
  vec3 refractRgb=texture2D(tColor,clamp(uv-shift,.001,.999)).rgb;
  float shine=pow(max(0.,dot(vec3(n,bead.z),vec3(-.44,.61,.657))),16.);
  float edge=1.-smoothstep(.12,.55,bead.z);
  float glint=pow(max(0.,dot(vec3(n,bead.z),vec3(.365,-.756,.538))),22.);
  float brightness=.14+dot(sceneRgb,vec3(.213,.715,.072));
  vec3 glass=refractRgb*(.33+.65*bead.z)+vec3(.87,.95,1.)*
    (.54*shine+.207*glint+.031*edge*brightness+.171*max(0.,-n.y)*brightness);
  return mix(sceneRgb,glass,bead.w*.98*smoothstep(.27,.3,uv.y));
}
`
