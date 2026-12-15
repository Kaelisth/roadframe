import { CanvasTexture, SRGBColorSpace, Vector4, type MeshStandardMaterial } from 'three'
import type { LandmarkSite } from '../map/landmarkFootprints'

/** A single original print for the wraparound display and luminous fascia.
 * Reserve the white texels on the right for LED coves in the same draw. */
export function tokyoDisplay() {
  if (typeof window === 'undefined') return null
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=1024
  const g=canvas.getContext('2d')!
  g.fillStyle='#fff'
  g.fillRect(0,0,1024,1024)
  g.save()
  g.beginPath()
  g.rect(0,0,1024,743)
  g.clip()
  const night=g.createLinearGradient(0,0,848,574)
  for (const [i,v] of ['#141532','#44194e','#752354','#190e29'].entries()) night.addColorStop(i/3,v)
  g.fillStyle=night
  g.fillRect(0,0,1024,743)
  // Coloured ribbons are traced around a common axis for a lenticular effect.
  for (let j=0;j<3;j++) {
    const ink=g.createLinearGradient(190,103+j*210,676,391+j*126)
    ink.addColorStop(0,['#6edcff','#ff634e','#ffdaf2'][j])
    ink.addColorStop(.45,['#525cdd','#ffa16e','#ef386b'][j])
    ink.addColorStop(1,['#c83985','#ff2e69','#9439c5'][j])
    g.strokeStyle=ink
    for (let i=0;i<46;i++) {
      const k=i/45
      g.lineWidth=.96+3.8*k
      g.beginPath()
      g.moveTo(-50,373+244*j-180*k)
      g.bezierCurveTo(180,674-419*k,241,40+148*k,486+111*k,336+73*j)
      g.bezierCurveTo(865,664-134*j-115*k,743,-142+274*j+74*k,1140,120+151*j+312*k)
      g.stroke()
    }
  }
  g.fillStyle='#fff6ef'
  for (const [x,y,r] of [[93,178,17],[312,565,11],[838,471,23],[893,523,8],[657,160,14],[217,121,6]]) {
    g.beginPath()
    for (let i=0;i<8;i++) {
      const d=i%2 ? r*.21 : r
      g.lineTo(x+Math.cos(i*Math.PI/4)*d,y+Math.sin(i*Math.PI/4)*d*1.4)
    }
    g.fill()
  }
  g.textAlign='center'
  g.fillStyle='#fff4e0'
  g.font='bold 36px Arial, sans-serif'
  g.fillText('S H I B U Y A',512,113)
  g.save()
  g.translate(513,373)
  g.rotate(-.13)
  g.shadowColor='#320c28'
  g.shadowBlur=12
  g.font='italic bold 150px Georgia, serif'
  g.fillText('Bloom',0,25,565)
  g.restore()
  g.font='600 28px Arial, sans-serif'
  g.fillText('T O K Y O    /    C O L L E C T I O N',512,658)
  g.restore()
  g.fillStyle='#2f1525'
  g.fillRect(0,751,850,273)
  g.fillStyle='#ff7391'
  g.textAlign='center'
  g.font='italic bold 268px Arial, sans-serif'
  g.fillText('109',392,974)
  g.font='bold 27px Arial, sans-serif'
  g.fillStyle='#ffc2aa'
  g.fillText('S H I B U Y A',405,791)
  const texture=new CanvasTexture(canvas)
  texture.name='Shibuya · curved LED print'
  texture.colorSpace=SRGBColorSpace
  // The solid LED trim shares one texel. Use trilinear mip filtering here
  // too: the trim's zero-area UVs cannot define an anisotropic footprint.
  return texture
}

const stone = /* glsl */ `
  vec3 p = vSurvey;
  // Stagger the limestone joints. Fade these well before they become subpixel.
  vec2 uv = vec2(p.x+p.z,p.y)/vec2(2.08,.81);
  vec2 grad = fwidth(uv);
  uv.x += .5*mod(floor(uv.y),2.);
  vec2 edge = abs(fract(uv+.5)-.5);
  vec2 seam = 1.-smoothstep(vec2(.004),vec2(.011)+.61*grad,edge);
  float blocks = fract(sin(dot(floor(uv),vec2(7.24,84.44)))*97.783);
  float proximity = 1.-smoothstep(.08,.47,max(grad.x,grad.y));
  float course = 1.-.31*max(seam.x,seam.y)*proximity;
  float ao = .59+.41*smoothstep(.0,3.7,p.y);
  float cut = length(vec2(p.x,max(0.,p.y-21.)));
  ao *= .68+.32*smoothstep(7.35,8.32,cut);
  diffuseColor.rgb *= course * ao * (1.+(blocks-.5)*.10*proximity);
  float dist = length(vec2(abs(p.x)-15.,p.y*.21));
  float pool = 1.-smoothstep(0.,10.,dist);
  float spots = .57+.43*cos(p.x*.67);
  float lamp = (.28+spots*pool)*(.46+.54*min(1.,abs(p.z)*.09));
  totalEmissiveRadiance += vec3(1.,.551,.202)*diffuseColor.rgb*lamp*uNight;
`

const glazing = /* glsl */ `
  vec3 p = vSurvey;
  float level = floor(p.y/4.21);
  float span = (p.x+p.z)*.52;
  #ifdef DRUM
    float theta = atan(p.x-6.2,p.z-1.4);
    if (p.x>-.1 && p.y<33.) span=theta*10.18;
    if (p.y<5.) level=0.;
  #endif
  // Glass panels and silver trim share one metal batch.
  if (max3(vColor.rgb) < .26) {
    float seed = fract(sin(dot(vec2(floor(span),level),vec2(31.7,5.3)))*917.41);
    vec2 pane=vec2(fract(span),fract(p.y/4.21));
    float aa = min(.48,fwidth(span));
    float frame = smoothstep(.025-aa,.07+aa,min(pane.x,1.-pane.x));
    float room = smoothstep(.61,.84,seed);
    vec3 glow = mix(vec3(.64,.81,1.),vec3(1.,.66,.31),smoothstep(.17,.74,fract(seed*13.)));
    float blind = .56+.44*smoothstep(.2,.38,pane.y);
    #ifdef DRUM
      if (p.y<4.3) { room=.53+.31*seed; blind=1.; }
      if (p.y>33.) room=0.;
    #endif
    totalEmissiveRadiance += glow * uNight * room * blind * (frame*.87+.06);
  }
`

/** Survey-local detail is independent of camera position and origin shifts. */
export function finishMonument(mat: MeshStandardMaterial, site: LandmarkSite, masonry: boolean, night: {value:number}) {
  if (masonry !== (site.id==='paris')) return
  const datum = new Vector4(site.east,site.south,Math.cos(site.yaw),Math.sin(site.yaw))
  mat.customProgramCacheKey = () => 'landmark-' + site.id
  mat.onBeforeCompile = shader => {
    shader.uniforms.uDatum = { value: datum }
    shader.uniforms.uNight = night
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
        uniform vec4 uDatum;
        varying vec3 vSurvey;`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vec2 pt=position.xz-uDatum.xy;
        vSurvey=vec3(dot(pt,vec2(uDatum.z,-uDatum.w)),position.y,dot(pt,uDatum.wz));`)
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        ${site.id==='tokyo' ? '#define DRUM' : ''}
        uniform float uNight;
        varying vec3 vSurvey;`)
      .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
        { ${masonry ? stone : glazing} }`)
  }
}
