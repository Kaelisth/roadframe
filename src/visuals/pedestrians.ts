import {
  BoxGeometry, BufferGeometry, Color, CircleGeometry, CylinderGeometry, Float32BufferAttribute,
  IcosahedronGeometry, MeshLambertMaterial, ShaderChunk, SphereGeometry,
} from 'three'
import { colored, merge } from './shapes'

const coats = [0xd9ab66,0x8098ad,0xb24039,0xeae0ce,0x596a72,0x357d79,0x635065,0x394564]
export function coatColor(x:number, z:number) {
  return coats[Math.abs(Math.floor(x*4.61+z*2.7))%coats.length]
}

/** Rings of a jaw, cheekbones, temples and hairline. The part faces +Z. */
function head(hair:boolean,count=10) {
  const rings=hair?
    [[1.57,.074,.056,-.047],[1.658,.112,.094,-.032],[1.696,.119,.134,.009],
      [1.746,.098,.117,.002],[1.779,.043,.067,.002],[1.787,.001,.001,0]]:
    [[1.512,.023,.032,.064],[1.527,.064,.077,.052],[1.57,.086,.097,.043],
      [1.622,.102,.104,.039],[1.657,.105,.107,.038],[1.705,.098,.107,.031],[1.757,.063,.069,0]]
  const pos:number[]=[],indices:number[]=[]
  for(const [j,[y,w,d,z]] of rings.entries()) for(let k=0;k<count;k++) {
    const a=k/count*2*Math.PI, front=Math.cos(a)
    pos.push(w*Math.sin(a),y+(hair?(j<2?.037:.016)*front:0),z+d*front)
    if(!j) continue
    const i=j*count+k,n=j*count+(k+1)%count
    indices.push(i-count,n-count,i,i,n-count,n)
  }
  const geom=new BufferGeometry()
  geom.setAttribute('position',new Float32BufferAttribute(pos,3))
  geom.setIndex(indices)
  geom.computeVertexNormals()
  return geom
}

/** A compact articulated figure in metres. Joint ids are signed by side.
 * 1 thigh, 2 calf, 3 shoe, 4 upper arm, 5 forearm, 6 torso, 7 head, 8 umbrella. */
function figure(detailed:boolean,compact=false) {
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
  part(new BoxGeometry(.25,.353,.126).translate(0,1.272,-.163),detailed?13:6,0x263244)
  segment(0,.017,1.436,1.604,.086,.072,7,skin)
  part(compact?new IcosahedronGeometry(1,0).scale(.125,.156,.132).translate(0,1.637,.028):head(false,detailed?10:7),7,skin)
  part(compact?new IcosahedronGeometry(1,0).scale(.144,.124,.156).translate(0,1.707,-.014):head(true,detailed?10:7),7,hair)
  if(!detailed&&!compact){
    for (const s of [-1,1]) {
      part(new BoxGeometry(.037,.009,.015).translate(s*.043,1.652,.127),7,hair)
      part(new BoxGeometry(.029,.011,.012).translate(s*.043,1.635,.128),7,0x232435)
    }
    part(new CylinderGeometry(.009,.013,.045,5).rotateX(-.2).translate(0,1.621,.145),7,skin)
    part(new BoxGeometry(.043,.009,.012).translate(0,1.567,.135),7,0x945343)
  }
  if(detailed) {
    // Layers on top of the basic rig share its articulation, with accessory
    // groups selected once per individual in the vertex shader.
    for(const s of [-1,1]){
      part(new SphereGeometry(.03,6,4).scale(.42,1,.75).translate(s*.099,1.606,.03),7,skin)
      part(new BoxGeometry(.042,.008,.015).translate(s*.043,1.657,.133),7,hair)
      part(new BoxGeometry(.026,.009,.014).translate(s*.043,1.639,.133),7,0x272534)
      part(new BoxGeometry(.051,.035,.008).translate(s*.042,1.633,.145),14,0x222B37)
      part(new BoxGeometry(.007,.009,.128).translate(s*.088,1.638,.083),14,0x414550)
      part(new SphereGeometry(.084,6,4).scale(1,1.08,1).translate(s*.197,1.413,-.012),6,coat)
      part(new BoxGeometry(.075,.37,.027).rotateZ(s*.14).translate(s*.136,1.308,.111),13,0x323544)
      part(new BoxGeometry(.066,.049,.013).translate(s*.134,1.216,.132),13,0x737e83)
    }
    part(new CylinderGeometry(.006,.015,.05,5).rotateX(-.22).translate(0,1.618,.146),7,skin)
    part(new BoxGeometry(.046,.007,.011).translate(0,1.568,.141),7,0x9f5745)
    part(new BoxGeometry(.041,.005,.005).translate(0,1.638,.147),14,0x353849)
    part(new CylinderGeometry(.124,.16,.065,8).scale(1,1,.87).translate(0,1.495,-.002),6,0x3b4249)
    part(new BoxGeometry(.008,.39,.02).translate(0,1.23,.145),6,0x666b6b)
    part(new BoxGeometry(.193,.14,.098).translate(0,1.246,-.263),13,0x42526b)
    part(new BoxGeometry(.163,.024,.107).translate(0,1.301,-.266),13,0x999e95)
    part(new IcosahedronGeometry(.066,0).translate(0,1.742,-.12),9,hair)
    part(new CylinderGeometry(.099,.134,.085,8).translate(0,1.751,-.001),10,0xf2fbfb)
    part(new BoxGeometry(.183,.019,.132).rotateX(.12).translate(0,1.711,.126),10,0x202833)
    part(new CylinderGeometry(.21,.272,.349,9,1,true).scale(1,1,.89).translate(0,.92,0),11,coat)
  }
  if (detailed||compact) {
    part(new CircleGeometry(1,12).rotateX(-Math.PI/2).scale(.385,1,.48),12,0x0a1119)
  }
  const dryCount = shapes.reduce((total,shape)=>total+shape.getAttribute('position').count,0)
  // The optional geometry is a suffix of the same pedestrian draw. Tilt
  // the shaft from the right hand towards the shoulder to clear the face.
  part(new CylinderGeometry(.011,.014,1.16,5).rotateZ(.09).rotateX(-.15)
    .translate(.166,1.533,.195),8,0x616772)
  part(new SphereGeometry(1,10,4,0,2*Math.PI,0,1.41).scale(.656,.273,.656)
    .translate(.112,1.847,.109),8,0xffffff)
  part(new CylinderGeometry(.643,.647,.026,10,1,true).translate(.112,1.891,.109),8,0x26313c)
  part(new CylinderGeometry(.013,.024,.06,6).translate(.112,2.133,.109),8,0x23262c)
  const geometry=merge(shapes)
  if(detailed||compact) {
    const pos=geometry.getAttribute('position')
    for(let i=dryCount;i<pos.count;i++) {
      pos.setX(i,(pos.getX(i)-.112)*.781+.112)
      pos.setZ(i,(pos.getZ(i)-.109)*.781+.109)
    }
  }
  return {geometry,dryCount}
}

const motion = /* glsl */ `
  attribute float joint;
  #ifdef RF_PLAZA
    attribute vec4 walkFrame;
    varying vec2 shoeAO;
  #endif
  uniform float uWalkTime;
  uniform bool uUmbrellas;
  mat2 bend(float a) { float c=cos(a),s=sin(a);return mat2(c,s,-s,c); }
  void stroll(inout vec3 p, inout vec3 n) {
    vec3 anchor = instanceMatrix[3].xyz;
    float seed=fract(dot(anchor.xz,vec2(.2147,.5563)));
    #ifdef RF_PLAZA
      seed=walkFrame.z;
      shoeAO=vec2(-1.);
      if(joint==12.) {
        shoeAO=p.xz;
        return;
      }
    #endif
    float stature = .914 + .143*fract(seed*51.777);
    // Encoded in the otherwise unused z scale. Restore metric proportions
    // before instancing and compensate the inverse normal transform.
    float span = max(.1,length(instanceMatrix[2].xz));
    float travel = seed*2. + uWalkTime*(1.12+.43*fract(seed*19.4))/span;
    float along = 1.-abs(mod(travel,2.)-1.);
    float heading = 3.14159265 * smoothstep(.934,1.,fract(travel));
    heading += 3.14159265*mod(floor(travel),2.);
    float stride = (travel*span)/(1.38*stature);
    float effort=1.;
    #ifdef RF_PLAZA
      along=.5;
      heading=0.;
      effort=walkFrame.y;
      stride=walkFrame.x/(1.38*stature)+seed;
    #endif
    float phase = fract(stride+step(joint,0.)*.5);
    float bob = -.021*cos(stride*12.56637);
    bob*=effort;
    float id = abs(joint);
    #ifdef RF_PLAZA
      if((id==13. && fract(seed*39.)>.67) || (id==14. && fract(seed*14.83)>.28) || (id==9. && seed>.29) || (id==10. && (seed<=.29 || seed>=.59)) ||
         (id==11. && seed>.31)) {
        p=vec3(0.);
        return;
      }
      if(id==9. || id==10. || id==14.) id=7.;
      if(id==13.) id=6.;
      p.x*=.89+.21*fract(seed*32.1);
      if(id==6. || id==11.) p.z*=.91+.21*seed;
    #endif
    if (id < 3.5) {
      // Stance foot stays planted for half a stride. Solve the knee from
      // hip and ankle positions, lifting the trailing foot during the swing.
      float swing = max(0.,phase*2.-1.);
      float dz = mix(sign(joint)*.058,.345-1.38*min(.5,phase)+.69*smoothstep(0.,1.,swing),effort);
      float lift = sin(swing*3.14159265)*.122*effort;
      float height = mix(.808,.79,effort)+bob-lift;
      float thigh = .41;
      float a = atan(dz,height);
      float flex = acos(clamp(length(vec2(height,dz))/(thigh*2.),0.,1.));
      mat2 upper = bend(-a-flex);
      mat2 lower = bend(-a+flex);
      vec2 hip = vec2(.88+bob,0.);
      if (id<1.5) {
        p.yz = hip+upper*(p.yz-vec2(.88,0.));
        n.yz = upper*n.yz;
      } else if (id<2.5) {
        p.yz = hip+upper*vec2(-thigh,0.)+lower*(p.yz-vec2(.47,0.));
        n.yz = lower*n.yz;
      } else p.yz += vec2(lift,dz);
    } else {
      float gesture = cos(phase*6.2831853)*effort;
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
    float rise=instanceMatrix[2].y;
    p.y-=rise*p.z/span;
    p.z = p.z/span + along-.5;
    n.y-=rise*n.z/span;
    n.z *=(span*span+rise*rise)/span;
  }`

export function pedestrians(plaza=false,compact=false) {
  const {geometry,dryCount} = figure(plaza&&!compact,plaza&&compact)
  const rain = {value:false}
  function setRain(value:boolean) {
    rain.value=value
    geometry.setDrawRange(0,value ? Infinity : dryCount)
  }
  setRain(false)
  const time = { value:0 }
  const material = new MeshLambertMaterial({vertexColors:true})
  material.name = plaza?'Scramble crossing crowd':'Sidewalk pedestrians'
  if (plaza) {
    // The translucent contact ellipses and the otherwise opaque bodies
    // share a single draw. The shadow is the suffix behind both shoes.
    material.transparent=true
    material.customProgramCacheKey=()=> 'pedestrians-plaza'
  }
  material.onBeforeCompile = shader => {
    if (plaza) {
      shader.vertexShader='#define RF_PLAZA\n'+shader.vertexShader
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>','#include <common>\nvarying vec2 shoeAO;')
        .replace('#include <color_fragment>',`#include <color_fragment>
          if (shoeAO.x>-.8) {
            float mask=smoothstep(0.,1.,1.-length(shoeAO*vec2(2.6,2.08)));
            if(mask<.026) discard;
            diffuseColor.a=mask*.68;
          }`)
    }
    shader.uniforms.uWalkTime = time
    shader.uniforms.uUmbrellas = rain
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>','#include <common>\n'+motion)
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        vec3 posed = position;
        stroll(posed,objectNormal);`)
      .replace('#include <begin_vertex>','vec3 transformed = posed;')
      .replace('#include <color_vertex>', ShaderChunk.color_vertex
        .replace('vColor.xyz *= instanceColor.xyz;', 'if(color.r>.85) vColor.xyz *= joint==8. ? instanceColor.zxy*.88+.04 : instanceColor.xyz;'))
    if(plaza) shader.vertexShader=shader.vertexShader.replace('#include <morphcolor_vertex>',`
      #include <morphcolor_vertex>
      float tint=fract(walkFrame.z*12.39);
      if (color.r>.35 && color.b<.21 && color.g>.12 && abs(joint)!=3.)
        vColor.rgb*=mix(vec3(.7,.53,.41),vec3(1.47,1.34,1.21),tint);
      if (joint==7. && color.r<.04 && color.b<.024)
        vColor.rgb*=mix(vec3(.46),vec3(4.55,2.64,1.73),tint*tint);
      if (abs(joint)<2.5 || joint==13.)
        vColor.rgb*=mix(vec3(.51),vec3(2.1,1.7,1.1),fract(walkFrame.z*9.45));`)
  }
  return {geometry,material,time,setRain}
}
