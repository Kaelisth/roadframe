/** Survey-forward Japanese markings, reflector studs, kerf joints and
 * linear sodium / mercury pools. All lie on the asphalt BRDF, no z-bias. */
export const tokyoStripes=/*glsl*/`
#ifdef RF_DAIBA
  if(express){
    float u=vRoadDistance, x=vRoad.x-.5*width, tx=abs(x);
    float fade=1.-smoothstep(.08,.88,edgeSoft);
    float sharp=1.-smoothstep(.074,1.1,alongSoft);
    float boundary=abs(fromEdge-.32);
    float gutter=1.-smoothstep(.09,.21+edgeSoft,fromEdge);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.13,.14,.148)*(.59+aggregate.r),gutter);
    float outer=1.-smoothstep(.073-edgeSoft,.081+edgeSoft,boundary);
    float dash=1.-smoothstep(3.93-alongSoft,4.01+alongSoft,abs(mod(u+6.,20.)-10.));
    float centre=(1.-smoothstep(.077-edgeSoft,.087+edgeSoft,tx))*mix(.399,dash,sharp);
    float marking=max(outer,centre*smoothstep(6.2,6.89,width));
    // Ribbed metal expansion joints across each concrete roadway bay.
    float lip=abs(mod(u+8.,37.5)-18.75);
    float saw=abs(fract(vRoad.x*12.)-.5)*.087;
    float band=1.-smoothstep(.145-alongSoft,.17+alongSoft,lip);
    diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.055,.06,.069),sharp*band);
    diffuseColor.rgb*=1.-.76*sharp*(1.-smoothstep(.014-alongSoft,.022+alongSoft,abs(lip-.013-saw)));
    metalDetail=max(metalDetail,sharp*band*.75);
    float grid=1.-smoothstep(.16-alongSoft,.18+alongSoft,abs(u-2.8));
    float box=abs(mod(u+49.+7.5*step(0.,x),15.)-7.5);
    if(abs(u)<77.&&u<0.){
      float crossline=(1.-smoothstep(.061-alongSoft,.063+alongSoft,box))*step(abs(tx-1.69),1.2);
      float leg=(1.-smoothstep(.043-edgeSoft,.067+edgeSoft,abs(abs(tx-1.69)-1.2)))*step(box,1.025);
      marking=max(marking,max(leg,crossline)*sharp);
    }
    float mark=clamp(max(marking*fade,grid*sharp)*(.78+.32*grain)*(1.-.73*band*sharp),0.,1.);
    float patina=.98-.31*wheelWear;
    // <color_fragment> multiplies the entire road by its dark binder
    // tint after this block. Cancel that only on the thermoplastic.
    vec3 ivory=vec3(.711,.713,.683)/max(vColor.rgb,vec3(.08));
    diffuseColor.rgb=mix(diffuseColor.rgb,ivory*patina,mark);
    wheelWear*=1.-.68*mark;
  }
#endif`

export const expressLamps=/*glsl*/`
#ifdef RF_DAIBA
  if(express){
    float u=vRoadDistance;
    float d=abs(mod(u+18.,36.)-18.);
    float pool=exp2(-d*d*.013);
    float rib=1.-smoothstep(0.,1.6,abs(mod(u+5.,10.)-5.));
    float lateral=abs(vRoad.x-.5*vRoad.y);
    float spill=smoothstep(.3,3.8,lateral);
    float stripes=1.-smoothstep(.5,6.,alongSoft);
    outgoingLight*=mix(1.,.386,covered);
    outgoingLight*=1.-.155*rib*covered*stripes;
    vec3 warm=vec3(.372,.246,.136)*(.53+1.16*pool);
    vec3 cool=vec3(.207,.303,.364)*(.85+.28*pool+.39*rib*stripes);
    vec3 lit=mix(warm,cool,covered)*(.71+.38*spill);
    outgoingLight+=diffuseColor.rgb*lit*(uNightFactor+.26*covered);
    float gap=abs(mod(u-.54,10.)-5.);
    float mark=abs(abs(lateral-.5*vRoad.y)+.01-.192);
    float stud=(1.-smoothstep(.025-edgeSoft,.048+edgeSoft,mark))*(1.-smoothstep(.048-alongSoft,.077+alongSoft,gap));
    outgoingLight+=vec3(1.,.58,.203)*stud*(.2+.85*uNightFactor)*(1.-smoothstep(.048,.6,alongSoft));
  }
#endif`
