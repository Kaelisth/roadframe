import { shadowFor } from './caster'
import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial,
  type Group, type WebGLProgramParametersWithUniforms,
} from 'three'
import { member } from './baySteel'
import { type Point3, type Structure, signs } from './structure'

const a=2912,b=3086
const warm=0xffde99, rail=0x78868a, amber=0xff8b36, granite=0x9b9d99
const boreRadius=10.88, spring=4.26, rise=5.64
const arc=(u:number,i:number,extra=0)=>{
  const r=i*Math.PI/32
  return member(u,Math.cos(r)*(boreRadius+extra),spring+Math.sin(r)*(rise+extra))
}

/** Two stacked gallery floors, one elliptical roof. Fixtures, emergency
 * niches and precast rings are true solids in the same batch as the deck. */
export function luminaires(bld:Structure){
  for(const s of signs) {
    for(let i=0;i<16;i++) {
      const u=a+i*10.875,v=u+10.875
      const run=(x:number,h:number,w:number,d:number,c:number,e=0)=>
        bld.beam(member(u,x*s,h),member(v,x*s,h),w,d,c,e)
      run(10.59,4.15,.55,.46,rail,.16)
      run(10.61,-1.82,.49,.46,granite,.2)
      run(10.33,-1.38,.86,.58,rail,.19)
      run(9.89,3.42,.19,.25,rail,.17)
      run(9.89,3.32,.1,.08,amber,12)
      // Continuous conduit and sets of three warm luminaires.
      for(const h of [7.13,-1.64]){
        const x=h>0?6.85:5.77
        run(x,h+.22,.48,.19,0x4e5656,.083)
        for(let j=0;j<3;j++){
          const f=u+j*3.625+.14,p=(y:number)=>member(f,s*x,y)
          bld.beam(p(h-.02),member(f+3.18,s*x,h-.02),.35,.19,warm,15.17)
          bld.beam(p(h),p(h+(h>0?1.91:.75)),.082,.11,rail)
        }
      }
      for(const h of [-8.04,0]){
        const x=s*10.02
        bld.beam(member(u,x,h+1.51),member(u,x,h+3.34),.25,.22,granite,.22)
        if((i+(s>0?1:0))%3===0){
          bld.beam(member(u,x,h+.31),member(u,x,h+2.43),1.1,.83,0x812924,.36)
          bld.beam(member(u,x,h+2.55),member(u,x,h+2.77),1.36,.98,0x61ecb4,12)
        }
      }
    }
  }
  for(let j=0;j<=8;j++){
    const u=a+j*21.75
    bld.beam(member(u,-10.46,-1.21),member(u,10.46,-1.21),.38,.49,rail,.13)
    const rim=(j===0||j===8)
    for(let i=0;i<32;i++){
      bld.beam(arc(u,i),arc(u,i+1),rim?1.12:.34,rim?.66:.33,rim?0xbababa:0x687376,.13)
      if(rim)bld.beam(arc(u,i,.62),arc(u,i+1,.62),1.47,.49,0x7f847d,.12)
    }
  }
  for(const s of signs){
    const u=s<0?a:b
    // The rectangular cut continues beyond both mouths. Form liners,
    // drainage joints and a light coping follow the rising crown.
    for(const k of signs){
      const p=(i:number,y:number,side=10.47)=>member(u+s*i*5,k*side,y,'east')
      const top=(i:number)=>Math.max(2.15,17.17-1.58*i)
      for(let j=0;j<(s<0?14:25);j++){
        const height=top(j)
        const x=p(j,height/2-1),y=p(j+1,height/2-1)
        bld.beam(x,y,.48,height+2,0x888784,.165)
        bld.beam(p(j,height,10.42),p(j+1,height,10.42),.73,.25,0xbcbcb5,.284)
        bld.beam(p(j,.25,10.15),p(j,height,10.15),.24,.2,0x494e50,.13)
        bld.beam(p(j,2.3,10.14),p(j+1,2.3,10.14),.2,.31,0xa6a89e,.18)
        if(height>5){
          bld.beam(p(j,4.72,10.12),p(j+1,4.72,10.12),.16,.12,rail,.13)
          bld.beam(p(j+.2,4.58,10.08),p(j+1,4.58,10.08),.11,.13,warm,11.55)
        }
      }
    }
    // Stepped portal lintels and the two pairs of pilasters. The span
    // of each arch is empty, including the entire lower carriageway.
    for(const [y,w,h,c] of [[11.49,39.7,.41,0x606c70],[12,40.6,.72,granite],[12.43,41,.16,0xdfe0dd]]){
      bld.beam(member(u,-w/2,y),member(u,w/2,y),2.75,h,c,.14)
    }
    for(const k of signs){
      const post=(x:number,y:number,z:number,w:number,d:number,c:number,e=0)=>
        bld.beam(member(u,k*x,y),member(u,k*x,z),w,d,c,e)
      post(12.92,-12,12.44,2.27,2.38,granite,.12)
      post(12.92,10.32,11.97,2.98,3.13,0xc1c1b7,.17)
      post(12.92,12.37,13.84,2.42,2.49,0x596673)
      post(12.92,13.84,14.46,2.27,2.29,warm,11.97)
      post(12.92,14.48,14.76,2.65,2.64,rail,.1)
    }
    // Open-lane arrows in recesses on the approach to both portals.
    const y=s<0?-1.74:6.65
    const at=(x:number,v:number,bias=0)=>member(u+(1.73+bias)*s,x,y+v)
    bld.beam(at(-9,0),at(9,0),.41,.26,0x273135)
    for(let j=-2;j<=2;j++){
      const x=j*3.572
      bld.box(...at(x,0),1.42,1.32,.46,0x17242a,.11,0,2.43916)
      const green=0x30ff8d
      for(const k of signs)bld.beam(at(x+k*.43,.03,.39),at(x,-.34,.39),.155,.136,green,14.1)
      bld.beam(at(x,-.27,.39),at(x,.4,.39),.145,.155,green,14.1)
    }
  }
}

// Use actual metres for the internal tile joints, pipe occlusion and the
// decay of direct sunlight at the two openings. Avoid a row of point lights.
function finish(s:WebGLProgramParametersWithUniforms){
  const varyings='varying vec3 lining;'
  s.vertexShader=varyings+'\nattribute vec3 course;\n'+s.vertexShader.replace('#include <begin_vertex>',`
    #include <begin_vertex>
    lining=course;`)
  s.fragmentShader=varyings+'\n'+s.fragmentShader.replace('#include <color_fragment>',`
    #include <color_fragment>
    bool portal=lining.z<.5;
    bool wall=lining.z<1.5;
    vec2 cell=lining.xy*(portal?vec2(.73,1.4):wall?vec2(2.,3.32):vec2(.278,.48));
    vec2 pitch=clamp(fwidth(cell),.003,.5);
    vec2 joint=smoothstep(.006-pitch,.022+pitch,abs(fract(cell+.5)-.5));
    float seed=fract(sin(dot(floor(cell),vec2(8.325,21.292)))*861.23);
    float chalk=mix(.67,1.,joint.x*joint.y)*mix(.94,1.04,seed);
    diffuseColor.rgb=(portal?vec3(.49,.5,.452):wall?vec3(.49,.484,.422):vec3(.154,.168,.19))*chalk;
    if(wall&&!portal){
      float y=mod(lining.y,8.04);
      if(y>2.23&&y<2.56)diffuseColor.rgb=vec3(.66,.162,.043);
      else if(y<1.21||y>5.9)diffuseColor.rgb*=.29;
    }
    float d=min(lining.x,174.-lining.x);
    if(!portal){
      float pool=smoothstep(.02,1.,.6+.33*cos(1.733*lining.x));
      float ceiling=wall?.67+.23*sin(1.63*lining.y-2.):.51;
      float ambient=ceiling*(.7+.17*pool);
      totalEmissiveRadiance+=vec3(.39,.22,.09)*ambient*diffuseColor.rgb;
      diffuseColor.rgb*=mix(.22,.044,smoothstep(0.,24.,d));
    }`)
}

/** Lip-to-lip loft, so even the insides of the upper vault follow the
 * fitted deck profile. One indexed mesh and one material for the lining. */
export function lining(root:Group) {
  const p:number[]=[],uv:number[]=[],index:number[]=[]
  function vertex(point:Point3,x:number,y:number,type:number){
    uv.push(x,y,type)
    p.push(...point)
    return p.length/3-1
  }
  function quad(i:number,j:number,k:number,l:number) {index.push(i,j,k,i,k,l)}
  let prev:number[]=[]
  for(let i=0;i<=32;i++){
    const u=a+(b-a)*i/32
    const row:number[]=[]
    for(let j=0;j<=32;j++)row.push(vertex(arc(u,j),u-a,j,2))
    if(i)for(let j=0;j<32;j++)quad(prev[j],prev[j+1],row[j+1],row[j])
    for(const sign of signs){
      const side=(s:number,h:number)=>vertex(member(s,sign*boreRadius,h),s-a,h,1)
      if(i>0){
        const v=a+(b-a)*(i-1)/32
        quad(side(u,-9),side(v,-9),side(v,spring),side(u,spring))
      }
    }
    prev=row
  }
  for(const u of [a,b]){
    const pt=(x:number,y:number)=>vertex(member(u,x,y),x,y,0)
    for(let i=0;i<32;i++){
      const at=(j:number,flat:boolean)=>pt(Math.cos(j*Math.PI/32)*boreRadius,flat?11.72:spring+Math.sin(j*Math.PI/32)*rise)
      quad(at(i,false),at(i+1,false),at(i+1,true),at(i,true))
    }
    for(const s of signs){
      quad(pt(s*boreRadius,-12),pt(s*boreRadius,11.72),pt(s*20,11.72),pt(s*20,-12))
    }
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(p,3))
  g.setAttribute('course',new Float32BufferAttribute(uv,3))
  g.setIndex(index)
  g.computeVertexNormals()
  const mat=new MeshStandardMaterial({roughness:.68,side:DoubleSide})
  mat.onBeforeCompile=finish
  const mesh=new Mesh(g,mat)
  mesh.name='Yerba Buena · tiled gallery and arch portals'
  mesh.customDepthMaterial=shadowFor(mat)
  mesh.castShadow=mesh.receiveShadow=true
  mesh.layers.enable(1)
  root.add(mesh)
  return ()=>{g.dispose();mat.dispose();mesh.removeFromParent()}
}
