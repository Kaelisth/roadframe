import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial, type Group,
} from 'three'
import earcut from 'earcut'
import source from '../data/city/quays.bin?url&inline'
import { Sections } from '../workers/sections'
import { waterline } from '../map/eastRiver'
import { Structure } from './structure'
import { mountainHaze } from './aerial'

/** A single mesh across the two riverbanks. All XY points are in the
 * bridge's local chart and the same chart is used to lay the stone courses
 * and boards. The paving is never registered as an extra public street. */
export function quayDeck() {
  const data=new Sections(source)
  const palettes=[0x7f9b53,0x8e8b7a,0x698983,0xb49071,0xb1a597,0xb7b09d,0x788370,0x736e66,0x276b8c]
  const deck=[.068,.086,.118,.148,.101,.123,.142,-.105,waterline-.112]
  const xyz:number[]=[],color:number[]=[],kind:number[]=[],index:number[]=[]
  const tint=new Color()
  for(let k=0;k<palettes.length;k++) {
    tint.setHex(palettes[k])
    for(const poly of data.polygons()){
      const plan:number[]=[],holes:number[]=[],base=xyz.length/3
      for(const [j,ring]of poly.entries()){
        if(j)holes.push(plan.length/2)
        for(const p of ring){
          xyz.push(p.x,deck[k],p.z)
          color.push(tint.r,tint.g,tint.b)
          kind.push(k<7?k:k+1) // 7 denotes the extruded walls below
          plan.push(p.x,p.z)
        }
      }
      const tri=earcut(plan,holes)
      for(let i=0;i<tri.length;i+=3)index.push(base+tri[i],base+tri[i+2],base+tri[i+1])
    }
  }
  const rig=new Structure()
  rig.mirrorCutoff=6.81
  rig.mirrorArea=2.5
  let posts=0,length=0
  for(let n=data.read();n;n=data.read()){
    // Join each endpoint once. The old offset strips left triangular
    // cracks on every turn, especially along the sloping stone shore.
    const line=Array.from({length:n},()=>({x:data.read()*.1,z:data.read()*.1}))
    const normal=line.slice(1).map(({x,z},i)=>{
      const u=x-line[i].x,v=z-line[i].z,d=Math.hypot(u,v)||1
      return {x:-v/d,z:u/d}
    })
    const loop=line[0].x===line[n-1].x&&line[0].z===line[n-1].z
    const joints=line.map(({x,z},i)=>{
      const a=normal[i-1]??(loop?normal[n-2]:normal[0])
      const b=normal[i]??(loop?normal[0]:normal[n-2])
      // Limit the miter even on narrow notches between piers.
      const d=Math.max(.74,1+a.x*b.x+a.z*b.z)
      const park=x>12&&x<422&&z>172
      return {x:(a.x+b.x)/d,z:(a.z+b.z)/d,foot:park?2.63:.43,toe:park?3.02:.46}
    })
    let {x,z}=line[0]
    let pitch=1.1
    for(let i=1;i<n;i++) {
      const {x:a,z:b}=line[i]
      const dx=a-x,dz=b-z,len=Math.hypot(dx,dz)
      if(len<.015){x=a;z=b;continue}
      const fx=dx/len,fz=dz/len,nx=-fz,nz=fx,yaw=Math.atan2(dx,dz)
      const timber=x< -184&&x> -550&&z< -220
      const park=x>12&&x<422&&z>172
      const base=xyz.length/3
      // A shallow sloping revetment where the shore meets the park.
      const m=joints[i-1],p=joints[i]
      for(const [u,h,r,v=u]of [[-.59,-.22,.81],[.02,.143,1],[.397,.095,1],
        [.39,-.47,.798],[m.foot,-4.431,.71,p.foot],[m.toe,waterline-.32,.42,p.toe]]){
        const k=kind.length-base
        xyz.push(x+m.x*u,h,z+m.z*u,a+p.x*v,h,b+p.z*v)
        tint.setHex(k<6?0xbdb19b:timber?0x715743:park?0x999486:0x8d847c).multiplyScalar(r)
        color.push(tint.r,tint.g,tint.b,tint.r,tint.g,tint.b)
        kind.push(7,7)
        if(k)index.push(base+k-2,base+k-1,base+k,base+k-1,base+k+1,base+k)
      }
      length+=len
      const parkEdge=park&&len<7.4
      if(!parkEdge){
        for(const h of [.618,1.25]){
          rig.beam([x-.367*nx,h,z-.367*nz],[a-.367*nx,h,b-.367*nz],.099,h>1?.124:.074,timber?0x6c422b:0x415461)
        }
      }
      for(;pitch<len;pitch+=timber?3.26:parkEdge?4.1:5.21){
        const u=x+pitch*fx,v=z+pitch*fz
        if(!parkEdge)rig.box(u-.367*nx,.71,v-.367*nz,.152,1.28,.137,0x374452,0,0,yaw)
        if(timber||!park&&posts%2===0){
          const h=timber?5.61:5.17
          rig.box(u+.612*nx,-2.44,v+.612*nz,.421,h,.471,0x533f33,0,0,yaw)
          if(timber){
            rig.box(u+.612*nx,.358,v+.612*nz,.491,.147,.563,0xe6dac6,0,0,yaw)
            rig.box(u+.862*nx,-2.26,v+.862*nz,.169,3.93,.19,0x332b2a,0,0,yaw)
          }
        }
        if(posts++%6===1&&!parkEdge) {
          const px=u-1.17*nx,pz=v-1.17*nz
          rig.fixture(()=>{
            rig.box(px,2.41,pz,.151,4.77,.151,0x384850)
            rig.box(px,4.83,pz,.429,.56,.429,0xffdfab,2.87)
            rig.box(px,5.14,pz,.656,.146,.656,0x3f5053)
          })
        }
      }
      pitch-=len
      x=a;z=b
    }
  }
  if(!data.done)throw Error('Extra shoreline records')
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(xyz,3))
  g.setAttribute('color',new Float32BufferAttribute(color,3))
  g.setAttribute('apron',new Float32BufferAttribute(kind,1))
  g.setIndex(index)
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return {geometry:g,rig,posts,length}
}

export function quays(root:Group) {
  const {geometry,rig}=quayDeck()
  const material=new MeshStandardMaterial({vertexColors:true,side:DoubleSide,roughness:.87,polygonOffset:true,
    polygonOffsetUnits:-1,polygonOffsetFactor:-.51})
  material.onBeforeCompile=shader=>{
    const common='varying vec3 vYard; flat varying float vApron;\n'
    shader.vertexShader='attribute float apron;\n'+common+shader.vertexShader
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vYard=position;
        vApron=apron;`)
    shader.fragmentShader=common+shader.fragmentShader
      .replace('#include <common>',`#include <common>
        float series(vec2 i){
          vec3 s=fract(vec3(i.xyx)*vec3(.31331,.11369,.2271));
          s+=dot(s,s.yzx+19.17);
          return fract((s.x+s.y)*s.z);
        }
        float wear(vec2 p){
          vec2 a=floor(p),u=fract(p);
          u=u*u*(3.-2.*u);
          return mix(mix(series(a),series(a+vec2(1,0)),u.x),
            mix(series(a+vec2(0,1)),series(a+vec2(1,1)),u.x),u.y);
        }`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 p=vYard.xz;
        float d=length(vViewPosition);
        float tone=wear(p*.109+vYard.y);
        float grains=series(floor(p*61.+vYard.y));
        if(vApron>7.5){
          diffuseColor.rgb*=.74+.24*wear(p*.021)+.17*tone;
        }else if(vApron<.5){
          diffuseColor.rgb*=.42+.71*tone+.27*wear(p*1.13)+.14*grains;
        }else{
          bool wharf=vApron>6.5;
          bool timber=vApron==3.;
          vec2 at=timber?mat2(.998,-.062,.062,.998)*p/vec2(2.67,.247):
            wharf?vec2((p.x+p.y)/1.42,vYard.y/.51):mat2(.707,.707,-.707,.707)*p/vec2(1.41,.89);
          at.x+=.5*mod(floor(at.y),2.);
          vec2 edge=abs(fract(at+.5)-.5),aa=clamp(fwidth(at),.002,.23);
          vec2 line=smoothstep(.013-aa,.017+aa,edge);
          float joint=(1.-line.x*line.y)*(1.-smoothstep(40.,190.,d));
          float delta=vApron<2.5||vApron==6.?0.:1.;
          float grain=timber?wear(at*vec2(.96,14.)):grains;
          diffuseColor.rgb*=(.69+(.17+.16*delta)*series(floor(at))+.19*tone+.14*grain)*(1.-.49*joint*delta);
          if(wharf)diffuseColor.rgb*=mix(vec3(.38,.46,.31),vec3(1.),smoothstep(-4.61,-3.49,vYard.y+.176*wear(p*1.4)));
        }`)
      .replace('#include <opaque_fragment>',`
        if(vApron>8.5){
          float swell=wear(p*vec2(.12,.17));
          outgoingLight=mix(outgoingLight,fogColor,.21+.15*swell);
        }
        #include <opaque_fragment>`)
      .replace('#include <fog_fragment>',mountainHaze)
  }
  const mesh=new Mesh(geometry,material)
  mesh.name='East River · piers, pavers, parks and bulkheads'
  mesh.receiveShadow=true
  mesh.layers.enable(1)
  root.add(mesh)
  const works=rig.join(root)
  return {
    update(night:number,high:boolean,r:number) {
      works.light(night)
      works.reduced(!high||r>924)
    },
    dispose(){
      works.dispose()
      mesh.removeFromParent()
      geometry.dispose()
      material.dispose()
    },
  }
}
