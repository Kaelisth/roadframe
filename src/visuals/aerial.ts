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
