import {
  FramebufferTexture, LinearFilter, Matrix4, Vector2, Vector3, Vector4,
  type Object3D, type PerspectiveCamera, type WebGLRenderer, type WebGLRenderTarget,
} from 'three'

/** Reconstruct the body in its own frame. A single pixel at the roof line
 * can alternate between glass, paint and distant road. Retain only history
 * at the reprojected body depth. The trim stays crisp when the car turns. */
export const coachShader=/*glsl*/`
  uniform sampler2D uEnamel;
  uniform mat4 uBodyFromView, uPreviousBody;
  uniform vec4 uPlate, uPrevPlate;
  uniform float uRetention;
  vec4 paintResolve(vec2 uv, vec3 p, vec3 rgb) {
    vec2 localUV=(uv-uPlate.xy)/uPlate.zw;
    if (uRetention<0. || -p.z>15. || max(abs(localUV.x-.5),abs(localUV.y-.5))>.5)
      return vec4(rgb,0.);
    vec3 q=(uBodyFromView*vec4(p,1.)).xyz;
    if(abs(q.x)>1.13 || abs(q.z)>2.46 || q.y<.31 || q.y>1.59)return vec4(rgb,0.);
    vec4 clip=uPreviousBody*vec4(q,1.);
    vec2 src=(clip.xy/max(.01,clip.w)*.5+.5-uPrevPlate.xy)/uPrevPlate.zw;
    float margin=.5-max(abs(src.x-.5),abs(src.y-.5));
    if(uRetention>0. && margin>.0 && clip.w>.0) {
      vec4 past=textureLod(uEnamel,src,0.);
      float error=abs(past.a*16.-clip.w);
      // At grazing angles the four taps can straddle the rear window
      // and sky. A zero-alpha background is not a nearer occluder.
      float crown=smoothstep(1.06,1.24,q.y)*(1.-smoothstep(.81,1.32,abs(q.z)));
      if(crown>.0 && error>.114){
        ivec2 size=textureSize(uEnamel,0);
        ivec2 at=clamp(ivec2(src*vec2(size)-.5),ivec2(0),size-2);
        vec4 z=vec4(texelFetch(uEnamel,at,0).a,texelFetch(uEnamel,at+ivec2(1,0),0).a,
                    texelFetch(uEnamel,at+ivec2(0,1),0).a,texelFetch(uEnamel,at+ivec2(1),0).a);
        z=abs(z*16.-clip.w);
        error=mix(error,min(error,min(min(z.x,z.y),min(z.z,z.w))),crown);
      }
      float weight=uRetention*(1.-smoothstep(.114+.082*crown,.44+.22*crown,error))*smoothstep(0.,.04,margin);
      // Clip in display-referred luminance. Reject disocclusions and
      // genuinely different lighting without suppressing small glints.
      vec2 lum=vec2(dot(rgb,vec3(.213,.715,.072)),dot(past.rgb,vec3(.213,.715,.072)));
      lum=lum/(lum+.39);
      weight*=1.-smoothstep(.093,.41,abs(lum.x-lum.y));
      // Keep all the lettering, lamps, wheels and registration at native
      // sharpness. Only the greenhouse and upper paint retain history.
      weight*=smoothstep(.704,.978,q.y)*(1.-smoothstep(1.53,1.97,abs(q.z)));
      rgb=mix(rgb,past.rgb,weight);
    }
    return vec4(rgb,-p.z/16.);
  }
`

/** Reuse SMAA's colour resolve and store just a tight crop on the GPU.
 * No camera jitter, readback, scene redraw or screen-sized history pass. */
export class CoachResolve {
  private readonly origin=new Vector2()
  private readonly centre=new Vector3()
  private readonly clip=new Matrix4()
  private valid=false
  readonly uniforms={
    uEnamel:{value:null as FramebufferTexture|null},
    uBodyFromView:{value:new Matrix4()},
    uPreviousBody:{value:new Matrix4()},
    uPlate:{value:new Vector4(0,0,1,1)},
    uPrevPlate:{value:new Vector4(0,0,1,1)},
    uRetention:{value:-1},
  }

  reset(){this.valid=false}

  prepare(target:WebGLRenderTarget,camera:PerspectiveCamera,body:Object3D|undefined,dt:number){
    const u=this.uniforms
    if(!body || !body.visible){
      this.dispose()
      return
    }
    const w=Math.max(1,Math.floor(target.width)),h=Math.max(1,Math.floor(target.height))
    const cw=Math.min(w,640,Math.ceil(h*.648)),ch=Math.min(h,368,Math.ceil(h*.442))
    const texture=u.uEnamel.value
    if(!texture||texture.image.width!==cw||texture.image.height!==ch||texture.type!==target.texture.type){
      this.dispose()
      const plate=new FramebufferTexture(cw,ch)
      plate.name='Clear coat · local history'
      plate.type=target.texture.type
      plate.minFilter=plate.magFilter=LinearFilter
      u.uEnamel.value=plate
    }
    body.updateWorldMatrix(true,false)
    u.uBodyFromView.value.copy(body.matrixWorld).invert().multiply(camera.matrixWorld)
    this.clip.multiplyMatrices(camera.matrixWorldInverse,body.matrixWorld).premultiply(camera.projectionMatrix)
    const p=this.centre.set(0,.92,.55).applyMatrix4(this.clip)
    this.origin.set(Math.min(w-cw,Math.max(0,Math.round((p.x+1)*w*.5-cw*.5))),
                    Math.min(h-ch,Math.max(0,Math.round((p.y+1)*h*.5-ch*.5))))
    u.uPlate.value.set(this.origin.x/w,this.origin.y/h,cw/w,ch/h)
    u.uRetention.value=this.valid&&dt>0&&dt<.1?Math.min(.83,Math.exp(-10.6*dt)):0
  }

  capture(renderer:WebGLRenderer,source:WebGLRenderTarget) {
    const u=this.uniforms
    if(!u.uEnamel.value)return
    const target=renderer.getRenderTarget()
    try{
      renderer.setRenderTarget(source)
      renderer.copyFramebufferToTexture(u.uEnamel.value,this.origin)
      u.uPreviousBody.value.copy(this.clip)
      u.uPrevPlate.value.copy(u.uPlate.value)
      this.valid=true
    }finally{
      renderer.setRenderTarget(target)
    }
  }

  dispose(){
    this.valid=false
    this.uniforms.uRetention.value=-1
    this.uniforms.uEnamel.value?.dispose()
    this.uniforms.uEnamel.value=null
  }
}
