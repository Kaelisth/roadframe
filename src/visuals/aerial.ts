/** All opaque objects on a pass must share its aerial perspective. Using
 * the short urban Exp2 curve on the highway alone draws a sky-coloured
 * ribbon against the dark hillside. Retain the near white-out in fog. */
export const mountainHaze=/*glsl*/`
  #ifdef USE_FOG
    float rangeM=max(0.,vFogDepth);
    float moisture=max(0.,fogDensity-.00305);
    float optical=rangeM*(fogDensity*.168+moisture*.63);
    float haze=1.-exp(-optical*(.79+.21*smoothstep(.0,380.,rangeM)));
    gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,haze);
  #endif
`
