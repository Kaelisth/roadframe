import {
  DepthTexture, NearestFilter, UnsignedIntType, type PerspectiveCamera, type ShaderMaterial, type WebGLRenderTarget,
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

float obscurance(vec2 uv) {
  vec3 p = viewAt(uv);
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
  const strength = { value:1 }
  material.uniforms.uCityDepth = { value:depth }
  material.uniforms.uUnproject = { value:camera.projectionMatrixInverse }
  material.uniforms.uObscurance = strength
  material.fragmentShader = material.fragmentShader
    .replace('void main()', shader + '\nvoid main()')
    .replace('gl_FragColor = SMAANeighborhoodBlendingPS( vUv, vOffset, tColor, tDiffuse );',
      `vec4 street = SMAANeighborhoodBlendingPS( vUv, vOffset, tColor, tDiffuse );
       float light = dot(street.rgb,vec3(.2126,.7152,.0722));
       float shade = obscurance(vUv) * (1.-smoothstep(.44,1.48,light));
       street.rgb *= 1. - shade*vec3(1.,.955,.86);
       gl_FragColor = street;`)
  return {
    strength,
    dispose() {
      // Three owns and releases the depth attachment with its render target.
      // Dispose first so the depth handle remains reachable during deletion.
      if (target.depthTexture === depth) {
        target.dispose()
        target.depthTexture = null
      }
    },
  }
}
