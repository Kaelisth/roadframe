import {
  BufferGeometry,Color,Euler,Float32BufferAttribute,InstancedMesh,Matrix4,MeshStandardMaterial,Vector3,type Group,type Texture,
} from 'three'
import { Auxiliary,type AuxRender } from './secondary'
import { mountainHaze } from './aerial'

type Mirror={x:number;y:number;z:number;yaw:number;tilt:number}
type Section=[r:number,z:number]

/** Lathed convex road mirror. Positive Z faces traffic. Roll the orange
 * pressed housing over the black glass seal and return it to the swivel.
 * Keep the glass in this same draw with a separate surface parameter. */
export function reflector(){
  const xyz:number[]=[],rgb:number[]=[],normal:number[]=[],finish:number[]=[],index:number[]=[]
  const n=32
  function spin(profile:Section[],paint:number,polish=0) {
    const color=new Color(paint)
    const start=xyz.length/3
    profile.forEach(([r,z],i)=>{
      const a=profile[Math.max(0,i-1)],b=profile[Math.min(i+1,profile.length-1)]
      const d=Math.hypot(b[0]-a[0],b[1]-a[1])
      const nr=r===0?0:(a[1]-b[1])/d,nz=r===0?Math.sign(b[0]-a[0]):(b[0]-a[0])/d
      for(let j=0;j<n;j++){
        const t=Math.PI*2*j/n,c=Math.cos(t),s=Math.sin(t)
        xyz.push(r*c,r*s,z)
        normal.push(nr*c,nr*s,nz)
        rgb.push(color.r,color.g,color.b)
        finish.push(polish)
        const k=start+i*n+j,next=start+i*n+(j+1)%n
        if(i>0){
          if(r>0)index.push(k-n,k,next)
          if(profile[i-1][0]>0)index.push(k-n,next,next-n)
        }
      }
    })
  }
  spin(Array.from({length:10},(_,i)=>{
    const r=i*.044
    return [r,.218+Math.sqrt(.853**2-r*r)-.853]
  }),0xbad9e5,1)
  spin([[.388,.121],[.397,.128],[.412,.127],[.425,.106]],0x282625,.12)
  spin([[.405,.113],[.412,.139],[.425,.151],[.448,.15],[.462,.14],[.463,.118],
    [.454,.109],[.451,.052],[.409,.021],[.302,-.01],[.075,-.034],[0,-.034]],0xff5412)
  spin([[.451,.072],[.455,.08],[.455,.092],[.451,.097]],0xea4115,.14)
  spin([[.07,-.031],[.075,-.036],[.073,-.087],[0,-.087]],0x7d7b73,.48)
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(xyz,3))
  g.setAttribute('normal',new Float32BufferAttribute(normal,3))
  g.setAttribute('color',new Float32BufferAttribute(rgb,3))
  g.setAttribute('polish',new Float32BufferAttribute(finish,1))
  g.setIndex(index)
  return g
}

export function bendMirrors(parent:Group,places:Mirror[]){
  if(!places.length)return
  const view=new Auxiliary('Iroha · blind corner',160,160,126,121)
  const origin=new Vector3(),towardCamera=new Vector3(),face=new Vector3()
  const centre={value:new Vector3()},strength={value:0},image={value:null as Texture|null}
  const steel=new MeshStandardMaterial({vertexColors:true})
  steel.onBeforeCompile=s=>{
    Object.assign(s.uniforms,{liveMirror:centre,mirrorGain:strength,curveCapture:image,roadView:{value:view.projection}})
    s.vertexShader=`
      attribute float polish;
      varying float polishV,liveV;
      uniform vec3 liveMirror;
    `+s.vertexShader
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        polishV=polish;
        liveV=1.-step(.35,distance(instanceMatrix[3].xyz,liveMirror));`)
    s.fragmentShader=`
      varying float polishV,liveV;
      uniform float mirrorGain;
      uniform mat4 roadView;
      uniform sampler2D curveCapture;
    `+s.fragmentShader
      .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\nmetalnessFactor=mix(.13,.943,polishV);')
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(.396,.058,polishV);')
      .replace('#include <opaque_fragment>',`
        if(mirrorGain*liveV>.001&&polishV>.98) {
          vec3 ray=inverseTransformDirection(reflect(-normalize(vViewPosition),normal),viewMatrix);
          vec4 c=roadView*vec4(ray,0.);
          vec2 st=c.xy/max(.01,c.w);
          float inside=1.-smoothstep(.84,.996,max(abs(st.x),abs(st.y)));
          vec3 reflected=texture2D(curveCapture,st*.5+.5).rgb;
          outgoingLight=mix(outgoingLight,reflected*vec3(.84,.91,.98)+vec3(.015),inside*mirrorGain*.958);
        }
        #include <opaque_fragment>`)
      .replace('#include <fog_fragment>',mountainHaze)
  }
  const mesh=new InstancedMesh(reflector(),steel,places.length)
  const m=new Matrix4()
  places.forEach(({x,y,z,yaw,tilt},i)=>{
    m.makeRotationFromEuler(new Euler(tilt,yaw,0,'YXZ')).setPosition(x,y,z)
    mesh.setMatrixAt(i,m)
  })
  mesh.name='山道 · convex mirrors'
  mesh.layers.enable(1)
  parent.add(mesh)
  let last=-Infinity,active=-1
  const clip=new Vector3(),point=new Vector3()
  const render:AuxRender=(renderer,scene,camera,high)=>{
    let nearest=24,chosen=-1
    const now=performance.now()
    if(high)for(let i=0;i<places.length;i++){
      const p=places[i]
      point.set(p.x,p.y,p.z).multiply(parent.scale).add(parent.position)
      const d=point.distanceTo(camera.position)
      if(d>nearest||d<.3)continue
      clip.copy(point).project(camera)
      if(clip.z>1||clip.z< -1||Math.abs(clip.x)>1.13||Math.abs(clip.y)>1.22)continue
      towardCamera.subVectors(camera.position,point).normalize()
      face.set(Math.sin(p.yaw),-Math.sin(p.tilt),Math.cos(p.yaw)).normalize()
      if(face.dot(towardCamera)<.52)continue
      chosen=i;nearest=d
      origin.copy(point)
    }
    if(chosen<0){
      strength.value=0
      if(!high || now-last>1600){image.value=null;view.dispose();active=-1}
      return
    }
    strength.value=Math.min(1,(24-nearest)/8)
    if(chosen===active && now-last<(nearest<9?58:145))return
    const item=places[chosen]
    face.set(Math.sin(item.yaw),-Math.sin(item.tilt),Math.cos(item.yaw)).normalize()
    towardCamera.subVectors(origin,camera.position).normalize().reflect(face)
    view.eye.position.copy(origin).addScaledVector(face,.22)
    view.eye.lookAt(towardCamera.add(view.eye.position))
    centre.value.set(item.x,item.y,item.z)
    mesh.visible=false
    try {
      image.value=view.capture(renderer,scene)
      last=now
      active=chosen
    } finally {mesh.visible=true}
  }
  return {render,dispose(){
    view.dispose()
    image.value=null
    mesh.removeFromParent()
    mesh.dispose()
    mesh.geometry.dispose()
    steel.dispose()
  }}
}
