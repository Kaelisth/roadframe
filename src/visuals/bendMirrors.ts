import {
  BufferGeometry,Color,Euler,Float32BufferAttribute,InstancedMesh,Matrix4,MeshStandardMaterial,type Group,
} from 'three'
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
  const steel=new MeshStandardMaterial({vertexColors:true})
  steel.onBeforeCompile=s=>{
    s.vertexShader='attribute float polish; varying float polishV;\n'+s.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\npolishV=polish;')
    s.fragmentShader='varying float polishV;\n'+s.fragmentShader
      .replace('#include <metalnessmap_fragment>','#include <metalnessmap_fragment>\nmetalnessFactor=mix(.13,.943,polishV);')
      .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=mix(.396,.058,polishV);')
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
  return ()=>{
    mesh.removeFromParent()
    mesh.dispose()
    mesh.geometry.dispose()
    steel.dispose()
  }
}
