import {
  Color, CylinderGeometry, Mesh, ShaderMaterial, type Scene,
} from 'three'
import { AXLES, makeBodywork, WHEEL_RADIUS } from '../vehicle/coachwork'
import { Panels } from '../vehicle/panels'
import type { VehicleModel } from '../vehicle/garage'
import type { Grade } from '../map/grade'
import { setIncline } from '../vehicle/attitude'
import type { Rival, ShadowPose } from '../game/shadowRun'
import type { Point } from '../game/roadGraph'

/** Preserve the silhouette of the recorded vehicle, including its wing or
 * roll hoops. Only one draw, no shadows, no physics or environment map. */
export function ghostBody(model:VehicleModel) {
  const panels=new Panels()
  const parts=makeBodywork(model,1,false)
  panels.add(parts.paint,0x999999)
  panels.add(parts.glass,0x555555)
  panels.add(parts.trim,0x302a26)
  panels.add(parts.metal,0xc3cdd8)
  panels.add(parts.head,0x00ff00)
  panels.add(parts.rear,0xff0000)
  for(const z of AXLES) for(const sign of [-1,1]) {
    const x=sign*(z<0?.839:.877)
    for(const [r,w,tint] of [[WHEEL_RADIUS,.264,0x0000ff],[.226,.278,0x00abff],[.071,.286,0x00ffff]]){
      panels.add(new CylinderGeometry(r,r,w,20).rotateZ(Math.PI/2).translate(x,WHEEL_RADIUS,z),tint)
    }
  }
  return panels.finish()
}

function hologram(rival:Rival) {
  const mesh=new Mesh(ghostBody(rival.model),new ShaderMaterial({
    transparent:true,depthWrite:false,vertexColors:true,
    uniforms:{
      presence:{value:.5},braking:{value:0},turn:{value:0},
      ink:{value:new Color(rival.type==='gold'?0xffb044:0x47e9fc)},
    },
    vertexShader:/*glsl*/`
      varying float height,edge,brakeGlow,lights,shine;
      uniform float turn;
      void main(){
        vec3 p=position,n=normal;
        bool wheel=color.b>.99 && color.r<.001;
        if(wheel && p.z<0.){
          vec2 offset=vec2(sign(p.x)*.839,-1.34);
          float angle=turn*.44,c=cos(angle),s=sin(angle);
          mat2 yaw=mat2(c,s,-s,c);
          p.xz=yaw*(p.xz-offset)+offset;
          n.xz=yaw*n.xz;
        }
        brakeGlow=step(.99,color.r)*(1.-step(.1,color.g));
        lights=step(.99,color.g)*(1.-step(.1,color.b));
        shine=wheel?.16+color.g*.87:color.g;
        vec4 v=modelViewMatrix*vec4(p,1.);
        edge=1.-clamp(dot(normalMatrix*n,normalize(-v.xyz)),0.,1.);
        height=p.y;
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:/*glsl*/`
      varying float height,edge,brakeGlow,lights,shine;
      uniform vec3 ink;
      uniform float presence,braking;
      void main(){
        float rim=edge*edge;
        float lines=.5+.5*sin(height*85.);
        lines=mix(lines,.5,smoothstep(.018,.075,fwidth(height)));
        vec3 tint=ink*(.31+shine*.74+lines*.19+rim*.82);
        tint=mix(tint,vec3(1.1,.97,.84),lights);
        tint=mix(tint,vec3(1.55,.054,.013)*(.7+braking),brakeGlow);
        gl_FragColor=vec4(tint,presence*(.136+.38*rim+.17*shine+.07*lines+.31*brakeGlow));
      }`,
  }))
  mesh.name='Time trial · ghost'
  mesh.renderOrder=2
  return mesh
}

export class GhostCar {
  private mesh?:ReturnType<typeof hologram>
  private rival?:Rival
  constructor(private scene:Scene){}
  update(rival:Rival|undefined,p:ShadowPose|undefined,driver:Point,grade?:Grade) {
    if(!rival || this.rival!==rival)this.dispose()
    if(!rival)return
    const d=p?Math.hypot(p.x-driver.x,p.z-driver.z):Infinity
    if(!p || d>209 || d<2.9){
      if(this.mesh)this.mesh.visible=false
      return
    }
    if(!this.mesh){
      this.rival=rival
      this.mesh=hologram(rival)
      this.scene.add(this.mesh)
    }
    const mesh=this.mesh
    mesh.visible=true
    mesh.position.set(p.x,p.y+(p.absolute?0:grade?.elevation(p.x,p.z)??0),p.z)
    setIncline(mesh.rotation,p.absolute?undefined:grade,p.x,p.z,-p.heading)
    if(p.pitch!==undefined)mesh.rotation.x=p.pitch
    mesh.material.uniforms.presence.value=Math.min(1,(d-2.9)/5,(209-d)/78)
    mesh.material.uniforms.braking.value=+p.braking
    mesh.material.uniforms.turn.value=p.steering
  }
  dispose(){
    if(!this.mesh)return
    this.mesh.removeFromParent()
    this.mesh.material.dispose()
    this.mesh.geometry.dispose()
    this.rival=this.mesh=undefined
  }
}
