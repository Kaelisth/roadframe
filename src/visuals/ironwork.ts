import {
  BufferGeometry, Color, Float32BufferAttribute, Group, InstancedMesh, Matrix4, MeshStandardMaterial,
} from 'three'
import { tactilePaths } from '../map/square'
import { covers, gutters } from './crossingWear'
import type { Structure } from './structure'

/** Cast iron with a recessed outer race, five split cherry petals, a second
 * relief of leaves and a ring of raised anti-slip teeth. All heights here
 * are millimetres, converted to metres at the vertex boundary. */
export function casting() {
  const xyz:number[]=[],rgb:number[]=[],tri:number[]=[]
  const tone=new Color()
  function turn(profile:number[][],n:number,hex:number,angle=0,offset=0,squeeze=1,flower=false) {
    const base=xyz.length/3
    const c=Math.cos(angle),s=Math.sin(angle)
    for(const [i,[r,h,shade=1]] of profile.entries()){
      tone.setHex(hex).multiplyScalar(shade)
      for(let j=0;j<n;j++){
        const a=j*Math.PI*2/n
        const X=offset+r*Math.cos(a)-(flower&&j===0?.26*r:0)
        const Z=r*Math.sin(a)*squeeze*(flower?1+.26*Math.cos(a):1)
        xyz.push((X*c-Z*s)*.001,h*.001,(X*s+Z*c)*.001)
        rgb.push(tone.r,tone.g,tone.b)
        if(i){
          const k=base+(i-1)*n+j,q=base+(i-1)*n+(j+1)%n
          tri.push(k,q,q+n,k,q+n,k+n)
        }
      }
    }
  }
  turn([[0,355],[286,355],[293,353,.31],[300,352,.13],[308,357,1.36],[337,357],[343,350,.16],
    [349,351,.12],[356,355,1.38],[389,353],[398,328,.27]],48,0x3a3938)
  turn([[0,359],[37,359],[47,355]],16,0xa99474)
  for(let i=0;i<5;i++){
    const a=i*2*Math.PI/5
    turn([[0,360],[60,360],[82,359],[87,354,.34]],16,0x776751,a,142,.79,true)
    turn([[0,359],[35,359],[49,355,.5]],8,0x968567,a+Math.PI/5,207,.469)
  }
  for(let i=0;i<36;i++){
    const a=i*Math.PI/18
    turn([[0,359],[15,359],[21,354,.29]],5,0x847c70,a,261,.67)
    if(i%3===0)turn([[0,359],[10,359],[13,357,.43]],6,0xc2b9b3,a,321)
    if(i%9===0)turn([[0,357],[8,357],[9,356]],8,0x191615,a,371,2.47)
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(xyz,3))
  g.setAttribute('color',new Float32BufferAttribute(rgb,3))
  g.setIndex(tri)
  g.computeVertexNormals()
  return g
}

export function ironwork(parent:Group,detail:Structure) {
  const g=casting()
  const metal=new MeshStandardMaterial({roughness:.54,metalness:.61,vertexColors:true})
  metal.onBeforeCompile=s=>{
    s.vertexShader='varying vec2 cap;\n'+s.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n cap=position.xz;')
    s.fragmentShader='varying vec2 cap;\n'+s.fragmentShader
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 ij=cap*vec2(1.,1.013);
        vec3 g=fract(floor(ij.xyx*274.)*vec3(.1031,.1786,.2243));
        g+=dot(g,g.zxy+14.92);
        float sand=fract((g.x+g.y)*g.z);
        float px=length(fwidth(ij));
        float dist=length(ij);
        vec2 tooth=abs(fract(vec2(ij.x+ij.y,ij.x-ij.y)*36.)-.5);
        float check=1.-smoothstep(.25,.475,length(tooth));
        float moat=abs(dist-.309);
        float mark=1.-smoothstep(.0008,.003+px,moat);
        vec3 rust=mix(vec3(.31,.15,.058),vec3(1.),smoothstep(.1,.43,sand));
        float relief=.68+.43*check;
        diffuseColor.rgb*=mix(vec3(.68),(.71+.48*sand)*relief*rust,1.-smoothstep(.001,.019,px));
        diffuseColor.rgb*=1.-.63*mark;`)
  }
  const lids=new InstancedMesh(g,metal,covers.length)
  lids.name='Shibuya · sakura ironwork'
  const m=new Matrix4()
  covers.forEach(([x,z],i)=>lids.setMatrixAt(i,m.makeRotationY(4.79*x).setPosition(x,0,z)))
  lids.computeBoundingSphere()
  parent.add(lids)
  // Leave physical gaps between grate ribs and recess a dark sill below.
  for(const [x,z,X,Z] of gutters) {
    const len=Math.hypot(X-x,Z-z),u=(X-x)/len,v=(Z-z)/len
    const yaw=Math.atan2(-v,u)
    for(let d=2.8;d<len-.8;d+=7.17) {
      const run=(l:number,r:number,h:number,w:number,b:number,color:number)=>{
        detail.box(x+u*(d+l)+v*r,h,z+v*(d+l)-u*r,w,.01,b,color,0,0,yaw)
      }
      run(0,.33,.342,.796,.398,0x141112)
      for(const k of [-1,1]){
        run(0,.33+k*.18,.353,.797,.031,0x81756a)
        run(k*.377,.33,.354,.04,.325,0x5a5658)
      }
      for(let i=-5;i<=5;i++)run(i*.064,.33,.356,.033,.329,0x625d55)
    }
  }
  // Mount the tactile ribs above the same strips as the worker paving.
  for(const [x,z,X,Z] of tactilePaths) {
    const length=Math.hypot(X-x,Z-z),a=(X-x)/length,b=(Z-z)/length
    const count=Math.floor(length/.588),pitch=length/count
    for(let i=0;i<count;i++)for(const side of [-.118,-.039,.039,.118]){
      const d=pitch*(i+.5)
      detail.box(x+a*d-b*side,.522,z+b*d+a*side,pitch-.054,.008,.035,
        (i*17)%7<4?0xe3aa36:0xfbc64e,0,0,Math.atan2(-b,a))
    }
  }
  return {
    update(wet:boolean){metal.roughness=wet?.27:.54},
    dispose(){lids.removeFromParent();lids.dispose();metal.dispose();g.dispose()},
  }
}
