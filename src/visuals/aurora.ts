/** A folded sheet of light above the Norwegian coast. Heights, the
 * extinction profile and the curvature correction use kilometres. This
 * is art-directed night lighting, not a forecast of solar activity. */
export const aurora=/*glsl*/`
  uniform bool boreal;
  vec3 curtains(vec3 ray){
    // Lower edge of the emitting layer at about 100 km. Two angled
    // sheets recede at different rates. Magnetic field lines lean
    // slightly south, gathering the vertical striae above the viewer.
    float t=clock*.042;
    vec3 tilt=ray+vec3(-.053,0.,-.227)*ray.y;
    float slope=ray.y/max(.038,length(tilt.xz));
    vec2 p=normalize(tilt.xz+vec2(.00001));
    float north=dot(p,vec2(-.478,-.878));
    vec3 total=vec3(0.);
    for(int i=0;i<2;i++) {
      float fi=float(i);
      vec2 axis=mix(vec2(-.934,-.358),vec2(.48,-.877),fi);
      vec2 b=vec2(dot(p,axis),dot(p,axis.yx*vec2(1.,-1.)));
      float v=atan(b.y,b.x);
      float band=(.64+.36*cos(3.*v-.78+t*.46+fi))*smoothstep(-.78,.29,b.x);
      float a=v+t*.168+1.416*fi;
      float arc=sin(a*2.89-.41+t*.174)+.442*cos(7.73*a-1.47)+.111*sin(21.51*a+t*.71);
      float eddy=billow(vec2(a*8.45,t+31.46));
      float ripple=arc+.27*(eddy-.5);
      float radius=(515.+195.*fi)*(1.+ripple*.223);
      float base=96.+5.1*ripple;
      float height=radius*(slope+radius/12742.);
      float h=height-base;
      float glow=exp(-abs(h-28.)*.00936);
      float core=exp(-abs(h-8.)*.036);
      float fade=smoothstep(-7.,10.,h);
      float green=fade*(.37*glow+.68*core);
      float rose=smoothstep(31.,136.,h)*glow;
      float column=v+.0171*cos(a*16.8-t*.981)+.042*ripple+.087*t;
      float phase=billow(vec2(column*16.1,t*.5));
      float strands=billow(vec2(column*175.,t*1.14+2.1));
      float shafts=billow(vec2(column*61.,t*.622+17.61));
      float fine=detailed?billow(vec2(column*473.,t*1.771-7.63)):.5;
      float sheet=(.281+.56*phase+.15*eddy+.511*shafts)*(.56+.543*strands+.19*fine);
      vec3 emerald=mix(vec3(.041,.445,.17),vec3(.036,.278,.245),smoothstep(.018,.832,phase));
      vec3 pink=vec3(.137,.038,.143);
      vec3 veil=emerald*green+pink*(.31*rose+.28*exp(-abs(h)*.284));
      veil+=vec3(.014,.066,.051)*glow;
      total+=veil*band*sheet;
    }
    return total*smoothstep(.026,.147,ray.y)*mix(.229,1.,smoothstep(-.7,.49,north));
  }
`
