import {
  BufferGeometry,Color,DoubleSide,DynamicDrawUsage,Float32BufferAttribute,InstancedBufferAttribute,
  InstancedMesh,MeshLambertMaterial,Object3D,Sphere,Vector3,type Group,
} from 'three'
import { fishingBoat } from '../../map/fishingGrounds'

type V=[number,number,number]
const tau=2*Math.PI
const dark=0x222e3b,chalk=0xe7eced,silver=0xa7b4c4,flight=0x8094a5

/** A 1.18 m seabird. The span is continuous through the two moving
 * joints. Coverts, secondaries and dark primary tips taper separately.
 * Forward is -Z, Y is up, local X points out along either wing. */
function plumage(){
  const coords:number[]=[],colors:number[]=[],wings:number[]=[]
  const tint=new Color()
  function triangle(a:V,b:V,c:V,tone:number,span=0){
    coords.push(...a,...b,...c)
    tint.setHex(tone)
    wings.push(span,span,span)
    for(let i=0;i<3;i++)colors.push(tint.r,tint.g,tint.b)
  }
  function panel(a:V,b:V,c:V,d:V,tone:number,span=0){
    triangle(a,b,c,tone,span)
    triangle(a,c,d,tone,span)
  }
  const body=[
    [-.211,.064,.013,.015],[-.192,.065,.036,.03],[-.148,.057,.043,.045],
    [-.115,.032,.04,.045],[-.063,.009,.058,.063],[.016,0,.065,.064],
    [.084,.004,.051,.049],[.172,.016,.028,.021],[.212,.022,.01,.009],
  ]
  function ring(i:number,j:number):V{
    const [z,y,w,h]=body[i]
    return [Math.sin(j*tau/8)*w,y+Math.cos(j*tau/8)*h,z]
  }
  for(let i=1;i<body.length;i++)for(let j=0;j<8;j++){
    const tone=(j===7||j===0)&&i>4?silver:j>=3&&j<5?0xc4ced5:chalk
    panel(ring(i-1,j),ring(i,j),ring(i,j+1),ring(i-1,j+1),tone)
  }
  for(const sign of [-1,1]){
    const p=(x:number,y:number,z:number):V=>[x*sign,y,z]
    triangle(p(.015,.079,-.202),p(.012,.057,-.203),p(.001,.061,-.257),0xcd8631)
    triangle(p(.017,.081,-.197),p(0,.092,-.195),p(0,.062,-.257),0xf7cc5f)
    panel(p(.043,.059,-.16),p(.044,.073,-.17),p(.042,.071,-.182),p(.043,.059,-.18),dark)
    panel(p(.046,.015,.124),p(.061,.025,.252),p(0,.022,.241),p(0,.013,.119),0xe4e4dc)
    // The fifth section is the wrist. Keep its X identical to the shader.
    const wingspan=[
      [.033,-.055,.116,.033],[.128,-.088,.081,.032],[.214,-.114,.057,.027],
      [.287,-.144,.027,.021],[.34,-.151,.009,.017],[.427,-.135,.001,.011],
      [.501,-.097,.024,.005],[.566,-.036,.044,0],[.606,.032,.063,-.007],
    ]
    function edge(i:number,t:number):V{
      const [x,a,b,y]=wingspan[i]
      return p(x,y+.022*Math.sin(t*Math.PI)-t*.026,a+(b-a)*t)
    }
    for(let i=1;i<wingspan.length;i++){
      panel(edge(i-1,0),edge(i-1,.46),edge(i,.46),edge(i,0),i>=8?dark:i>=6?flight:silver,1)
      panel(edge(i-1,.46),edge(i-1,1),edge(i,1),edge(i,.46),i>6?dark:i>3?flight:silver,1)
      const a=edge(i-1,1),b=edge(i,1)
      const tip=p(.013+Math.abs(a[0]*.35+b[0]*.65),b[1]-.007,Math.max(a[2],b[2])+.018)
      triangle(a,b,tip,i>=6?dark:chalk,1)
    }
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(coords,3))
  geometry.setAttribute('color',new Float32BufferAttribute(colors,3))
  geometry.setAttribute('aWing',new Float32BufferAttribute(wings,1))
  geometry.computeVertexNormals()
  geometry.boundingSphere=new Sphere(new Vector3(),.72)
  return geometry
}

const rotateWing=/*glsl*/`
  attribute vec2 aBeat;
  attribute float aWing;
  vec2 lengthwise(float theta,float span){
    return vec2(cos(theta)*span,sin(theta)*span);
  }
`
const flap=/*glsl*/`
  if(aWing>.5){
    float span=max(0.,abs(position.x)-.033);
    vec2 fl=lengthwise(aBeat.x,min(.307,span))+
      lengthwise(aBeat.y,max(0.,span-.307));
    transformed.x=sign(position.x)*(.033+fl.x);
    transformed.y+=fl.y;
  }
`

/** Position flight circles in fixed island coordinates. Waves, the
 * seine boat, the scope and the flock all use the same simulation clock.
 * Each bird differs in its glide time, wingbeat and bank. */
export function rookery(root:Group){
  const g=plumage(),count=19,stroke=new InstancedBufferAttribute(new Float32Array(count*2),2)
  g.setAttribute('aBeat',stroke.setUsage(DynamicDrawUsage))
  const mat=new MeshLambertMaterial({vertexColors:true,side:DoubleSide,flatShading:true})
  mat.onBeforeCompile=s=>{
    s.vertexShader=rotateWing+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\n'+flap)
  }
  const mesh=new InstancedMesh(g,mat,count)
  mesh.name='Hustadvika · Northern fulmars'
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.frustumCulled=false
  root.add(mesh)
  const node=new Object3D()
  return {
    step(t:number,x:number,z:number,high:boolean,night:number){
      const boat=fishingBoat(t)
      let n=0
      for(let i=0;i<count;i++){
        const j=i%4
        // Gullies off the promenade, passage to the north, under the
        // cantilever, and an orbit following the boat in open water.
        const h=j===0?67:j===1?181:j===2?-309:boat.x
        const k=j===0?-134:j===1?-274:j===2?48:boat.z
        if(Math.abs(h-x)>647||Math.abs(k-z)>647||!high&&i>=9||night&&i>=4)continue
        const phase=i*2.3991+1.74
        const wave=t*.437+phase
        const radius=(j===3?21:j===2?34:39)+i*1.41
        const spin=((i+j)%5>2?-1:1)*(10.185+1.579*Math.cos(phase))/radius
        const a=spin*t+phase
        const vx=-spin*radius*Math.sin(a)+(j===3?boat.vx:0)
        const vz=.873*spin*radius*Math.cos(a)+(j===3?boat.vz:0)
        const lift=(j===3?9:j===2?16:14)+1.914*Math.sin(wave)+.372*i
        const bank=-Math.atan(spin*Math.hypot(vx,vz)/9.81)+.097*Math.sin(1.473*wave)
        node.position.set(h+radius*Math.cos(a),lift,k+.873*radius*Math.sin(a))
        node.rotation.set(.071*Math.cos(wave),Math.atan2(-vx,-vz),bank,'YXZ')
        node.scale.setScalar(1.05+.117*Math.sin(phase))
        node.updateMatrix()
        mesh.setMatrixAt(n,node.matrix)
        const row=t*(20.13+.97*Math.sin(phase))+phase
        const glide=Math.max(0,Math.min(1,Math.sin(wave*2.3)*2.23-.718))
        const blend=glide*glide*(3-2*glide)
        const sweep=.173+.047*Math.cos(wave)+blend*(.121+.612*Math.sin(row))
        stroke.setXY(n++,sweep,sweep-.202+blend*(.368*Math.sin(row-1.162)-.077))
      }
      mesh.count=n
      mesh.visible=n>0
      if(n){mesh.instanceMatrix.needsUpdate=true;stroke.needsUpdate=true}
    },
    dispose(){mesh.removeFromParent();mesh.dispose();mat.dispose();g.dispose()},
  }
}
