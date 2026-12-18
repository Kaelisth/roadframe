import {
  Color, DepthTexture, LinearFilter, Matrix4, Mesh, NearestFilter, PerspectiveCamera,
  PlaneGeometry, Scene, ShaderMaterial, UnsignedIntType, Vector3, Vector4, WebGLRenderTarget,
  type Light, type Object3D, type Texture, type WebGLRenderer,
} from 'three'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'

// Keep vehicle sampling entirely out of the world, water and mirror passes.
const detailLayer=29
const vertexShader=/* glsl */`
  varying vec2 vLocal;
  uniform vec4 crop;
  void main() {
    vLocal=uv;
    gl_Position=vec4(2.*(crop.xy+uv*crop.zw)-1.,0.,1.);
  }`
const fragmentShader=/* glsl */`
  varying vec2 vLocal;
  uniform sampler2D enamel;
  uniform highp sampler2D enamelDepth;
  uniform bool tall, narrow;
  float nearestPair(ivec2 at) {
    float z=texelFetch(enamelDepth,at,0).r;
    return narrow?z:min(z,texelFetch(enamelDepth,at+ivec2(1,0),0).r);
  }
  void main() {
    // The isolated car was drawn on transparent black. Each bilinear
    // lookup integrates a 2x2 block in premultiplied, scene-linear light.
    ivec2 size=textureSize(enamelDepth,0);
    vec2 off=vec2(0.,1./float(size.y));
    vec4 color=tall?.5*(texture(enamel,vLocal-off)+texture(enamel,vLocal+off)):texture(enamel,vLocal);
    if(color.a<.002)discard;
    // At low resolutions a subpixel shift can make the last covered row
    // jump from 0 to 25%. Give that row a small optical shoulder. Do not
    // integrate across fully opaque typography or the light bar.
    if(tall && color.a<.998) {
      vec4 shoulder=texture(enamel,vLocal-2.74*off)+texture(enamel,vLocal+2.74*off);
      color=.78*color+.11*shoulder;
    }
    ivec2 block=ivec2(narrow?1:2,tall?4:2);
    ivec2 at=ivec2(vLocal*vec2(size/block))*block;
    float depth=min(nearestPair(at),nearestPair(at+ivec2(0,1)));
    if(tall)depth=min(depth,min(nearestPair(at+ivec2(0,2)),nearestPair(at+ivec2(0,3))));
    // Compare against buildings, traffic and rails. Also retain the depth
    // for the later screen-space contact and reprojection passes.
    gl_FragDepth=depth;
    gl_FragColor=color;
  }`

/** One normal scene pass with optional local coverage AA for the hero car.
 * The opaque roof line can be only a couple of pixels tall at speed. It needs
 * real subpixel coverage; reprojecting colour alone loses occluding edges. */
export class VehiclePass extends RenderPass {
  subject?:Object3D
  economical=false
  private readonly detail=new PerspectiveCamera()
  private readonly transform=new Matrix4()
  private readonly point=new Vector3()
  private readonly tint=new Color()
  private readonly parts:Object3D[]=[]
  private readonly masks:number[]=[]
  private readonly overlay=new Scene()
  private readonly uniforms={
    enamel:{value:null as Texture|null},
    enamelDepth:{value:null as DepthTexture|null},
    crop:{value:new Vector4()},
    tall:{value:false},narrow:{value:false},
  }
  private readonly plate=new Mesh(new PlaneGeometry(2,2),new ShaderMaterial({
    uniforms:this.uniforms, vertexShader,fragmentShader,
    transparent:true,premultipliedAlpha:true,depthTest:true,depthWrite:true,
  }))
  private surface?:WebGLRenderTarget

  constructor(scene:Scene,private readonly eye:PerspectiveCamera,private readonly daylight:Light[]){
    super(scene,eye)
    this.plate.name='Coachwork · subpixel coverage'
    this.plate.frustumCulled=false
    this.overlay.add(this.plate)
  }

  private fit(body:Object3D,world:WebGLRenderTarget) {
    const w=Math.floor(world.width), h=Math.floor(world.height)
    if(w<2||h<2)return false
    body.updateWorldMatrix(true,false)
    const m=this.transform.multiplyMatrices(this.eye.matrixWorldInverse,body.matrixWorld)
    m.premultiply(this.eye.projectionMatrix)
    let xl=w,xr=0,yb=h,yt=0
    for(let i=0;i<8;i++){
      const p=this.point.set(i&1?1.19:-1.19,i&2?1.67:-.12,i&4?2.55:-2.55).applyMatrix4(m)
      if(p.z< -1||p.z>1)return false
      const x=(p.x+1)*w*.5, y=(p.y+1)*h*.5
      xl=Math.min(xl,x);xr=Math.max(xr,x)
      yb=Math.min(yb,y);yt=Math.max(yt,y)
    }
    // Fixed footprint per render resolution. A moving spring or rotating
    // camera never reallocates the target or shifts the subpixel pattern.
    const scale=.81+.19*Math.min(1,w/h)
    const cw=Math.min(w,1024,Math.ceil(h*.755*scale))
    const ch=Math.min(h,800,Math.ceil(h*.492*scale))
    if(xr-xl+4>cw||yt-yb+4>ch||xl>=w||xr<=0||yb>=h||yt<=0)return false
    const x=Math.min(w-cw,Math.max(0,Math.round((xl+xr-cw)*.5)))
    const y=Math.min(h-ch,Math.max(0,Math.round((yb+yt-ch)*.5)))
    this.uniforms.crop.value.set(x/w,y/h,cw/w,ch/h)
    this.detail.copy(this.eye,false)
    this.detail.layers.set(detailLayer)
    // Off-axis crop leaves clip.z and clip.w exactly as in the world pass.
    m.set(w/cw,0,0,(w-2*x-cw)/cw, 0,h/ch,0,(h-2*y-ch)/ch, 0,0,1,0, 0,0,0,1)
    this.detail.projectionMatrix.premultiply(m)
    this.detail.projectionMatrixInverse.copy(this.detail.projectionMatrix).invert()
    // Keep at least two rows through the near-horizontal roof line, even
    // on wide, high-DPI monitors. Cap HDR colour + depth at 19.5 MiB.
    const samples=cw*ch
    if(this.economical && samples>350000)return false
    const tall=!this.economical && samples<=156000,narrow=this.economical || samples>425000
    const sw=(narrow?1:2)*cw,sh=(tall?4:2)*ch
    this.uniforms.narrow.value=narrow
    this.uniforms.tall.value=tall
    if(!this.surface||this.surface.width!==sw||this.surface.height!==sh||this.surface.texture.type!==world.texture.type){
      this.release()
      const depth=new DepthTexture(sw,sh,UnsignedIntType)
      depth.minFilter=depth.magFilter=NearestFilter
      const target=this.surface=new WebGLRenderTarget(sw,sh,{
        type:world.texture.type,minFilter:LinearFilter,magFilter:LinearFilter,depthTexture:depth,
      })
      target.texture.name='Coachwork · linear coverage'
      this.uniforms.enamel.value=target.texture
      this.uniforms.enamelDepth.value=depth
    }
    return true
  }

  private readonly select=(o:Object3D)=>{
    if(((o as Mesh).isMesh&&o.parent!==this.subject)||(o as Light).isLight){
      this.masks.push(o.layers.mask)
      this.parts.push(o)
      // Keep the beam in the street lighting pass and the contact shadow
      // on the road. Only the three actual coachwork batches move.
      if((o as Mesh).isMesh)o.layers.mask=0
    }
  }

  override render(r:WebGLRenderer,write:WebGLRenderTarget,world:WebGLRenderTarget,dt:number,mask:boolean) {
    if(!this.subject?.visible||this.renderToScreen||!this.fit(this.subject,world)){
      // A high-resolution resize or thermal downgrade can make even
      // the old crop unusable. Do not strand its depth buffer off-screen.
      this.release()
      super.render(r,write,world,dt,mask)
      return
    }
    const scene=this.scene,background=scene.background,matrices=scene.matrixWorldAutoUpdate
    const auto=r.autoClear,alpha=r.getClearAlpha(),initial=r.getRenderTarget()
    const face=r.getActiveCubeFace(),level=r.getActiveMipmapLevel()
    r.getClearColor(this.tint)
    this.subject.traverse(this.select)
    for(const light of this.daylight)this.select(light)
    try{
      // The street builds the current snapped shadow map first, even on
      // the exact frame of a teleport or floating-origin reset.
      super.render(r,write,world,dt,mask)
      for(const o of this.parts)o.layers.enable(detailLayer)
      scene.matrixWorldAutoUpdate=false
      scene.background=null
      r.autoClear=false
      r.setRenderTarget(this.surface!)
      r.setClearColor(0,0)
      r.clear()
      r.render(scene,this.detail)
      r.setRenderTarget(world)
      r.render(this.overlay,this.eye)
    }finally{
      for(let i=0;i<this.parts.length;i++)this.parts[i].layers.mask=this.masks[i]
      this.masks.length=this.parts.length=0
      scene.matrixWorldAutoUpdate=matrices
      scene.background=background
      r.setClearColor(this.tint,alpha)
      r.autoClear=auto
      r.setRenderTarget(initial,face,level)
    }
  }

  release(){
    this.surface?.dispose()
    this.surface=undefined
    this.uniforms.enamel.value=null
    this.uniforms.enamelDepth.value=null
  }

  override dispose(){
    this.release()
    this.subject=undefined
    this.plate.geometry.dispose()
    this.plate.material.dispose()
    this.overlay.clear()
  }
}
