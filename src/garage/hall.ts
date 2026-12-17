import {
  BoxGeometry, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PMREMGenerator, ShaderMaterial, Vector3,
  type Scene, type WebGLRenderer,
} from 'three'
import { Panels } from '../vehicle/panels'

export const rooms={
  frost:{
    wall:0x6c7685,glow:0xeffaff,trim:0x243344,deck:0x899199,
    key:0xfff5e6,edge:0xe3f2ff,sky:0xdce7fb,energy:1.25,exposure:.917,lights:.15,
  },
  amber:{
    wall:0x794435,glow:0xffba68,trim:0x321e21,deck:0x714c3e,
    key:0xffd09d,edge:0xff7337,sky:0xffdece,energy:.96,exposure:1.04,lights:.36,
  },
  carbon:{
    wall:0x142332,glow:0x5eebff,trim:0x081525,deck:0x102035,
    key:0xc6e2ff,edge:0xf63d2a,sky:0x7394c3,energy:.46,exposure:1.12,lights:1,
  },
}
export type Room=keyof typeof rooms
export type Fixtures=typeof rooms[Room]
const pi=Math.PI

/** A twelve-bay photographic cyclorama. The same ceiling diffusers, side flags and
 * wall strips seen from the turntable are convolved for paint and glass. */
export function buildHall(){
  const group=new Group(), ribs=new Panels(), overhead=new Panels(), backdrop=new Panels()
  const wall=new Mesh(new CylinderGeometry(15,15,8.2,96,1,true),new ShaderMaterial({
    uniforms:{base:{value:new Color()},light:{value:new Color()}},
    side:DoubleSide,
    vertexShader:`
      varying vec3 vPoint;
      void main(){vPoint=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}
    `,
    fragmentShader:`
      varying vec3 vPoint;
      uniform vec3 base,light;
      void main(){
        float angle=atan(vPoint.x,vPoint.z);
        float y=vPoint.y;
        float pos=angle*1.90985932;
        float arch=abs(fract(pos+.5)-.5);
        float window=1.-smoothstep(.36,.39,arch);
        float grooves=cos(6.28318*pos*52.)*(1.-smoothstep(.002,.021,fwidth(pos)));
        float beam=pow(.5+.5*cos(4.*angle+.55),5.);
        float grille=(.86+.10*grooves)*(.76+.24*window);
        vec3 c=base*grille*(.74+beam*1.7)*(.21+.88*exp2(-.44*(y-1.9)*(y-1.9)));
        c+=light*(.36*exp2(-1.1*abs(y-.34))+.56*exp2(-3.*abs(y-4.47)))*window;
        c*=smoothstep(-.33,.17,y);
        gl_FragColor=vec4(c,1.);
      }
    `,
  }))
  wall.position.y=3.83
  for(let i=0;i<12;i++){
    const a=i*pi/6
    const panel=(p:Panels,r:number,h:number,width:number,height:number,depth:number,shade=0xffffff,offset=0)=>{
      p.add(new BoxGeometry(width,height,depth).translate(offset,h,r).rotateY(a),shade)
    }
    // Flanges, reveals and the conduits below each strip.
    panel(ribs,14.42,.24,7.77,.48,.23)
    panel(ribs,14.4,4.68,7.77,.48,.39)
    panel(ribs,14.34,6.67,7.76,3.66,.12,0x50525b)
    panel(ribs,14.0,3.96,.35,8,.43,0x747f88,3.74)
    panel(ribs,14.14,2.35,.17,4.31,.25,0x515963,3.37)
    panel(ribs,14.14,2.35,.17,4.31,.25,0x515963,-3.37)
    panel(backdrop,14.36,.51,6.47,.069,.172)
    panel(overhead,14.31,4.33,6.51,.128,.25)
    panel(overhead,14.17,4.09,6.57,.028,.126,0x818991)
    for(let j=0;j<=4;j++)panel(ribs,14.34,.98+j*.667,6.45,.016,.035,0xb0b7bf)
    if(i%3===0)for(const s of [-1,1]){
      panel(overhead,14.04,2.45,.31,3.76,.13,0xffffff,3.05*s)
      panel(backdrop,14.03,2.45,.051,3.76,.13,0xffffff,2.77*s)
    }
    // The large off-axis photographic flags have actual depth.
    panel(ribs,8.81,6.842,.117,1.017,12.34,0x535657)
    if(i%2===0){
      panel(overhead,9,5.26,3.72,.15,.83,0xb5d8ff)
      panel(overhead,9.64,5.26,3.72,.15,.08)
    }
  }
  for(const x of [-1,1]){
    for(const [offset,w] of [[1.51,1.62],[2.51,.086],[2.68,.045]]) {
      overhead.box(x*offset,5.97,0,w,.05,8.8,0xffffff)
    }
    overhead.box(0,5.96,x*4.62,5.36,.045,.106,0xffffff)
    backdrop.box(x*6.5,2.38,0,.08,1.16,8.54,0xffffff)
  }
  // The off-camera flags contribute to IBL only, not the background.
  const trim=new Mesh(ribs.finish(),new MeshStandardMaterial({metalness:.38,roughness:.49,vertexColors:true}))
  const lamps=new Mesh(overhead.finish(),new MeshBasicMaterial({vertexColors:true}))
  const strip=new Mesh(backdrop.finish(),new MeshBasicMaterial({vertexColors:true}))
  // Separate flags from the plinth in the same indexed draw by fading
  // their radiant surfaces out of the direct camera.
  strip.material.onBeforeCompile=s=>{
    s.vertexShader='varying float vFlag;\n'+s.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vFlag=step(1.,position.y);')
    s.fragmentShader='varying float vFlag;\nuniform float uCapture;\n'+s.fragmentShader.replace(
      '#include <clipping_planes_fragment>','if(vFlag>.5 && uCapture<.5)discard;')
    s.uniforms.uCapture=capture
  }
  const capture={value:0}
  group.add(wall,trim,lamps,strip)
  function light(p:Fixtures){
    trim.material.color.setHex(p.trim)
    wall.material.uniforms.base.value.setHex(p.wall)
    wall.material.uniforms.light.value.setHex(p.glow).multiplyScalar(.57*p.energy)
    lamps.material.color.setHex(p.key).multiplyScalar(4.15*p.energy)
    strip.material.color.setHex(p.glow).multiplyScalar(4.74)
  }
  return {
    group,light,
    prefilter(renderer:WebGLRenderer,scene:Scene){
      const filter=new PMREMGenerator(renderer)
      capture.value=1
      try{
        const rt=filter.fromScene(scene,0,.12,72,{size:128,position:new Vector3(0,.916,0)})
        rt.texture.name='Workshop · softboxes'
        return rt
      }finally{capture.value=0;filter.dispose()}
    },
    dispose(){
      group.removeFromParent()
      for(const part of [trim,lamps,strip,wall]){
        part.geometry.dispose()
        part.material.dispose()
      }
      group.clear()
    },
  }
}
