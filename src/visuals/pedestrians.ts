import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute,
  IcosahedronGeometry, MeshLambertMaterial, ShaderChunk, SphereGeometry,
} from 'three'
import { colored, merge } from './shapes'

const coats = [0xd9ab66,0x8098ad,0xb24039,0xeae0ce,0x596a72,0x357d79,0x635065,0x394564]
export function coatColor(x:number, z:number) {
  return coats[Math.abs(Math.floor(x*4.61+z*2.7))%coats.length]
}

/** A compact articulated figure in metres. Joint ids are signed by side.
 * 1 thigh, 2 calf, 3 shoe, 4 upper arm, 5 forearm, 6 torso, 7 head, 8 umbrella. */
function figure() {
  const shapes: BufferGeometry[] = []
  function part(g: BufferGeometry, joint:number, pigment:number) {
    const shape = colored(g,new Color(pigment))
    const ids = new Float32Array(shape.getAttribute('position').count)
    ids.fill(joint)
    shape.setAttribute('joint',new Float32BufferAttribute(ids,1))
    shapes.push(shape)
  }
  const skin=0xba8165, coat=0xffffff, jeans=0x273344, hair=0x2c2226
  function segment(x:number,z:number,lo:number,hi:number,base:number,top:number,joint:number,tint:number) {
    part(new CylinderGeometry(top,base,hi-lo,6,1,true).translate(x,(hi+lo)*.5,z),joint,tint)
  }
  for (const side of [-1,1]) {
    segment(side*.095,0,.422,.937,.079,.104,side,jeans)
    segment(side*.095,0,.079,.475,.062,.082,side*2,jeans)
    part(new BoxGeometry(.142,.123,.268).translate(side*.095,.075,.061),side*3,0x282023)
    part(new BoxGeometry(.144,.031,.266).translate(side*.095,.021,.065),side*3,0x998a7b)
    segment(side*.211,0,1.06,1.427,.063,.08,side*4,coat)
    segment(side*.214,0,.841,1.115,.054,.067,side*5,coat)
    segment(side*.214,0,.749,.842,.045,.056,side*5,skin)
  }
  part(new CylinderGeometry(.247,.201,.55,7).scale(1,1,.665).translate(0,1.168,0),6,coat)
  part(new CylinderGeometry(.145,.246,.086,7).scale(1,1,.68).translate(0,1.469,0),6,coat)
  part(new BoxGeometry(.25,.353,.126).translate(0,1.272,-.163),6,0x263244)
  segment(0,.017,1.436,1.604,.086,.072,7,skin)
  part(new IcosahedronGeometry(1,0).scale(.125,.156,.132).translate(0,1.637,.028),7,skin)
  part(new IcosahedronGeometry(1,0).scale(.144,.124,.156).translate(0,1.707,-.014),7,hair)
  const dryCount = shapes.reduce((total,shape)=>total+shape.getAttribute('position').count,0)
  // The optional geometry is a suffix of the same pedestrian draw. Tilt
  // the shaft from the right hand towards the shoulder to clear the face.
  part(new CylinderGeometry(.011,.014,1.16,5).rotateZ(.09).rotateX(-.15)
    .translate(.166,1.533,.195),8,0x616772)
  part(new SphereGeometry(1,10,4,0,2*Math.PI,0,1.41).scale(.656,.273,.656)
    .translate(.112,1.847,.109),8,0xffffff)
  part(new CylinderGeometry(.643,.647,.026,10,1,true).translate(.112,1.891,.109),8,0x26313c)
  part(new CylinderGeometry(.013,.024,.06,6).translate(.112,2.133,.109),8,0x23262c)
  return {geometry:merge(shapes),dryCount}
}

const motion = /* glsl */ `
  attribute float joint;
  uniform float uWalkTime;
  uniform bool uUmbrellas;
  mat2 bend(float a) { float c=cos(a),s=sin(a);return mat2(c,s,-s,c); }
  void stroll(inout vec3 p, inout vec3 n) {
    vec3 anchor = instanceMatrix[3].xyz;
    float seed=fract(dot(anchor.xz,vec2(.2147,.5563)));
    float stature = .914 + .143*fract(seed*51.777);
    // Encoded in the otherwise unused z scale. Restore metric proportions
    // before instancing and compensate the inverse normal transform.
    float span = max(.1,length(instanceMatrix[2].xyz));
    float travel = seed*2. + uWalkTime*(1.12+.43*fract(seed*19.4))/span;
    float along = 1.-abs(mod(travel,2.)-1.);
    float heading = 3.14159265 * smoothstep(.934,1.,fract(travel));
    heading += 3.14159265*mod(floor(travel),2.);
    float stride = (travel*span)/(1.38*stature);
    float phase = fract(stride+step(joint,0.)*.5);
    float bob = -.021*cos(stride*12.56637);
    float id = abs(joint);
    if (id < 3.5) {
      // Stance foot stays planted for half a stride. Solve the knee from
      // hip and ankle positions, lifting the trailing foot during the swing.
      float swing = max(0.,phase*2.-1.);
      float dz = .345-1.38*min(.5,phase)+.69*smoothstep(0.,1.,swing);
      float lift = sin(swing*3.14159265)*.122;
      float height = .772+bob-lift;
      float thigh = .438;
      float a = atan(dz,height);
      float flex = acos(clamp(length(vec2(height,dz))/(thigh*2.),0.,1.));
      mat2 upper = bend(-a-flex);
      mat2 lower = bend(-a+flex);
      vec2 hip = vec2(.88+bob,0.);
      if (id<1.5) {
        p.yz = hip+upper*(p.yz-vec2(.88,0.));
        n.yz = upper*n.yz;
      } else if (id<2.5) {
        p.yz = hip+upper*vec2(-thigh,0.)+lower*(p.yz-vec2(.442,0.));
        n.yz = lower*n.yz;
      } else p.yz += vec2(lift,dz);
    } else {
      float gesture = cos(phase*6.2831853);
      if (id<5.5) {
        bool holding = uUmbrellas && joint>0.;
        if (id>4.5) {
          mat2 elbow = bend(holding ? -1.38 : -.39+.1*gesture);
          p.yz = elbow*(p.yz-vec2(1.085,0.))+vec2(1.085,0.);
          n.yz = elbow*n.yz;
        }
        mat2 arm = bend(holding ? .035 : .32*gesture+.065);
        p.yz = arm*(p.yz-vec2(1.39,0.))+vec2(1.39,0.);
        n.yz = arm*n.yz;
      } else if (id>6.5 && id<7.5) {
        mat2 turn = bend(.30*sin(uWalkTime*1.6+seed*38.));
        p.xz = turn*p.xz;
        n.xz = turn*n.xz;
      }
      p.y += bob;
      p.z += (p.y-1.)*.06;
    }
    mat2 direction = bend(heading);
    p.xz = direction*p.xz;
    n.xz = direction*n.xz;
    p *= stature;
    p.z = p.z/span + along-.5;
    n.z *= span;
  }`

export function pedestrians() {
  const {geometry,dryCount} = figure()
  const rain = {value:false}
  function setRain(value:boolean) {
    rain.value=value
    geometry.setDrawRange(0,value ? Infinity : dryCount)
  }
  setRain(false)
  const time = { value:0 }
  const material = new MeshLambertMaterial({vertexColors:true})
  material.name = 'Sidewalk pedestrians'
  material.onBeforeCompile = shader => {
    shader.uniforms.uWalkTime = time
    shader.uniforms.uUmbrellas = rain
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>','#include <common>\n'+motion)
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        vec3 posed = position;
        stroll(posed,objectNormal);`)
      .replace('#include <begin_vertex>','vec3 transformed = posed;')
      .replace('#include <color_vertex>', ShaderChunk.color_vertex
        .replace('vColor.xyz *= instanceColor.xyz;', 'if (color.r>.85) vColor.xyz *= joint>7.5 ? instanceColor.zxy*.72+.02 : instanceColor.xyz;'))
  }
  return {geometry,material,time,setRain}
}
