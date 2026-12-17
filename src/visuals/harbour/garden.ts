import { DoubleSide,MeshDepthMaterial,RGBADepthPacking,type BufferGeometry,type Group,type Texture,type WebGLProgramParametersWithUniforms } from 'three'
import { leafTexture } from '../foliage'
import { pageMesh } from '../pages'
import { coating,mount,random,Sheets,type Point } from './fabric'

type Specimen={x:number;y:number;z:number;height:number;spread:number;family:number;distance:number}
export function treesIn(raw:ArrayBuffer){
  const a=new Int16Array(raw)
  if(a.length%7)throw Error('Canopy size')
  const trees:Specimen[]=[]
  for(let j=0;j<a.length;j+=7){
    trees.push({x:a[j]/16,y:a[j+1]/16,z:a[j+2]/16,height:a[j+3]/256,spread:a[j+4]/256,
      family:a[j+5],distance:a[j+6]/16})
  }
  return trees
}

const palms=[0x657a36,0x8e9c3a,0x677a34,0x56702c,0x8a9637,0x879d49,0x718135]
const laurel=[0x527240,0x80a253,0x799644,0x436231,0x839e52,0x6c913b,0x84a75d]
const evergreen=[0x4d6935,0x5d7f48,0x415e35,0x547342,0x869b3c,0x647c3f]
const flowers=[0xda685f,0xf4b6a5,0xcd4361,0xfff5db]
const bark=[0x705039,0x705342,0x79573d,0x5e453a]

function trunk(b:Sheets,a:Point,q:Point,r:number,r1:number,tint:number,sides:number,seed:number){
  function p(c:Point,i:number,k:number):Point {
    const t=i*Math.PI*2/sides
    return [c[0]+k*Math.cos(t),c[1],c[2]+k*Math.sin(t)]
  }
  for(let i=0;i<sides;i++){
    b.quad(p(a,i,r),p(q,i,r1),p(q,i+1,r1),p(a,i+1,r),tint,1,seed,i+1,q[1],i,a[1],.72)
  }
}

function fan(b:Sheets,p:Specimen,key:number){
  const {x,y,z,spread:r}=p,h=p.height
  const near=p.distance<95,d=random(key*49)*6.283
  const dx=.175*Math.cos(d)*r,dz=.19*Math.sin(d)*r
  const width=Math.min(.35,h*.0235),k=key%255
  const base:Point=[x,y-3.44,z],joint:Point=[x+dx*.16,y+h*.488,z+dz*.14]
  const top:Point=[x+dx,y+h*.878,z+dz],pith:Point=[x+dx,y+h*.757,z+dz]
  trunk(b,base,joint,width*1.36,width,0x997658,near?7:4,k)
  trunk(b,joint,top,width,width*.862,0x9d8065,near?7:4,k)
  trunk(b,pith,top,width*.81,width*1.943,0x786239,near?7:4,k)
  const fronds=near?19:12
  const size=near?5:3
  for(let i=0;i<fronds;i++){
    const phi=i*2.39996+d
    const fraction=i/(fronds-1)
    const tier=random(i*17+key*55)
    const R=r*(1.09-fraction*.548)*(.793+.326*tier)
    const span=(near?.196:.22)*r*(.74+tier*.52)
    const tx=Math.cos(phi),tz=Math.sin(phi)
    function leaf(j:number,w:number):Point{
      const u=j/size
      const broad=span*Math.min(1,Math.sqrt(u*(1-u))*2.36+.042)
      const f=u*R
      const curve=R*(u*(.61+fraction*1.49)-(.94+fraction*.22)*u*u)
      const drop=Math.abs(w)*broad*(.52+.27*u)
      return [top[0]+f*tx-w*broad*tz,top[1]+curve-drop,top[2]+f*tz+w*broad*tx]
    }
    const color=palms[(key+Math.floor(i*.63))%palms.length]
    for(let j=0;j<size;j++){
      for(const w of [-1,1])b.quad(leaf(j,0),leaf(j+1,0),leaf(j+1,w),leaf(j,w),color,
        2,k,w,(j+1)/size,0,j/size,.77)
    }
  }
}

function grove(b:Sheets,p:Specimen,key:number){
  const {x,y,z,height:h,spread:r,family:f}=p
  const k=key%255
  const full=p.distance<110,mid=p.distance<287
  const pine=f===1,spire=f===2,bush=f===4
  const center=y+h*(pine?.818:spire?.578:.681)
  const tall=h*(pine?.282:spire?.643:.5)
  const palette=pine||spire?evergreen:laurel
  const shade=palette[key%palette.length]
  const rotation=random(key*21)*6.283
  const base:Point=[x,y-2.754,z],main:Point=[x,center,z]
  if(!bush)trunk(b,base,main,.037*h,h*.018,bark[k%4],full?5:3,k)
  function cloud(px:number,py:number,pz:number,radius:number,height:number,a:number,c:number,lift:number) {
    const cs=Math.cos(a),sn=Math.sin(a)
    const corner=(w:number,l:number):Point=>[px+w*cs*radius+l*sn*lift,py+l*height,pz+w*sn*radius-l*cs*lift]
    // Bow the spray along its central twig. Its two planes have different
    // normals in the sun and the gap stays visible from the cockpit.
    if(full){
      const l=corner(-1,-1),u=corner(-1,1),right=corner(1,1),d=corner(1,-1)
      const mid0=corner(0,-.93),mid1=corner(0,.96)
      mid0[0]+=sn*radius*.28;mid0[2]-=cs*radius*.28
      mid1[0]+=sn*radius*.21;mid1[2]-=cs*radius*.21
      b.quad(l,u,mid1,mid0,c,3,k,.5,1,0,0,.52)
      b.quad(mid0,mid1,right,d,c,3,k,1,1,.5,0,.52)
    }else b.quad(corner(-1,-1),corner(-1,1),corner(1,1),corner(1,-1),c,3,k,1,1,0,0,.48)
  }
  const wide=spire?.673:1.06
  const n=full?6:mid?4:3
  for(let i=0;i<n;i++){
    const a=rotation+Math.PI*i/n
    cloud(x,center,z,r*wide,tall,a,shade,(i%2?1:-1)*r*.31)
  }
  if(full||mid){
    const branches=full?8:4
    for(let j=0;j<branches;j++){
      const phi=rotation+j*2.39996
      const t=random(j*741+k*97)
      const dx=Math.cos(phi),dz=Math.sin(phi)
      const reach=r*(spire?.471:.501+t*.187)
      const rise=tall*(spire?j/branches-.65:.689*t-.3)
      const u=x+reach*dx,v=z+reach*dz
      const d=palette[Math.floor(t*palette.length)]
      if(full&&j<5&&!bush){
        const from:Point=[x,y+h*(pine?.48:.37),z]
        trunk(b,from,[u,center+rise,v],h*.011,h*.004,bark[k%4],3,k)
      }
      const br=bush&&t>.371?flowers[key%flowers.length]:d
      cloud(u,center+rise,v,r*(.47+.21*t),tall*.718,phi+1.52,br,r*.27)
      if(full)cloud(u,center+rise+tall*.16,v,r*.515,tall*.397,phi,d,r*.452)
    }
  }
}

export function vegetation(list:Specimen[]){
  const b=new Sheets(192512)
  for(let i=0;i<list.length;i++)(list[i].family===0?fan:grove)(b,list[i],i+87)
  return b.geometry()
}

function leaves(shader:WebGLProgramParametersWithUniforms,map:Texture,clock:{value:number},depth=false){
  shader.uniforms.fronds={value:map}
  shader.uniforms.breeze=clock
  shader.vertexShader=`uniform float breeze;
    ${depth?'attribute vec4 stock;':''}
    varying vec3 crown;
    ${shader.vertexShader}`
    .replace('#include <begin_vertex>',`#include <begin_vertex>
      crown=stock.xyz;
      if(stock.z>1.5){
        float bend=sin(breeze*1.81+stock.w*91.13+position.z*.67);
        float wave=sin(breeze*1.31+position.x*.33+position.y*.53);
        transformed.xz+=vec2(.058*bend,.093*wave)*stock.y*stock.y;
        transformed.y+=.069*wave*stock.y;
      }`)
  shader.fragmentShader=`uniform sampler2D fronds;
    varying vec3 crown;
    ${shader.fragmentShader}`
    .replace('#include <alphatest_fragment>',`
      float mode=crown.z;
      vec2 blade=crown.xy;
      if(mode>2.5){
        vec4 tint=texture2D(fronds,blade);
        if(tint.a<.302)discard;
        ${depth?'':'diffuseColor.rgb*=tint.rgb*(.67+.65*blade.y);'}
      }else if(mode>1.5){
        float u=abs(blade.x),v=blade.y;
        float f=v*34.+u*(2.39-.99*v);
        float edge=abs(fract(f)-.5);
        float small=1.-smoothstep(.11,.62,fwidth(f));
        float tooth=.451-.21*u;
        float margin=.82+.122*sin(floor(f)*2.137);
        if(u>.071&&(u>margin||small*edge>tooth))discard;
        ${depth?'':`
          float vein=1.-smoothstep(.028,.079,u);
          diffuseColor.rgb*=(1.-.35*small*edge)*(.79+.41*v);
          diffuseColor.rgb+=vec3(.169,.145,.031)*vein;`}
      }
      ${depth?'':`else{
        float ring=fract(blade.y*4.781+.214*cos(blade.x*3.14));
        diffuseColor.rgb*=.638+.37*smoothstep(.026,.39,ring);
      }`}
    `)
  if(!depth)shader.fragmentShader=shader.fragmentShader.replace('#include <opaque_fragment>',`
      if(mode>1.5)outgoingLight+=diffuseColor.rgb*(1.-marquee)*vec3(.255,.321,.127);
      #include <opaque_fragment>`)
}

export function gardens(root:Group,night:{value:number},clock:{value:number},g:BufferGeometry){
  const map=leafTexture()
  const mat=coating('Maritime pines, palms, cypress and oleander',night,s=>leaves(s,map,clock),true)
  const depth=new MeshDepthMaterial({side:DoubleSide,depthPacking:RGBADepthPacking})
  depth.onBeforeCompile=s=>leaves(s,map,clock,true)
  depth.customProgramCacheKey=()=>mat.name+' · shadow'
  const mesh=mount(root,g,mat,'Riviera · surveyed gardens',false,false)
  mesh.customDepthMaterial=depth
  mesh.castShadow=true
  pageMesh(mesh,53,1480,350,true)
  return ()=>{
    mesh.removeFromParent()
    mesh.geometry.dispose()
    mat.dispose()
    depth.dispose()
    map.dispose()
  }
}
