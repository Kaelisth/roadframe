import {
  Color,Frustum,Matrix4,Sphere,Vector3,type Camera,DoubleSide,DynamicDrawUsage,Float32BufferAttribute,InstancedBufferAttribute,
  InstancedBufferGeometry,Mesh,ShaderMaterial,type Group,
} from 'three'
import type { LightingPreset,WeatherKind } from '../atmosphere'
import { composeAtmosphere } from '../atmosphere'
import { random,tint } from './fabric'

const tops=[0xf4f3e7,0xd32b29,0x4387aa,0x1d252e,0xb2c4d7,0xf19e2d,0xa13427,
  0xeee3d5,0x79877f,0x5376a2,0xfff4e5,0x374766,0x196c6f,0x64212e,0xd9462b,0xbec4b4]
const skin=[0xffc491,0xd78755,0x894d32,0xc1875b,0xd48960,0xfdbe87,0xf3b582,0x633929]
const cap=1664

/** One articulated stand-in. Positive local Z faces the cars. The two
 * forearms have separate pivots, the knees move with the seated pose. */
function spectator(){
  const a:number[]=[],b:number[]=[],ids:number[]=[]
  function solid(x:number,y:number,z:number,w:number,h:number,d:number,slot:number,part:number,sides=4,taper=1){
    const start=a.length/3
    for(let j=0;j<2;j++)for(let i=0;i<sides;i++){
      const angle=(i+.5)*Math.PI*2/sides
      const scale=j?taper:1
      a.push(x+w*Math.sin(angle)*scale,y+h*j,z+d*Math.cos(angle)*scale)
      b.push(slot,part,Math.cos(angle)*.079+Math.sin(angle)*.16+j*.28)
    }
    for(let j=0;j<sides;j++){
      const u=start+j,v=start+(j+1)%sides
      ids.push(u,v,u+sides,u+sides,v,v+sides)
    }
    for(let j=2;j<sides;j++)ids.push(start+sides,start+sides+j-1,start+sides+j)
  }
  for(const sign of [-1,1]){
    solid(sign*.095,.026,.091,.103,.767,.127,1,2,4,.946)
    solid(sign*.247,.859,.103,.074,.498,.085,2,sign*.5,4,1.069)
    solid(sign*.227,1.141,.024,.092,.251,.106,0,sign*.5,4,1.09)
  }
  solid(0,.728,0,.276,.686,.181,0,0,5,1.076)
  solid(0,1.414,0,.143,.261,.14,2,0,5,.902)
  solid(0,1.602,-.005,.146,.097,.144,3,0,5,.861)
  solid(0,1.607,.138,.138,.027,.096,3,0,3)
  const g=new InstancedBufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(a,3))
  g.setAttribute('pose',new Float32BufferAttribute(b,3))
  g.setIndex(ids)
  g.instanceCount=0
  return g
}

export class Crowd {
  private people:number[]=[]
  private colours:number[]=[]
  private crowding:number[]=[]
  private mesh?:Mesh<InstancedBufferGeometry,ShaderMaterial>
  private center=new Vector3(Infinity,Infinity,Infinity)
  private forward=new Vector3()
  private frustum=new Frustum()
  private bound=new Sphere(new Vector3(),2.29)
  private matrix=new Matrix4()
  private lens=0
  private high=false
  private tone=''
  private readonly mist={value:new Color()}
  private readonly density={value:0}
  seats(){
    const {people,colours,crowding}=this
    return {people,colours,crowding}
  }
  static seats(data:ReturnType<Crowd['seats']>){
    return Object.assign(new Crowd(),data) as Crowd
  }
  get population(){return this.people.length/4}
  person(x:number,y:number,z:number,angle:number,key:number,standing:boolean,waving:boolean,crew=false){
    const top=tint(crew?[0x223844,0x942221,0x516780][key%3]:tops[key%tops.length])
    const skinTint=tint(skin[(key*71+113)%skin.length])
    this.people.push(x,y,z,angle)
    this.colours.push(top.r,top.g,top.b,skinTint.r,skinTint.g,skinTint.b)
    this.crowding.push((standing?1:0)+(waving?2:0),random(key),.886+.188*random(key*71),random(key+879))
  }
  join(root:Group,night:{value:number},clock:{value:number}){
    const g=spectator()
    for(const [name,count] of [['seat',4],['coat',3],['face',3],['motion',4]] as const)
      g.setAttribute(name,new InstancedBufferAttribute(new Float32Array(cap*count),count).setUsage(DynamicDrawUsage))
    const material=new ShaderMaterial({
      side:DoubleSide,
      uniforms:{clock,night,mist:this.mist,density:this.density},
      vertexShader:`
        attribute vec3 pose,coat,face;
        attribute vec4 motion,seat;
        uniform float clock,night,density;
        uniform vec3 mist;
        varying vec3 pigment;
        void main(){
          float arm=abs(pose.y);
          float seated=1.-mod(motion.x,2.);
          float phase=motion.y*85.+clock*(2.8+motion.w*2.1);
          float wave=step(1.5,motion.x)*step(-.092,sin(phase*.257+.31*motion.w));
          vec3 p=position;
          if(arm>.1&&arm<.6){
            vec2 axis=vec2(sign(pose.y)*.239,1.36);
            float ang=(2.597+.677*sin(phase))*wave*sign(pose.y);
            float c=cos(ang),s=sin(ang);
            p.xy=mat2(c,-s,s,c)*(p.xy-axis)+axis;
            p.z+=seated*.081;
          }else if(arm>1.5){
            p.z+=seated*.248;
            p.y*=1.-seated*.443;
          }
          if(arm<1.5){
            p.y-=seated*.369;
            p.x+=.059*sin(phase*.69)*smoothstep(.4,1.49,p.y);
            p.y+=.084*wave*(.5+.5*sin(phase));
          }
          vec3 dye=pose.x<.5?coat:pose.x<1.5?vec3(.038,.052,.074):pose.x<2.5?face:
             motion.w<.47?vec3(.053,.035,.023):coat;
          float c=cos(seat.w),s=sin(seat.w);
          p.xz=mat2(c,-s,s,c)*p.xz;
          vec4 mv=modelViewMatrix*vec4(p*motion.z+seat.xyz,1.);
          float haze=exp(-max(.0,-mv.z)*density);
          pigment=mix(mist,dye*(.69+pose.z)*mix(1.107,.38,night),haze);
          gl_Position=projectionMatrix*mv;
        }
      `,
      fragmentShader:`
        varying vec3 pigment;
        void main(){gl_FragColor=vec4(pigment,1.);}
      `,
    })
    this.mesh=new Mesh(g,material)
    this.mesh.frustumCulled=false
    this.mesh.name='Club terraces · spectators and pit crews'
    root.add(this.mesh)
  }
  update(preset:LightingPreset,weather:WeatherKind,high:boolean){
    const mesh=this.mesh
    if(!mesh)return
    if(this.tone!==preset+weather){
      this.tone=preset+weather
      const p=composeAtmosphere(preset,weather)
      this.mist.value.setHex(p.background)
      this.density.value=p.fogDensity*(weather==='fog'?.763:.251)
    }
    if(this.high!==high)this.lens=0
    this.high=high
  }
  prepareView(camera:Camera){
    const mesh=this.mesh
    if(!mesh||!camera.layers.isEnabled(0))return
    const forward=this.bound.center
    camera.getWorldDirection(forward)
    const lens=camera.projectionMatrix.elements[0]
    if(this.center.distanceToSquared(camera.position)<.73
      &&this.forward.dot(forward)>.9992&&Math.abs(lens-this.lens)<.005)return
    this.center.copy(camera.position)
    this.forward.copy(forward)
    this.lens=lens
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix,
      camera.matrixWorldInverse).multiply(mesh.matrixWorld))
    const eye=forward.copy(camera.position).applyMatrix4(this.matrix.copy(mesh.matrixWorld).invert())
    const x=eye.x,z=eye.z,high=this.high
    const {seat,coat,face,motion}=mesh.geometry.attributes as Record<string,InstancedBufferAttribute>
    const near=high?61:37,far=high?237:148
    let k=0
    for(let tier=0;tier<2;tier++){
      for(let i=0;i<this.population&&k<(high?cap:572);i++){
        const j=4*i,u=this.people[j],v=this.people[j+2]
        const d=(u-x)**2+(v-z)**2
        if((d<near**2)!==(tier===0)||d>far**2)continue
        if((tier===1&&this.crowding[j+1]>(d<120**2?.537:.219))||(!high&&this.crowding[j+3]>.738))continue
        this.bound.center.set(u,this.people[j+1]+.91,v)
        if(!this.frustum.intersectsSphere(this.bound))continue
        seat.setXYZW(k,u,this.people[j+1],v,this.people[j+3])
        coat.setXYZ(k,this.colours[6*i],this.colours[6*i+1],this.colours[6*i+2])
        face.setXYZ(k,this.colours[6*i+3],this.colours[6*i+4],this.colours[6*i+5])
        motion.setXYZW(k,this.crowding[j],this.crowding[j+1],this.crowding[j+2],this.crowding[j+3])
        k++
      }
    }
    for(const a of [seat,coat,face,motion]){
      a.clearUpdateRanges()
      if(k)a.addUpdateRange(0,k*a.itemSize)
      a.needsUpdate=true
    }
    mesh.geometry.instanceCount=k
    mesh.visible=k>0
  }
  dispose(){
    this.mesh?.removeFromParent()
    this.mesh?.material.dispose()
    this.mesh?.geometry.dispose()
    this.mesh=undefined
  }
}
