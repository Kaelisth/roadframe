import {
  Color,DoubleSide,InstancedMesh,InstancedBufferAttribute,MeshDepthMaterial,Object3D,RGBADepthPacking,
  type Camera,type Group,type WebGLProgramParametersWithUniforms,
} from 'three'
import { leafTexture,plantTint } from '../foliage'
import { coating,Sheets,type Point } from '../harbour/fabric'
import { pageFittings } from '../pages'

/** The same bent profile works at two detail levels. Branches, trunk
 * and three intersecting sprays form the first range. A full crown adds
 * six tilted boughs without another draw, shader or instance buffer. */
function plant(){
  const g=new Sheets(144)
  for(let i=0;i<5;i++){
    const pos=(j:number,r:number,y:number):Point=>[Math.cos(j*1.256637)*r,y,Math.sin(j*1.256637)*r]
    g.quad(pos(i,.051,-.5),pos(i,.026,.21),pos(i+1,.026,.21),pos(i+1,.051,-.5),0xa1978b,0,0,1,1,0,0,.64)
  }
  const outline=[[.19,.064],[.786,.064],[.979,.373],[.969,.804],[.506,.99],[.09,.84],[.05,.32]]
  for(let j=0;j<9;j++){
    const start=g.vertices,angle=j*2.39996,dx=Math.cos(angle),dz=Math.sin(angle)
    const axis=j<3?0:j===8?.02:.15
    const r=j<3?.463:j===8?.39:.312
    const tilt=j<3?(j-1)*.299:j===8?1.551:.124+.841*(j%2)
    const h=(j<3?.176:j===8?.339:.133)+(j%3-1)*.039
    const half=j<3?.349:.241
    const v=(u:number,w:number)=>{
      const a=(2*u-1)*r
      const b=(2*w-1)*half
      const c=b*Math.sin(tilt)+axis+(w===.5?.051:0)
      const x=dx*a-dz*c,z=dz*a+dx*c,y=h+b*Math.cos(tilt)
      const n:Point=[x,(y-.105)*1.264,z]
      const scale=1/Math.max(.001,Math.hypot(...n))
      g.point([x,y,z],[n[0]*scale,n[1]*scale,n[2]*scale],0xf0ffe3,u,w,1,j,.68+.32*w)
    }
    v(.5,.5)
    for(const [u,w] of outline)v(u,w)
    for(let k=0;k<outline.length;k++){
      g.index(start);g.index(start+k+1);g.index(start+1+(k+1)%outline.length)
    }
  }
  return g.geometry()
}

export function shorelineTrees(root:Group,rows:Int16Array,night:{value:number},clock:{value:number}){
  const profile=plant()
  const leaf=leafTexture()
  const leaves=(s:WebGLProgramParametersWithUniforms,shadow=false)=>{
    s.uniforms.leaves={value:leaf}
    s.uniforms.breeze=clock
    s.vertexShader=`uniform float breeze;
      ${shadow?'attribute vec4 stock;':''}
      attribute vec2 lampAndStone;
      varying vec3 crown;
      ${s.vertexShader}`.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        crown=stock.xyz;
        if(crown.z>.5){
          float t=breeze*1.77+lampAndStone.y*93.62;
          float k=position.y+.5;
          transformed.xz+=vec2(.012*cos(t),.01*sin(t*.754+stock.w))*k*k;
        }
      `)
    s.fragmentShader=`uniform sampler2D leaves;
      varying vec3 crown;
      ${s.fragmentShader}`.replace('#include <alphatest_fragment>',`
        if(crown.z>.5){
          vec4 leaf=texture2D(leaves,crown.xy);
          if(leaf.a<.302)discard;
          ${shadow?'':'diffuseColor.rgb*=leaf.rgb;'}
        }${shadow?'':'else diffuseColor.rgb=vec3(.18,.111,.072);'}
      `)
    if(!shadow)s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
      if(crown.z>.5)outgoingLight+=vec3(.24,.33,.113)*diffuseColor.rgb*(1.-marquee);
      #include <opaque_fragment>
    `)
  }
  const mat=coating('Minato · rounded zelkova and park canopies',night,s=>leaves(s),true)
  const depth=new MeshDepthMaterial({depthPacking:RGBADepthPacking,side:DoubleSide})
  depth.onBeforeCompile=s=>leaves(s,true)
  depth.customProgramCacheKey=()=>mat.name+'-shadow'
  const mesh=new InstancedMesh(profile,mat,rows.length/6)
  mesh.name='Bay parks · street trees and windbreaks'
  const tint=new Color(),pose=new Object3D(),data=new Float32Array(mesh.count*2)
  for(let i=0,k=0;i<rows.length;i+=6,k++){
    const x=rows[i]/8,z=rows[i+1]/8,h=rows[i+2]/128,r=rows[i+3]/128
    const seed=rows[i+5]/32768
    pose.scale.set(2*r,h+.29,r*(1.69+seed*.327))
    pose.position.set(x,h*.5-.135,z)
    pose.rotation.y=seed*6.28318
    pose.updateMatrix()
    mesh.setMatrixAt(k,pose.matrix)
    plantTint(x,z,false,tint)
    if(rows[i+4]===2)tint.setHex(seed>.94?0xffdbe0:seed>.67?0x979739:0x447865)
    mesh.setColorAt(k,tint.multiplyScalar(.77+seed*.446))
    data[k*2]=0
    data[2*k+1]=seed
  }
  profile.setAttribute('lampAndStone',new InstancedBufferAttribute(data,2))
  mesh.customDepthMaterial=depth
  mesh.castShadow=mesh.receiveShadow=true
  mesh.layers.enable(1)
  const fit=pageFittings(mesh)
  root.add(mesh)
  return {
    prepareView(camera:Camera,high:boolean){
      fit(camera,high)
      profile.setDrawRange(0,(high&&camera.layers.isEnabled(0)?73:31)*3)
    },
    dispose(){
      mesh.removeFromParent()
      mesh.dispose()
      profile.dispose()
      mat.dispose()
      depth.dispose()
      leaf.dispose()
    },
  }
}
