import bark from '../data/scans/bark.jpg'
import { detailSample,finish } from './finish'
import { twigs } from './botany'
import {
  BufferGeometry, Float32BufferAttribute, Vector3, ShaderChunk,
  DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh,
  type MeshDepthMaterial, type MeshLambertMaterial, type Group,
  type WebGLProgramParametersWithUniforms,
} from 'three'

const v=(x:number,y:number,z:number)=>new Vector3(x,y,z)
const zero=new Vector3()
/** A cut branch stores its centreline in crown units and its tapered
 * cross section separately in trunk diameters. Thin trees on broad crowns
 * and young trees thus retain their independently measured girth. */
export function branching(level:0|1|2) {
  const points:number[]=[],axes:number[]=[],colors:number[]=[],normals:number[]=[],tex:number[]=[],idx:number[]=[]
  const put=(p:Vector3,n:Vector3,q:Vector3,u:number,t:number,tone:number)=>{
    points.push(p.x,p.y,p.z)
    axes.push(q.x,q.y,q.z)
    normals.push(n.x,n.y,n.z)
    colors.push(tone,tone,tone)
    tex.push(u,t)
    return tex.length/2-1
  }
  function stick(a:Vector3,b:Vector3,r:number,r2:number,sides=5) {
    const k=b.clone().sub(a).multiply(v(.34,1,.34)).normalize()
    const e1=k.clone().cross(v(0,0,1)).normalize()
    const e2=k.clone().cross(e1)
    const start=tex.length/2
    for(let i=0;i<=sides;i++){
      const phi=i*2*Math.PI/sides
      const n=e1.clone().multiplyScalar(Math.cos(phi)).addScaledVector(e2,Math.sin(phi))
      const aTone=Math.min(1,.49+a.y*3),bTone=Math.min(1,.49+b.y*3)
      const j=put(a,n,n.clone().multiplyScalar(r),i/sides-2,a.y,aTone)
      put(b,n,n.clone().multiplyScalar(r2),i/sides-2,b.y,bTone)
      if(j>start)idx.push(j-2,j,j-1,j-1,j,j+1)
    }
  }
  const fork=v(-.018,.31,.018),knuckle=v(.015,.11,.006)
  if (level===0) {
    stick(zero,knuckle,.69,.49,10)
    stick(knuckle,fork,.498,.427,9)
    for(let j=0;j<7;j++){
      const a=j*2.4
      stick(v(0,.085,0),v(.13*Math.cos(a),0,.13*Math.sin(a)),.24,.21,5)
    }
  } else stick(zero,fork,.6,.427,level===1?6:4)
  stick(fork,v(-.065,.72,-.05),.43,.16,level===0?8:4)
  // Curving scaffolds with a secondary fork and outgoing twigs.
  if(level<2)for (let i=0;i<6;i++){
    const a=i*2.4+.72
    const h=.312+.032*i
    const pin=v(-.025,h,0),r=.23+.018*(i%3)
    const ray=(t:number,y:number,turn=0)=>v(t*Math.cos(a+turn),y,t*Math.sin(a+turn))
    const elbow=ray(.266,h+.104)
    const tip=ray(.602,h+.308,-.26)
    if(level===0){
      stick(pin,elbow,r,r*.77,6)
      stick(elbow,tip,r*.81,.06)
      const mid=ray(.523,h+.186,.352)
      stick(elbow,mid,r*.6,.069)
      stick(mid,ray(.681,h+.261,.5),.087,.035,4)
      stick(elbow.clone().lerp(tip,.48),ray(.46,h+.345,-.623),.079,.024,4)
    }else stick(pin,tip,r,.078,4)
  }
  // Each spray is a shallow folded fan. Gradually varying normals across
  // overlapping fans keep a rounded silhouette in the sun.
  function spray(angle:number,r:number,y:number,w:number,h:number,incline:number,turn:number) {
    const p=v(r*Math.sin(angle),y,r*Math.cos(angle))
    const a=angle+turn
    const forward=v(Math.sin(a),0,Math.cos(a))
    const right=v(Math.cos(a),0,-Math.sin(a))
    const start=tex.length/2
    const vertices=level===0?8:4
    for(let i=0;i<vertices;i++){
      const theta=(i+.5)*Math.PI*2/vertices
      const du=Math.cos(theta)*(vertices===4?.7071:.518)
      const dv=Math.sin(theta)*(vertices===4?.7071:.518)
      const corner=p.clone().addScaledVector(right,du*w).addScaledVector(forward,dv*incline)
      corner.y+=dv*h
      const n=v(corner.x,(corner.y-.523)*3+.15,corner.z).normalize()
      const light=.68+Math.max(0,(corner.y-.29)*.984)
      put(corner,n,zero,.5+du,.5+dv,light)
      if(i>1)idx.push(start,start+i-1,start+i)
    }
  }
  if(level===0){
    for(let i=0;i<11;i++){
      const a=i*2.39996
      const offset=.061*Math.sin(a*3.17)
      spray(a,.657,.508+offset,.856,.287,-.284,.34)
      spray(a+.33,.507,.729+.069*Math.cos(a*3.09),.944,.366,-.59,-.16)
      spray(a+.62,.716,.603+.114*Math.cos(a*2.045),.684,.247,.347,1.71)
      spray(a+.22,.778,.438+offset,.617,.164,-.386,.31)
      spray(a+.79,.739,.693-offset,.531,.193,.395,-.59)
      spray(a-.37,.642,.807+offset,.486,.168,-.406,.86)
    }
    for(let i=0;i<5;i++)spray(i*1.256,.206,.833,1.05,.315,-.49,.51)
    for(let i=0;i<4;i++)spray(i*.785,0,.575,1.847,.54,.07,0)
  }else if(level===1){
    for(let i=0;i<8;i++){
      spray(i*.785,.53,.542+.058*Math.sin(i*2.4),1.28,.473,-.27,0)
      spray(i*.785+.46,.34,.735,1.375,.46,-.762,.28)
    }
    for(let i=0;i<3;i++)spray(i*1.047,0,.597,1.955,.562,0,0)
  }else {
    for(let i=0;i<4;i++)spray(i*.785,0,.654,2.12,.727,i%2?.48:-.37,.33)
    spray(0,0,.668,1.83,.183,1.83,0)
  }
  const geometry=new BufferGeometry()
  const attr=(name:string,a:number[],size=3)=>geometry.setAttribute(name,new Float32BufferAttribute(a,size))
  attr('position',points)
  attr('girth',axes)
  attr('normal',normals)
  attr('color',colors)
  attr('uv',tex,2)
  geometry.setIndex(idx)
  return geometry
}

export const treeFinish=()=>finish(bark,'Trident maple · bark')
export function trainCrown(shader:WebGLProgramParametersWithUniforms,wind:{value:number},wood?:ReturnType<typeof treeFinish>) {
  if(wood){
    shader.uniforms.uWood=wood.map
    shader.uniforms.uWoodReady=wood.ready
    shader.fragmentShader='#define BARK_SCAN\n'+shader.fragmentShader
  }
  shader.uniforms.uGust=wind
  shader.vertexShader=shader.vertexShader.replace('#include <common>',`#include <common>
    uniform float uGust;
    attribute vec3 girth;
    attribute vec4 growth;
    varying vec3 vBough;`)
    .replace('#include <color_vertex>',ShaderChunk.color_vertex.replace(
      'vColor.xyz *= instanceColor.xyz;','if(uv.x>-.5 && (uv.x<1.5 || uv.y>.5))vColor.xyz *= instanceColor.xyz;'))
    .replace('#include <begin_vertex>',`#include <begin_vertex>
      float h=position.y;
      float genus=growth.w;
      float radial=growth.x;
      if(genus==1.) h+=.36*(.81-h)*smoothstep(.28,.8,h);
      if(genus==3.) {
        float skirt=.5+.5*sin(h*45.7+position.y*3.7);
        radial*=clamp((1.68-1.581*h)*(.86+.185*skirt),.084,1.16);
      }
      if(genus==5.) radial*=1.12-.34*h;
      if(genus==7.) {
        h=h+.36*(.713-h)*smoothstep(.22,.74,h);
        radial*=.75+.35*h;
      }
      if(genus==6.) {
        h=mix(h,.718+.246*h,smoothstep(.002,.30,h));
        radial*=smoothstep(.25,.48,position.y);
      }
      vec3 grown=vec3(position.x*radial,h*growth.y,position.z*radial);
      transformed=grown+girth*growth.z;
      vBough=vec3(genus,growth.z,h*growth.y);
      float phase=uGust+dot(instanceMatrix[3].xz,vec2(.32,.51));
      float breeze=sin(phase*.83+position.x*1.26)+.423*sin(phase*1.934+position.z*2.9);
      transformed.xz+=h*h*breeze*vec2(.094,.063);
      if(uv.x>2.){
        float flutter=sin(dot(position.xz,vec2(9.76,7.51))+phase*3.73);
        transformed.y+=(uv.x-2.)*.038*flutter;
        transformed.x+=.021*(uv.x-2.)*breeze;
      }
    `)
  shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
    varying vec3 vBough;
    #ifdef BARK_SCAN
      uniform bool uWoodReady;
      uniform sampler2D uWood;
      ${detailSample}
    #endif`)
    .replace('#include <normal_fragment_begin>',ShaderChunk.normal_fragment_begin.replace(
      'normal *= faceDirection;', 'if (vMapUv.x<0.) normal *= faceDirection;'))
    .replace('#include <map_fragment>',`
      vec2 fibers=vec2(0.);
      if(vMapUv.x>1.5){
        diffuseColor.rgb*=mix(vec3(.84),vec3(1.21,1.135,1.066),vMapUv.y);
      }else if(vMapUv.x>=0.){
        diffuseColor*=texture2D(map,vMapUv);
      }else{
        // Long fissures and the patchy, flaking bark of a London plane.
        vec2 q=vec2(vMapUv.x*3.14*vBough.y,vBough.z);
        float n=sin(q.x*101.+2.46*sin(q.y*14.+sin(q.x*22.2)));
        float m=sin(6.97*q.y+sin(q.x*12.7))+sin(q.y*17.34+q.x*29.92)+.29*n;
        vec3 wood=mix(vec3(.088,.065,.047),vec3(.185,.143,.111),.41+n*.36+.12*m);
        if(vBough.x==1.)wood=mix(wood,vec3(.39,.356,.256),.35+.42*smoothstep(.232,.37,m));
        #ifdef BARK_SCAN
          if(uWoodReady){
            vec2 chart=vec2(vMapUv.x*max(1.,floor(1.91*vBough.y+.5)),vBough.z/1.8);
            vec3 ridges=mineralSample(texture2D(uWood,chart).rgb);
            fibers=ridges.xy;
            wood=mix(wood,vBough.x==1.?vec3(.27,.231,.17):vec3(.117,.085,.059),.61);
            wood*=clamp(.865+3.13*ridges.z,.32,1.7);
          }
        #endif
        diffuseColor.rgb*=wood;
      }
    `)
    .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
      #ifdef BARK_SCAN
        if(vMapUv.x<0. && uWoodReady){
          vec3 up=mat3(viewMatrix)[1];
          normal=normalize(normal+cross(up,normal)*fibers.x*1.91+up*fibers.y);
        }
      #endif`)
    .replace('#include <opaque_fragment>',`
      if(vMapUv.x>0.)outgoingLight+=diffuseColor.rgb*vec3(.099,.154,.062);
      #include <opaque_fragment>
    `)
}

export function swath(parent:Group,material:MeshLambertMaterial,depth:MeshDepthMaterial,level:0|1|2|3,size:number,geometry?:BufferGeometry) {
  const g=geometry??(level===3?twigs():branching(level))
  const growth=new InstancedBufferAttribute(new Float32Array(size*4),4).setUsage(DynamicDrawUsage)
  g.setAttribute('growth',growth)
  const mesh=new InstancedMesh(g,material,size)
  mesh.name=['Avenue trees · scaffold limbs','Avenue trees · street','Avenue trees · park','Avenue trees · folded leaves'][level]
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.instanceColor=new InstancedBufferAttribute(new Float32Array(size*3),3).setUsage(DynamicDrawUsage)
  mesh.frustumCulled=false
  mesh.customDepthMaterial=depth
  mesh.castShadow=level===0
  mesh.receiveShadow=level!==2
  if(level<2)mesh.layers.enable(1)
  mesh.count=0
  parent.add(mesh)
  return {mesh,growth}
}
