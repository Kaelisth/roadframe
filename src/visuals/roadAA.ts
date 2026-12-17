import { Vector2 } from 'three'
import type { OutputPass } from 'three/addons/postprocessing/OutputPass.js'

/** Fast quality has no SMAA targets. Reconstruct narrow lines at the last
 * sample, before ACES, so cables and edges stay legible on a small screen.
 * Estimate the tangent in compressed luminance. Keep sharp flat areas,
 * reduce subpixel contrast at corners, and limit the influence of HDR bulbs. */
const resolve=/* glsl */ `
uniform vec2 uFastTexel;
float displayLuma(vec3 c){
  float y=max(0.,dot(c,vec3(.23,.68,.09)));
  return sqrt(y/(1.+y));
}
vec3 roadAA(vec2 p,vec3 c){
  vec2 x=vec2(uFastTexel.x,0.),y=vec2(0.,uFastTexel.y);
  vec3 a=texture2D(tDiffuse,p-x).rgb,b=texture2D(tDiffuse,p+x).rgb;
  vec3 d=texture2D(tDiffuse,p-y).rgb,e=texture2D(tDiffuse,p+y).rgb;
  float l=displayLuma(c),w=displayLuma(a),r=displayLuma(b);
  float s=displayLuma(d),n=displayLuma(e);
  float lo=min(l,min(min(w,r),min(s,n)));
  float hi=max(l,max(max(w,r),max(s,n)));
  float range=hi-lo;
  if(range<max(.045,hi*.145))return c;
  vec2 t=vec2(s-n,r-w);
  float span=max(abs(t.x),abs(t.y));
  t*=uFastTexel*.86/max(.001,span);
  vec3 along=.5*(texture2D(tDiffuse,p+t).rgb+texture2D(tDiffuse,p-t).rgb);
  vec3 sub=mix(c,(a+b+d+e)*.25,.5);
  float fine=smoothstep(.15,.9,abs(l-(w+r+s+n)*.25)/range);
  vec3 smoothEdge=mix(along,sub,max(fine,1.-smoothstep(.04,.21,span)));
  return mix(c,min(smoothEdge,c*1.8+.63),.62*smoothstep(.054,.235,range));
}
`
export function fitRoadAA(pass:OutputPass) {
  const texel=new Vector2()
  const shader=pass.material
  shader.uniforms.uFastTexel={value:texel}
  shader.fragmentShader=shader.fragmentShader
    .replace('uniform sampler2D tDiffuse;',`uniform sampler2D tDiffuse;\n${resolve}`)
    .replace('gl_FragColor = texture2D( tDiffuse, vUv );',`
      gl_FragColor = texture2D( tDiffuse, vUv );
      if(uFastTexel.x>0.)gl_FragColor.rgb=roadAA(vUv,gl_FragColor.rgb);
    `)
  return (fast:boolean,width:number,height:number)=>{
    if(fast)texel.set(1/Math.max(width,1),1/Math.max(height,1))
    else texel.set(0,0)
  }
}
