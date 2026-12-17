import {
  BufferGeometry, Color, Float32BufferAttribute, type Group, InstancedMesh,
  Matrix4, MeshStandardMaterial, type WebGLProgramParametersWithUniforms,
} from 'three'

/** Fine details use a signed recipe index already available in the member
 * batch. Apply the extra shader only to the interior fixtures. */
export function bindingDetails(shader:WebGLProgramParametersWithUniforms) {
  const v='varying vec3 vCover;'
  shader.vertexShader=shader.vertexShader.replace('#include <common>',v+'\n#include <common>')
    .replace('#include <begin_vertex>',`#include <begin_vertex>
      vCover=position+.5;`)
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',v+'\n#include <common>')
    .replace('#include <alphatest_fragment>',`
      if(vFinish.y<-.5){
        vec2 uv=vCover.xy;
        vec2 aa=fwidth(uv);
        float salt=-vFinish.y;
        float folded=1.-.31*pow(abs(uv.x*2.-1.),4.);
        float page=step(.998,vCover.y)*step(.08,uv.x)*step(uv.x,.92);
        vec3 ground=diffuseColor.rgb*folded;
        float shade=mix(.43,1.,smoothstep(.0,.16,uv.y));
        float lines=step(.025,abs(uv.x-.143))*.18+.82;
        float falloff=1.-smoothstep(.012,.096,max(aa.x,aa.y));
        float ink=0.;
        if(vCover.z>.997){
          float spot=abs(fract(uv.y*7.62+salt*.4)-.5);
          float band=1.-smoothstep(.019,.027+aa.y,abs(uv.y-.146));
          float glyph=step(abs(uv.x-.5),.228+sin(ceil(uv.y*8.+salt))* .071)*step(.351,uv.y)*step(uv.y,.874);
          glyph*=step(.075,spot)*step(.17,fract(uv.x*(5.+mod(salt,3.))+spot*2.+salt));
          float edge=1.-smoothstep(.006,.016+aa.y,min(abs(uv.y-.921),abs(uv.y-.248)));
          ink=max(max(band,glyph),edge);
        }
        vec3 gilt=mix(vec3(.89,.69,.31),vec3(.15,.024,.003),step(.45,dot(ground,vec3(.24,.66,.1))));
        diffuseColor.rgb=mix(ground,mix(ground*lines,gilt,ink),falloff)*shade;
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.81,.744,.568),page);
      }
      #include <alphatest_fragment>`)
}

/** A single low-poly café place setting, lathed in metres. A saucer,
 * tapered ceramic cup, coffee, handle and pendant share one geometry. */
function china() {
  const pos:number[]=[],col:number[]=[],tri:number[]=[],lit:number[]=[]
  const tint=new Color()
  function sweep(profile:number[][],hex:number,glow=0) {
    const n=10
    tint.setHex(hex)
    const start=pos.length/3
    for(let i=0;i<profile.length;i++) {
      const [y,r]=profile[i]
      for(let j=0;j<n;j++){
        const a=Math.PI*2*j/n
        pos.push(Math.cos(a)*r,y,Math.sin(a)*r)
        col.push(tint.r,tint.g,tint.b)
        lit.push(glow)
        if(i) {
          const l=start+(i-1)*n+j,k=start+(i-1)*n+(j+1)%n
          tri.push(l,l+n,k,k,l+n,k+n)
        }
      }
    }
  }
  sweep([[.003,.072],[.021,.124],[.028,.124],[.019,.064],[.019,0]],0xe4dbbe)
  sweep([[.018,.054],[.047,.064],[.109,.082],[.145,.083],[.146,.076],[.121,.075]],0xf7efd8,.14)
  sweep([[.122,.077],[.123,.06],[.124,0]],0x592713)
  sweep([[.123,.053],[.124,.035]],0xecc684)
  sweep([[.129,.019],[.129,0]],0xe8dcc1)
  sweep([[1.146,.215],[1.155,.222],[1.191,.213],[1.345,.071],[1.405,.059],[1.409,0]],0x9f5921,.19)
  sweep([[1.117,0],[1.117,.115],[1.152,.214]],0xffdf89,2.81)
  sweep([[1.388,.013],[2.27,.012]],0x232326)
  const start=pos.length/3
  for(let i=0;i<=5;i++){
    const a=(i/5-.5)*Math.PI
    for(let j=0;j<4;j++){
      const r=j<2?.045:.03
      pos.push(.066+Math.cos(a)*r,.088+r*Math.sin(a),j===0||j===3?-.014:.014)
      col.push(.88,.81,.65)
      lit.push(.08)
      if(i) {
        const l=start+(i-1)*4+j,k=start+(i-1)*4+(j+1)%4
        tri.push(l,l+4,k,k,l+4,k+4)
      }
    }
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(pos,3))
  g.setAttribute('color',new Float32BufferAttribute(col,3))
  g.setAttribute('lit',new Float32BufferAttribute(lit,1))
  g.setIndex(tri)
  g.computeVertexNormals()
  return g
}

export class Cafe {
  private placements:number[]=[]
  add(x:number,z:number,y:number,yaw:number) {
    const mat=new Matrix4().makeRotationY(yaw)
    mat.setPosition(x,y,z)
    this.placements.push(...mat.elements)
  }
  join(parent:Group) {
    const g=china()
    const m=new MeshStandardMaterial({roughness:.315,metalness:.1,vertexColors:true})
    const hour={value:.22}
    m.onBeforeCompile=s=>{
      s.uniforms.uWarm=hour
      s.vertexShader='attribute float lit;varying float vLit;\n'+s.vertexShader
        .replace('#include <begin_vertex>','#include <begin_vertex>\n vLit=lit;')
      s.fragmentShader='uniform float uWarm; varying float vLit;\n'+s.fragmentShader
        .replace('#include <emissivemap_fragment>','#include <emissivemap_fragment>\n totalEmissiveRadiance+=diffuseColor.rgb*uWarm*vLit;')
    }
    const mesh=new InstancedMesh(g,m,this.placements.length/16)
    mesh.instanceMatrix.array.set(this.placements)
    mesh.name='Café · porcelain and pendant lamps'
    mesh.computeBoundingSphere()
    parent.add(mesh)
    return {
      set(x:number,z:number,night:number){
        hour.value=.42+.58*night
        mesh.visible=Math.hypot(x+28,z-11)<89
      },
      dispose(){mesh.removeFromParent();mesh.dispose();m.dispose();g.dispose()}
    }
  }
}
