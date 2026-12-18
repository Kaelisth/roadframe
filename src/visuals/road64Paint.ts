/** Norwegian N302 marking family. Long warning dashes, short lane
 * dashes, asymmetric pairs and the unbroken terminal restriction.
 * Coverage converges to the sub-pixel area instead of strobing. */
export const road64Paint=/*glsl*/`
#ifdef RF_FV64
  if (vBayDeck < -.5 && uRural) {
    float paintKind=-1.-vBayDeck;
    float mid=vRoad.x-.5*width;
    float foot=max(.007,edgeSoft);
    float lateral=min(1.,.097/foot+.045);
    float phase=abs(mod(vRoadDistance+6.,12.)-6.);
    vec2 dashes=1.-smoothstep(vec2(1.5,4.5)-alongSoft,vec2(1.5,4.5)+alongSoft,vec2(phase));
    dashes=mix(dashes,vec2(.25,.75),smoothstep(.98,5.5,alongSoft));
    vec3 pigment=vec3(.972,.578,.044);
    vec3 chalk=vec3(.729,.732,.676);
    float centre=0.;
    if (paintKind<1.5) {
      float ink=(paintKind<.5?dashes.x:dashes.y);
      centre=(1.-smoothstep(.046-foot,.057+foot,abs(mid)))*ink;
    } else {
      vec2 gaps=abs(mid+vec2(.119,-.119));
      vec2 ink=paintKind>3.5 ? vec2(1.) : paintKind>2.5?dashes:dashes.yx;
      centre=dot(vec2(1.)-smoothstep(vec2(.05-foot),vec2(.055+foot),gaps),ink);
    }
    float edge=1.-smoothstep(.049-foot,.062+foot,abs(fromEdge-.251));
    float age=mix(.679,1.,smoothstep(.065,.293,grain));
    float grit=(.787+.24*grain)*age;
    #ifdef USE_NORMALMAP
      // The paving crew works lengthwise. Bleeding bitumen follows the
      // centre seam and retreats in short strips along the wheel paths.
      // All distances are measured from the surveyed reference line.
      vec2 roadMetres=vec2(mid,vRoadDistance);
      float run=rfPavingNoise(roadMetres*vec2(1.29,.129),8192.);
      float bite=rfPavingNoise(roadMetres*vec2(21.,9.),131072.);
      float close=1.-smoothstep(.024,.38,foot+alongSoft);
      float edgeLost=smoothstep(.64,.89,bite*.75+.25*run+(.45-grain)*.62);
      grit*=(.69+.34*run)*(1.-close*.92*edgeLost);
      float seal=1.-smoothstep(.009,.031+foot,abs(mid+.047+(run-.5)*.084+(bite-.5)*.021));
      float scar=close*seal*smoothstep(.28,.62,run);
      float rut=smoothstep(.38,.72,run)*wheelWear;
      diffuseColor.rgb*=mix(.815,1.138,run)*(1.-.52*scar-.12*rut);
      wheelWear=clamp(wheelWear+.64*scar+.19*rut,0.,1.);
      float broken=(.015+.155*bite)*(.65+.34*run);
      float chip=1.-smoothstep(-.06-foot,.035+foot,fromEdge+.137-broken);
      diffuseColor.rgb*=1.-.33*chip*close;
    #endif
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.201,.18,.164)*(.63+.56*grain),
      smoothstep(-.042-foot,.189+foot,outside)*(.72+.28*grain));
    diffuseColor.rgb=mix(diffuseColor.rgb,pigment*grit,clamp(centre*lateral,0.,1.));
    diffuseColor.rgb=mix(diffuseColor.rgb,chalk*grit,edge*lateral);
    water*=1.-.76*clamp((centre+edge)*lateral,0.,1.);
    // A recessed elastomer seal between two steel noses. At long range
    // integrate the entire cut over its footprint to stop it flashing.
    float deck=abs(vRoad.z);
    if (deck<.67) {
      float alpha=(1.-smoothstep(.086-alongSoft,.11+alongSoft,deck))*min(1.,.11/alongSoft);
      float steel=1.-smoothstep(.015-alongSoft,.016+alongSoft,abs(deck-.054));
      float slot=1.-smoothstep(.023-alongSoft,.034+alongSoft,deck);
      float pin=abs(fract(mid*4.)-.5);
      float studs=(1.-smoothstep(.05,.083+foot,pin))*(1.-smoothstep(.018,.046,alongSoft));
      vec3 zinc=vec3(.331,.348,.369)*(.78+.5*grain)*(1.-studs*.61);
      vec3 joint=mix(vec3(.041,.039,.037)*(1.-.882*slot),zinc,steel);
      diffuseColor.rgb=mix(diffuseColor.rgb,joint,alpha);
      metalDetail=alpha*steel;
      water*=1.-alpha;
    }
  }
#endif
`
