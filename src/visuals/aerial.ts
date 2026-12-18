/** All opaque objects on a pass must share its aerial perspective. Using
 * the short urban Exp2 curve on the highway alone draws a sky-coloured
 * ribbon against the dark hillside. Retain the near white-out in fog. */
export const hazeOnPass=(rate:string)=>/*glsl*/`
  #ifdef USE_FOG
    float rangeM=max(0.,vFogDepth);
    float moisture=max(0.,fogDensity-.00305);
    float optical=rangeM*(fogDensity*${rate}+moisture*.63);
    float haze=1.-exp(-optical*(.79+.21*smoothstep(.0,380.,rangeM)));
    gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,haze);
  #endif
`
export const mountainHaze=hazeOnPass('.168')

/** Keep streets, the station canopy and the far ward on one optical
 * curve. Density also includes the photo haze dial. Fade the detailed
 * ground by the actual 2600 m clipping range. A distant tower may remain
 * visible above that layer. Fog requires the much shorter whiteout. */
export const valleyAir=(range:string,density:string)=>/*glsl*/`
    float rfDist=${range};
    float rfMist=${density};
    float rfClear=exp(-rfMist*rfDist*(.076+.000035*rfDist));
    float rfRain=exp(-pow(rfMist*rfDist,2.));
    float rfAir=mix(rfClear,rfRain,smoothstep(.00495,.0116,rfMist));
`
export const stationHaze=(range:string)=>/*glsl*/`
  #ifdef USE_FOG
    ${valleyAir(range,'fogDensity')}
    rfAir*=1.-smoothstep(2060.,2580.,rfDist);
    gl_FragColor.rgb=mix(fogColor,gl_FragColor.rgb,rfAir);
  #endif
`

// In a measured valley the ground uses actual perspective. Preserve the
// depth relationship between the ground, tree roots and foundations.
// Fold the tail alone before the far plane.
export const stationProjection=/*glsl*/`
  float farDepth=max(0.,-v.z-2110.);
  v*=min(1.,(2110.+431.*farDepth/(farDepth+431.))/max(.1,-v.z));
`
