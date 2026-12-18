import { CoachResolve, coachShader } from './coachResolve'
import { glassFilm } from './windshield'
import {
  Vector3, DepthTexture, NearestFilter, UnsignedIntType, type PerspectiveCamera, type ShaderMaterial, type WebGLRenderTarget,
} from 'three'

/** View-space ambient obscurance. Resolve in SMAA's existing neighbourhood
 * pass, before grading. One depth surface replaces the main renderbuffer.
 * No extra scene traversal, fullscreen draw or half-res halo at silhouettes. */
const shader = /* glsl */ `
uniform highp sampler2D uCityDepth;
uniform mat4 uUnproject;
uniform float uObscurance;
vec3 viewAt(vec2 uv) {
  float d = textureLod(uCityDepth, uv, 0.).r;
  vec4 h = uUnproject * vec4(2.*uv-1., 2.*d-1., 1.);
  return h.xyz / max(.00001,h.w);
}

uniform float uAperture;
uniform float uFocus;
vec3 defocus(vec2 uv,vec3 original) {
  float metres=max(.01,-viewAt(uv).z);
  float diff=abs(metres-uFocus);
  // Hold a slab around the chosen plane in focus. Far objects produce
  // circles of confusion that asymptotically approach a fixed angular size.
  float mask=smoothstep(1.36,3.1,diff);
  float coc=mask*clamp((diff-1.36)/metres*1.61,0.,1.);
  float extent=coc*uAperture*.00875;
  if(extent<resolution.y*.45) return original;
  vec2 p=vec2(.62349,.78183);
  vec3 sum=original;
  float weight=1.;
  for(int i=0;i<20;i++) {
    float radius=sqrt((float(i)+.7)/20.);
    vec2 q=uv+extent*p*vec2(resolution.x/resolution.y,1.)*radius;
    float z=-viewAt(q).z;
    // Reject taps on in-focus foreground silhouettes. Preserve the bright
    // discs from lamp lenses and signal bulbs in linear light.
    float pass=smoothstep(1.1,2.7,abs(z-uFocus))*smoothstep(.26,.71,z/metres);
    vec3 rgb=textureLod(tColor,q,0.).rgb;
    float w=pass*(1.+min(1.67,dot(rgb,vec3(.27,.51,.22))*.37));
    sum+=rgb*w;
    weight+=w;
    p=mat2(-.737369,.67549,-.67549,-.737369)*p;
  }
  return mix(original,sum/weight,smoothstep(.45,1.44,extent/resolution.y));
}

float obscurance(vec2 uv,vec3 p) {
  float depth = -p.z;
  // Derivatives give poor normals at depth discontinuities. Select the
  // closer neighbour in each axis. Flat surfaces never self-shadow.
  if (depth > 117. || depth < .09) return 0.;
  vec3 dx = viewAt(uv+vec2(resolution.x,0.))-p;
  vec3 dy = viewAt(uv+vec2(0.,resolution.y))-p;
  vec3 nx = p-viewAt(uv-vec2(resolution.x,0.));
  vec3 ny = p-viewAt(uv-vec2(0.,resolution.y));
  if (abs(dx.z)>abs(nx.z)) dx=nx;
  if (abs(dy.z)>abs(ny.z)) dy=ny;
  vec3 n = cross(dx,dy);
  n *= inversesqrt(max(dot(n,n),1.e-14));
  float pixel = max(.00008,2.*depth*resolution.y*uUnproject[1][1]);
  float radius = clamp(.62 + depth*.032,.67,2.67);
  float ring = clamp(.36*radius/pixel,3.,42.);
  // Interleaved gradient rotation. Fixed per framebuffer pixel, independent
  // of the clock. Opposing taps reduce directional bias on thin mouldings.
  float turn = fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715))))*.785398;
  vec2 dir = vec2(cos(turn),sin(turn));
  float proximity = 0.;
  for (int i=0;i<5;i++) {
    float spread = 1.+ring*(.064+.049*float(i*i));
    vec2 offset = floor(dir*spread+.5)*resolution;
    for (int j=0;j<2;j++) {
      vec3 a = viewAt(uv+(j==0 ? offset : -offset))-p;
      float d2 = dot(a,a);
      float fade = max(0.,1.-d2/(radius*radius));
      float facing = (dot(n,a)-.005-.32*pixel)*inversesqrt(max(d2,.0001));
      proximity += max(0.,facing-.046)*fade*fade;
    }
    dir = mat2(-.73737,.67549,-.67549,-.73737)*dir;
  }
  return min(.49,proximity*.159)*uObscurance*(1.-smoothstep(72.,116.,depth));
}
`

export function contactShade(target: WebGLRenderTarget, material: ShaderMaterial, camera: PerspectiveCamera) {
  target.dispose()
  const depth = new DepthTexture(target.width,target.height,UnsignedIntType)
  depth.name = 'Street depth · contact shadows'
  depth.minFilter = depth.magFilter = NearestFilter
  depth.generateMipmaps = false
  target.depthTexture = depth
  const glass={value:new Vector3(-1,0,0)}
  const coach=new CoachResolve()
  Object.assign(material.uniforms,coach.uniforms)
  material.uniforms.uWindshield=glass
  const strength = { value:1 }
  const aperture={value:0},focus={value:7}
  material.uniforms.uAperture=aperture
  material.uniforms.uFocus=focus
  material.uniforms.uCityDepth = { value:depth }
  material.uniforms.uUnproject = { value:camera.projectionMatrixInverse }
  material.uniforms.uObscurance = strength
  material.fragmentShader = material.fragmentShader
    .replace('void main()', shader + coachShader + glassFilm + '\nvoid main()')
    .replace('gl_FragColor = SMAANeighborhoodBlendingPS( vUv, vOffset, tColor, tDiffuse );',
      `vec4 street = SMAANeighborhoodBlendingPS( vUv, vOffset, tColor, tDiffuse );
       float light = dot(street.rgb,vec3(.2126,.7152,.0722));
       vec3 eye=viewAt(vUv);
       float shade = obscurance(vUv,eye) * (1.-smoothstep(.44,1.48,light));
       street.rgb *= 1. - shade*vec3(1.,.955,.86);
       if (uAperture > .0) street.rgb=defocus(vUv,street.rgb);
       if(uWindshield.x>=0.)street.rgb=rainOnGlass(vUv,street.rgb);
       gl_FragColor = paintResolve(vUv,eye,street.rgb);`)
  return {
    strength,aperture,focus,glass,coach,
    dispose() {
      coach.dispose()
      // Three owns and releases the depth attachment with its render target.
      // Dispose first so the depth handle remains reachable during deletion.
      if (target.depthTexture === depth) {
        target.dispose()
        target.depthTexture = null
      }
    },
  }
}
