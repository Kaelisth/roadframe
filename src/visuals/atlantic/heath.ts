import {
  Box3, Color, DoubleSide, DynamicDrawUsage, Frustum, InstancedBufferAttribute,
  InstancedMesh, Matrix4, MeshDepthMaterial, MeshLambertMaterial, RGBADepthPacking, Vector3,
  type BufferGeometry, type Camera, type Group, type Material, type WebGLProgramParametersWithUniforms,
} from 'three'
import { rockKit } from '../scans'
import { Sheets, random, type Point } from '../harbour/fabric'
import { hazeOnPass } from '../aerial'
import { shadowFor } from '../caster'
import { grass } from '../understory'
import { plant } from '../soilShade'
import { leafTexture } from '../foliage'
import type { Lighting } from './skerries'

const palettes=[
  [0x719137,0x56692a,0x879441,0x647235,0x528030,0x916333],
  [0x415840,0x3d5036,0x34543a,0x5b7048,0x445f49],
  [0x7f742c,0x615c27,0x435737,0x758143],
  [0x696f79,0x686c73,0x5e666c,0x69727b,0x616b75],
  [0x676c74,0x7b8087,0x656769,0x74787b,0x747678],
  [0x94964b,0x9d973d,0xc3a258,0x848a2c,0x69742f,0x738c3f],
]

/** A stem and whorls of drooping, folded boughs. Each ring rotates
 * relative to the last, so a glancing view also has a broken outline. */
function canopy(kind:number){
  const conifer=kind===1,shrub=kind===2
  const g=new Sheets(218)
  if(!shrub)for(let i=0;i<5;i++){
    const point=(j:number,r:number,y:number):Point=>[r*Math.cos(j*1.25664),y,r*Math.sin(j*1.25664)]
    g.quad(point(i,.057,-.11),point(i,.016,.742),point(i+1,.016,.742),point(i+1,.057,-.11),0x7b6251,0)
  }
  const tiers=conifer?7:shrub?3:4
  for(let k=0;k<tiers;k++){
    const ratio=k/(tiers-1)
    const tier=shrub?.228+ratio*.529:conifer?.217+.722*ratio:.354+.434*ratio
    const count=conifer?5-k%2:shrub?5:6
    for(let i=0;i<count;i++){
      const h=13*k+i+36*kind+773,r=random(h),j=random(h+256)
      const t=i*6.283185/count+k*2.49+r*.43,dx=Math.cos(t),dz=Math.sin(t)
      const radius=(conifer?.945-.754*ratio+.172*Math.sin(3.13*ratio):.786+.318*Math.sin(3.7*ratio))*(.802+.477*j)
      const width=radius*(conifer?.583:.717)
      const y=tier+.108*(j-.5)
      const rise=(.041+.167*r)*(conifer?.41:1.)
      const mode=conifer?2:1
      function vertex(u:number,v:number,bend:number){
        const out=radius*v,w=width*u
        const a=dx*out-dz*w,b=dz*out+dx*w
        const top=y+rise*v+(conifer?-.161*v:-.052*v)+bend*(conifer?.544:1)
        const ny=.47+2.4*(top-tier)
        const len=Math.max(.00001,Math.hypot(a,ny,b))
        g.point([a,top,b],[a/len,ny/len,b/len],0xf2ffe5,.5+.47*u,.067+.871*v,mode,
          i+9*k,(.42+.359*v+.316*ratio+.242*r)*(.98+bend))
      }
      const idx=g.vertices
      vertex(0,-.058,.11)
      vertex(-1,.424,-.057-r*.086)
      vertex(.039,.586,.104)
      vertex(1,.487,-.091)
      vertex(0,1,.019)
      for(const a of [0,1,2,2,1,4,0,2,3,3,2,4])g.index(idx+a)
    }
  }
  return g.geometry()
}

function groveMaterial(light:Lighting){
  const bark=leafTexture(),clock={value:0}
  const leaves=(s:WebGLProgramParametersWithUniforms,depth=false)=>{
    s.uniforms.needles={value:bark}
    s.uniforms.breeze=clock
    s.uniforms.streetLight=light.uniforms.night
    s.vertexShader=`uniform float breeze;
      attribute vec4 stock;
      varying vec3 bud;
      ${s.vertexShader}`.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        bud=stock.xyz;
        if(bud.z>.5){
          vec2 offset=instanceMatrix[3].xz;
          float a=breeze*1.42+offset.x*.413+offset.y*.316;
          float k=transformed.y*transformed.y;
          float grow=sin(stock.w*1.73+offset.x*.345+offset.y*.121);
          transformed.xz*=1.+.24*grow;
          transformed.y+=grow*.032;
          transformed.xz+=k*vec2(.031*sin(a)+.023*sin(a*1.52+stock.w),.038*cos(a*1.531));
        }
      `)
    s.fragmentShader=`uniform sampler2D needles;
      uniform float streetLight;
      varying vec3 bud;
      ${s.fragmentShader}`.replace('#include <alphatest_fragment>',`
        if(bud.z>.5){
          vec4 spray=texture2D(needles,bud.xy);
          vec2 cell=bud.xy-.5;
          float edge=length(cell)*1.361;
          float barb=sin(bud.x*39.4+bud.y*15.16)*.087+sin(bud.y*59.1-bud.x*26.1)*.049;
          if(spray.a<max(.227,.32+.566*edge+barb-.179*(bud.z-1.)))discard;
          ${depth?'':'diffuseColor.rgb*=.105+1.37*spray.rgb;'}
        }${depth?'':'else diffuseColor.rgb=vec3(.178,.124,.088);'}
      `)
    if(!depth)s.fragmentShader=s.fragmentShader.replace('#include <opaque_fragment>',`
      if(bud.z>.5)outgoingLight+=diffuseColor.rgb*vec3(.279,.347,.13)*(1.-streetLight);
      #include <opaque_fragment>
    `).replace('#include <fog_fragment>',hazeOnPass('.103'))
  }
  const mat=new MeshLambertMaterial({side:DoubleSide,vertexColors:true})
  const depth=new MeshDepthMaterial({depthPacking:RGBADepthPacking,side:DoubleSide})
  mat.onBeforeCompile=s=>leaves(s)
  mat.customProgramCacheKey=()=> 'Atlanterhavsvegen · crown'
  depth.onBeforeCompile=s=>leaves(s,true)
  depth.customProgramCacheKey=()=> 'Atlanterhavsvegen · needle shadow'
  return {mat,depth,clock,dispose(){mat.dispose();depth.dispose();bark.dispose()}}
}

export function heathRows(data:ArrayBuffer){
  const [tag,...groups]=new Uint32Array(data,0,7)
  let start=28
  if(tag!==0x48543634||groups.reduce((a,b)=>a+b*10,28)!==data.byteLength)throw Error('Invalid heath archive')
  return groups.map(n=>{
    const part=new Int16Array(data,start,n*5)
    start+=n*10
    return part
  })
}

type Page={bounds:Box3;start:number;end:number;visible:boolean;size:number}
function organise(kind:number,rows:Int16Array){
  const groups=new Map<number,number[]>()
  const pitch=kind<3?39:kind===5?6:18
  for(let i=0;i<rows.length;i+=5){
    const key=(Math.floor(rows[i]/(8*pitch))*4096+Math.floor(rows[i+1]/(8*pitch)))*2+
      Number(rows[i+3]>[6.33,11,2.8,1.59,1,.42][kind]*256)
    let c=groups.get(key)
    if(!c)groups.set(key,c=[])
    c.push(i)
  }
  const count=rows.length/5
  const matrices=new Float32Array(count*16),colours=new Float32Array(count*3)
  const tint=new Color(),pose=new Matrix4(),p=new Vector3()
  const pages:Page[]=[]
  const tones=palettes[kind]
  let j=0
  for(const members of groups.values()){
    const start=j,box=new Box3()
    let size=0
    for(const i of members){
      const x=rows[i]/8,z=rows[i+1]/8,y=rows[i+2]/128
      const a=rows[i+3]/256,b=rows[i+4]/4096
      const u=random(i+4217),v=random(i+1751),w=random(i+8905)
      const tree=kind<3,sedge=kind===5
      const radius=tree?b:sedge?a*1.357:a
      const h=tree||sedge?a:a*(.313+.316*v)
      const depth=tree?radius*(.816+.27*w):sedge?a:radius*(.438+.342*w)
      const floor=y+(tree||sedge?0:h*(-.156+.32*u))
      size=Math.max(size,a)
      pose.makeRotationY(tree?v*6.283185:b).scale(p.set(radius,h,depth))
      pose.setPosition(x,floor,z)
      pose.toArray(matrices,16*j)
      box.expandByPoint(p.set(x-radius,floor-(tree?.12:1)*h,z-radius))
      box.expandByPoint(p.set(x+radius,floor+1.13*h,z+radius))
      tint.setHex(tones[Math.floor(u*tones.length)]).multiplyScalar(.789+.424*w)
      if(kind===4&&y<1.)tint.multiplyScalar(.49)
      tint.toArray(colours,3*j++)
    }
    pages.push({bounds:box,start,end:j,size,visible:false})
  }
  return {kind,matrices,colours,pages}
}

type Stand=ReturnType<typeof organise>
const reach=[670,906,244,351,145,36]
const nominal=[8.,12.,2.6,2.4,1.6,.5]
const names=['Rowan thickets','Spruce plantations','Juniper','Tidal outcrops','Riprap','Sea thrift']
function batch(root:Group,group:Stand,geo:BufferGeometry,material:Material,depth:Material){
  const {kind,pages,matrices,colours}=group
  const max=Math.min(matrices.length/16,[3840,4416,384,2832,1216,1358][kind])
  const mesh=new InstancedMesh(geo,material,max)
  mesh.name='Hustadvika · '+names[kind]
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.instanceColor=new InstancedBufferAttribute(new Float32Array(max*3),3).setUsage(DynamicDrawUsage)
  mesh.customDepthMaterial=depth
  mesh.castShadow=kind!==5
  mesh.receiveShadow=true
  mesh.frustumCulled=false
  mesh.count=0
  if(kind!==5)mesh.layers.enable(1)
  plant(mesh,kind<3?1.52:1.21,kind===5?.21:.54)
  root.add(mesh)
  const frustum=new Frustum(),point=new Vector3(),m=new Matrix4()
  function project(camera:Camera,high:boolean){
    const driving=camera.layers.isEnabled(0)
    const factor=driving?(high?1:kind===5?0:.47):.292
    const range=reach[kind]*factor
    m.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld)
    frustum.setFromProjectionMatrix(m)
    point.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(m.copy(mesh.matrixWorld).invert())
    let count=0,changed=false
    for(const c of pages){
      const d=c.bounds.distanceToPoint(point)
      const limit=range*Math.min(1,.27+.73*c.size/nominal[kind])
      const cast=driving&&high&&kind!==5&&d<48
      const on=(cast||(d<limit&&frustum.intersectsBox(c.bounds)))&&count+c.end-c.start<=max
      if(on!==c.visible){changed=true;c.visible=on}
      if(on)count+=c.end-c.start
    }
    if(!changed&&mesh.count===count)return
    mesh.count=count
    mesh.visible=!!count
    if(!count)return
    const dest=mesh.instanceMatrix.array,tint=mesh.instanceColor!.array
    let offset=0
    for(const c of pages)if(c.visible){
      dest.set(matrices.subarray(c.start*16,c.end*16),offset*16)
      tint.set(colours.subarray(c.start*3,c.end*3),offset*3)
      offset+=c.end-c.start
    }
    for(const attr of [mesh.instanceMatrix,mesh.instanceColor!]){
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,count*attr.itemSize)
      attr.needsUpdate=true
    }
  }
  return {project,dispose(){root.remove(mesh);mesh.dispose();geo.dispose()}}
}

export function heath(root:Group,light:Lighting,rows:Int16Array[]){
  const wood=groveMaterial(light),rocks=rockKit(false)
  rocks[1].dispose();rocks[3].dispose()
  const stone=new MeshLambertMaterial({vertexColors:true})
  stone.onBeforeCompile=s=>{
    s.vertexShader='varying vec3 stratum;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      stratum=position*vec3(12.,22.,13.);
    `)
    s.fragmentShader=('varying vec3 stratum;\n'+s.fragmentShader)
      .replace('#include <fog_fragment>',hazeOnPass('.121'))
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        float face=cos(dot(stratum,vec3(.51,1.56,.391))+1.23*sin(stratum.z));
        float tone=sin(stratum.x*8.29)*sin(stratum.y*7.1)*cos(stratum.z*13.6);
        diffuseColor.rgb*=vec3(.743,.894,1.089)*(.854+.178*face+.224*tone);
      `)
  }
  const rush=new MeshLambertMaterial({vertexColors:true,side:DoubleSide})
  const batches=rows.map((a,i)=>{
    const g=organise(i,a)
    if(i<3)return batch(root,g,canopy(i),wood.mat,wood.depth)
    if(i===5){
      const plants=grass(true)
      plants.setDrawRange(0,66*3)
      const colours=plants.getAttribute('color')
      for(let n=0;n<colours.count;n++)if(colours.getX(n)>2){
        colours.setXYZ(n,2.817,.966,4.76)
      }
      return batch(root,g,plants,rush,shadowFor(rush))
    }
    return batch(root,g,rocks[i===3?2:0],stone,shadowFor(stone))
  })
  return {
    prepareView(camera:Camera,high:boolean){for(const b of batches)b.project(camera,high)},
    step(dt:number){wood.clock.value+=dt},
    dispose(){
      for(const b of batches)b.dispose()
      wood.dispose();stone.dispose();rush.dispose()
    },
  }
}
