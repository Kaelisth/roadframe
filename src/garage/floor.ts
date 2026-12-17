import {
  Color, HalfFloatType, Matrix4, Mesh, PerspectiveCamera, PlaneGeometry, ShaderMaterial, UnsignedByteType,
  Vector2, Vector3, WebGLRenderTarget, type Scene, type WebGLRenderer,
} from 'three'
import type { Fixtures } from './hall'

/** The reflected frame contains only the car and is shared across the
 * polished turntable. Nothing in the driving scene is rendered here. */
export function turntable(hdr:boolean) {
  const rt=new WebGLRenderTarget(2,2,{type:hdr?HalfFloatType:UnsignedByteType})
  rt.texture.name='Workshop · floor mirror'
  const virtual=new PerspectiveCamera()
  const look=new Vector3(),old=new Color()
  const matrix=new Matrix4()
  const u={
    reflected:{value:rt.texture}, reflectedVP:{value:matrix},
    stepUV:{value:new Vector2(1,1)}, deck:{value:new Color()},
    lights:{value:new Color()}, lightColor:{value:new Color()},
    lamp:{value:0}, tail:{value:0}, tire:{value:0},extent:{value:2.22},
  }
  const floor=new Mesh(new PlaneGeometry(34,34),new ShaderMaterial({
    uniforms:u,
    vertexShader:`
      varying vec3 vPoint;
      uniform mat4 reflectedVP;
      varying vec4 vScreen;
      void main(){
        vec4 world=modelMatrix*vec4(position,1.);
        vPoint=world.xyz;
        vScreen=reflectedVP*world;
        gl_Position=projectionMatrix*viewMatrix*world;
      }`,
    fragmentShader:`
      varying vec3 vPoint;
      varying vec4 vScreen;
      uniform sampler2D reflected;
      uniform vec3 deck,lights,lightColor;
      uniform vec2 stepUV;
      uniform float lamp,tail,tire,extent;
      float dust(vec2 p){
        vec3 d=fract(vec3(p.xyx)*.1031);
        d+=dot(d,d.yzx+33.33);
        return fract((d.x+d.y)*d.z);
      }
      float box(vec2 q,vec2 halfSize){
        vec2 b=abs(q)-halfSize;
        return min(max(b.x,b.y),0.)+length(max(b,0.));
      }
      float stroke(float d,float width,float aa){
        return 1.-smoothstep(width-aa,width+aa,abs(d));
      }
      void main(){
        vec2 p=vPoint.xz;
        float r=length(p);
        float grain=dust(floor(p*279.))-.5;
        float pixels=max(.0005,fwidth(r));
        float a=atan(p.x,p.y);
        vec3 eye=normalize(cameraPosition-vPoint);
        float high=pow(1.-max(0.,eye.y),3.);
        float spot=exp2(-.021*r*r);
        float local=1.-smoothstep(3.62,3.665,r);
        vec3 diffuse=deck*(.31+.6*spot)*(.879+.121*local);
        float noise=grain*(1.-smoothstep(.012,.066,pixels))+.18*(dust(floor(gl_FragCoord.xy))-.5);
        diffuse*=1.+noise*.056;
        // Fine trowel seams outside, a spun metal lip and registration marks.
        vec2 panel=abs(fract((p+1.4)/2.8)-.5);
        diffuse*=1.-.31*stroke(min(panel.x,panel.y)*2.8,.003,pixels)*(1.-local);
        diffuse*=1.-.54*stroke(r-3.65,.017,pixels);
        diffuse+=lights*.42*stroke(r-3.675,.0045,pixels);
        float tick=abs(fract(a*30.557749+.5)-.5)*.115;
        float large=1.-step(.024,abs(fract(a*3.819719+.5)-.5));
        float mark=stroke(tick,.0045,pixels)*step(3.481-.083*large,r)*step(r,3.554);
        diffuse+=lightColor*.244*mark;
        diffuse+=lights*.061*stroke(r-3.581,.005,pixels);
        vec3 ray=reflect(-eye,vec3(0.,1.,0.));
        vec2 key=p+ray.xz*(6./max(ray.y,.064));
        vec2 polar=normalize(ray.xz+.0001);
        float band=abs(abs(key.x)-1.55);
        float boxLight=exp2(-.36*band*band-.066*key.y*key.y);
        float wall=pow(max(0.,cos(4.*atan(polar.y,polar.x)+.55)),5.);
        diffuse+=lightColor*.23*boxLight;
        diffuse+=lights*(.04+wall*.14)*high;
        float dist=box(p,vec2(.687,extent-.36))-.255;
        // Soft key and broad bounced occlusion converge under the sill.
        float broad=smoothstep(-.38,1.26,dist);
        float contact=smoothstep(-.21,.271,dist);
        float penumbra=smoothstep(-.045,.56,box(p-vec2(.255,.27),vec2(.786,extent-.27))-.26);
        float shade=(.37+.63*broad)*(.184+.816*contact)*(.49+.51*penumbra);
        vec2 tireAt=vec2(abs(p.x)-(p.y<0.?.839:.877),abs(p.y)-(p.y<0.?1.34:1.33));
        float t=p.y<0.?sign(p.x)*tire:0.;
        tireAt=mat2(cos(t),sin(t),-sin(t),cos(t))*tireAt;
        float occlusion=box(tireAt,vec2(.124,.075));
        shade*=smoothstep(-.02,.126,occlusion);
        diffuse*=shade;
        // Low polished-concrete reflection. Fade and broaden with distance.
        vec2 uv=vScreen.xy/max(vScreen.w,1.e-3)*.5+.5;
        float edge=min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y));
        if(edge>0. && r<5.8){
          vec2 spread=stepUV*(.82+min(5.1,max(0.,dist)*3.6));
          vec4 col=texture2D(reflected,uv)*.31;
          col+=texture2D(reflected,uv+spread*vec2(.56,.86))*.205;
          col+=texture2D(reflected,uv-spread*vec2(.56,.86))*.205;
          col+=texture2D(reflected,uv+spread*vec2(-.64,1.63))*.14;
          col+=texture2D(reflected,uv-spread*vec2(-.64,1.63))*.14;
          vec3 reflection=col.rgb/(1.+col.rgb*.34);
          float gloss=(.152+.36*high)*exp2(-max(0.,dist)*1.35);
          gloss*=smoothstep(0.,.011,edge)*smoothstep(-.13,.071,occlusion);
          diffuse=diffuse*(1.-gloss*col.a)+reflection*gloss*shade;
        }
        float rear=abs(abs(p.x)-.617);
        float red=exp2(-6.3*rear*rear-5.6*(p.y-2.42)*(p.y-2.42));
        diffuse+=vec3(1.,.038,.014)*red*tail*shade;
        vec2 fog=vec2((abs(p.x)-.82)*.83,(p.y+4.)*.55);
        diffuse+=lightColor*lamp*exp2(-dot(fog,fog))*smoothstep(1.86,2.64,-p.y);
        gl_FragColor=vec4(diffuse,1.);
      }
    `,
  }))
  floor.name='Workshop · turntable'
  floor.rotation.x=-Math.PI*.5
  return {
    floor,
    lights(f:Fixtures,brake:boolean,head:boolean,extent:number,steering:number){
      u.deck.value.setHex(f.deck)
      u.lights.value.setHex(f.glow)
      u.lightColor.value.setHex(f.key)
      u.lamp.value=head?.89:.016
      u.tail.value=brake?.72:.089
      u.extent.value=extent
      u.tire.value=steering*.46
    },
    paint(renderer:WebGLRenderer,scene:Scene,camera:PerspectiveCamera,w:number,h:number) {
      const factor=Math.min(.57,832/Math.max(w,h))
      rt.setSize(Math.max(2,Math.round(w*factor)),Math.max(2,Math.round(h*factor)))
      u.stepUV.value.set(1/rt.width,1/rt.height)
      virtual.copy(camera,false)
      virtual.position.y*=-1
      camera.getWorldDirection(look)
      look.y*=-1
      virtual.lookAt(look.add(virtual.position))
      virtual.updateMatrixWorld()
      matrix.multiplyMatrices(virtual.projectionMatrix,virtual.matrixWorldInverse)
      const bg=scene.background,alpha=renderer.getClearAlpha()
      renderer.getClearColor(old)
      const target=renderer.getRenderTarget()
      floor.visible=false
      scene.background=null
      try{
        renderer.setRenderTarget(rt)
        renderer.setClearColor(0,0)
        renderer.clear()
        renderer.render(scene,virtual)
      }finally{
        renderer.setRenderTarget(target)
        renderer.setClearColor(old,alpha)
        scene.background=bg
        floor.visible=true
      }
    },
    dispose(){floor.removeFromParent();floor.geometry.dispose();floor.material.dispose();rt.dispose()},
  }
}
