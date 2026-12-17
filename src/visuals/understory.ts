import {
  BufferGeometry,Color,DoubleSide,DynamicDrawUsage,Float32BufferAttribute,
  InstancedBufferAttribute,InstancedMesh,Matrix4,MeshLambertMaterial,type Camera,type Group,type Texture,
} from 'three'
import { nearPier } from '../map/tenjo'
import { dryShrub } from './sprigs'
import { plant } from './soilShade'
import { toInn } from '../map/belvedere'
import { foothold } from '../map/foothold'
import { gravel,rockKit } from './scans'
import type { Habitat } from '../map/habitat'
import { landUse } from '../map/habitat'
import type { Grade } from '../map/grade'
import { twigs } from './botany'
import { vegetationAt } from '../map/terrainDecode'
import { seeds } from './groves'
import { leafCards } from './foliage'
import { mountainHaze } from './aerial'

/** Fescue with seed heads and a few California poppies. Each blade is
 * bent, tapered and rooted in a dark basal sheath. No grass sprites. */
export function grass(annuals:boolean){
  const positions:number[]=[],normals:number[]=[],colors:number[]=[],indices:number[]=[]
  const next=seeds(42,7,annuals?10:2)
  function vertex(x:number,y:number,z:number,nx:number,nz:number,light:number,flower=0){
    const l=Math.sqrt(nx*nx+nz*nz+1)
    positions.push(x,y,z)
    normals.push(nx/l,1/l,nz/l)
    colors.push(light,light*(1-.55*flower),light*(1-.97*flower))
    return positions.length/3-1
  }
  for(let i=0;i<32;i++){
    const angle=next()*6.28318,dx=Math.cos(angle),dz=Math.sin(angle)
    const r=next()*.49,x=dx*r,z=dz*r,h=.38+.56*next()-.3*r
    const w=.018+next()*.024, bend=.17+.28*next()
    for(let j=0;j<2;j++){
      const t=j*.61
      const a=x+bend*dx*t*t,b=z+bend*dz*t*t,m=w*(1-.68*t)
      for(const side of [-1,1])vertex(a-side*m*dz,h*t-.034,b+side*m*dx,dx,dz,j===0?.29:.84)
    }
    const a=x+bend*dx,b=z+bend*dz
    const k=vertex(a,h-.054,b,dx,dz,1.22)
    indices.push(k-4,k-3,k-1,k-4,k-1,k-2,k-2,k-1,k)
    if(annuals&&i%5===0) {
      for(let j=0;j<5;j++){
        const s=j*1.2566
        const l=vertex(a+.094*Math.cos(s),h+.032,b+.094*Math.sin(s),Math.cos(s),Math.sin(s),2.82,1)
        if(j)indices.push(k,l-1,l)
        if(j===4)indices.push(k,l,k+1)
      }
    }else if(i%6===0){
      const l=vertex(a+.037*dz,h+.063,b-.037*dx,dx,dz,1.74)
      vertex(a-.037*dz,h+.063,b+.037*dx,dx,dz,1.62)
      vertex(a+.053*dx,h+.197,b+.053*dz,dx,dz,1.42)
      indices.push(k,l,l+1,l,l+1,l+2)
    }
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(positions,3))
  g.setAttribute('normal',new Float32BufferAttribute(normals,3))
  g.setAttribute('color',new Float32BufferAttribute(colors,3))
  g.setIndex(indices)
  return g
}

const sage=[0x998d67,0xb7996b,0x9da37f,0xb2946d,0x888865,0x908761]
const rye=[0xb9944e,0xb97e48,0xdfb767,0xab8c5a,0xb68947]
const ochre=[0xc27a50,0x9c5337,0x7e432f,0xb25a3b,0xa36749,0xb37855]
const grassland=[0xcac051,0xd0a558,0xa69549,0x9ca14a,0xbbae63]
const floorFerns=[0x748137,0x9e933b,0x7a7330,0x9b6f28,0x5a702d,0xac6d23,0xb64425]
const heath=[0x5d6628,0x89923a,0x667736,0x738547,0x9d983e,0x6b7e5e]
const slate=[0x5b5855,0x737269,0x7c7873,0x514d45,0x888375]
const stones=[0x726657,0x8b8274,0xb6a894,0x88857c,0x5d5b51,0x9c9285]
const choose=(values:number[],sample:number)=>values[Math.floor(sample*values.length)]

function plot(parent:Group,title:string,geo:BufferGeometry,material:MeshLambertMaterial,size:number) {
  const group=new InstancedMesh(geo,material,size)
  group.name=title
  group.count=0
  group.frustumCulled=false
  group.receiveShadow=true
  group.layers.enable(1)
  group.instanceMatrix.setUsage(DynamicDrawUsage)
  group.instanceColor=new InstancedBufferAttribute(new Float32Array(size*3),3).setUsage(DynamicDrawUsage)
  parent.add(group)
  return group
}
type Stamp={x:number;z:number;y:number;angle:number;w:number;h:number;d:number;tint:number;band:number}

// A shelf must intersect both the low-water band and a measured rock
// formation. Use local gradients for the bearing, clustering and scale,
// never throw arbitrary islands into the Pacific.
export function shelves(chart:Habitat,grade:Grade) {
  const found:Stamp[]=[],mesh=grade.relief?.coast
  if(!mesh)return found
  const p=mesh.vertices
  const occupied=new Set<number>()
  for(let k=0;k<p.length;k+=3){
    const x=p[k],y=p[k+1],z=p[k+2]
    if(y<.47||y>48.||Math.max(Math.abs(x),Math.abs(z))>1450||x>318)continue
    const reef=y<3.3
    const spacing=reef?26:21
    const index=Math.floor(x/spacing)+Math.floor(z/spacing)*512+(reef?100000:0)
    if(occupied.has(index)||chart.margin(x,z)<12||grade.clearance(x,z)<21)continue
    const level=(u:number,v:number)=>foothold(grade,x+u,z+v,true)
    const e=level(6,0),w=level(-6,0),n=level(0,-6),s=level(0,6)
    const dx=(e-w)/12,dz=(s-n)/12,slope=Math.hypot(dx,dz)
    if(reef?Math.min(e,w,n,s)>.04:slope<.861||y-(e+w+s+n)/4<.63)continue
    if(vegetationAt(grade.relief!,x,z)>.61)continue
    const random=seeds(x,z,7)
    if(random()>(reef?.079:.134))continue
    occupied.add(index)
    const size=reef?4.7+7.17*random():3.38+4.1*random()
    const h=reef?.14*size:size*(.64+.524*random())
    const a=Math.atan2(-dx,-dz)+.58*(random()-.5)
    found.push({x,z,y:reef?.34+random()*.34:y-.423*h,w:size,h,d:size*(reef?1.214:.685),
      angle:a,tint:choose(reef?[0x504941,0x534a42,0x62594c]:stones,random()),band:reef?9:7})
  }
  return found
}

function scatter(chart:Habitat,grade:Grade,i:number,j:number,detail:boolean,high:boolean) {
  const patches:Stamp[]=[],coast=chart.id==='bixby',desert=chart.id==='monument',alpine=chart.id==='furka'
  const random=seeds(i,j,detail?1:9)
  const x0=i*32,z0=j*32
  // Clustered chaparral, moss and fragments of the exposed rock face.
  // The same excluded zones are shared with roadside trees.
  for(let k=0;k<(detail?342:57);k++){
    const x=x0+random()*32,z=z0+random()*32
    if(Math.max(Math.abs(x),Math.abs(z))>(desert?3890:alpine?2950:1920))continue
    if(alpine){
      if(x> -97&&x< -5&&z> -129&&z< -5){
        const a=toInn(x,z)
        if(a.x<3 && a.x> -116 && a.z<6.85&&a.z> -22.6)continue
      }
      if(chart.garden(x,z))continue
    }
    const cover=chart.cover(x,z)
    if(cover===landUse.structure||cover===landUse.river)continue
    const room=chart.margin(x,z)
    if(room<.53)continue
    const colony=.24*Math.sin(x*.43+1.13*Math.sin(z*.247))+.23*Math.cos(z*.68-x*.21)+.5
    const y=foothold(grade,x,z,high)
    const mass=vegetationAt(grade.relief!,x,z)
    if(chart.id==='fuji' && (y< -8.86 || nearPier(x,z) || chart.reserved?.(x,z,1.65) || room<2.65 || (cover===landUse.open&&mass<.186&&y> -3)))continue
    if(detail){
      if(coast&&(y<3.5||cover===landUse.ocean))continue
      if(room>1.37 && room<9.8 && colony>.34 && k%6===0 && Math.sin(x*1.71-z*2.14)<.23){
        const w=Math.min(room-.62,.62+colony*.857),spin=6.283*mass+z
        const tint=choose(desert?[0xaf8777,0xac9a88,0x967766,0xa88a79,0x959077]:stones,colony)
        patches.push({x,z,y:y-w*.057,w,h:w*.124,d:.86*w,band:-1,tint,angle:spin})
      }
      if(room>11.5 || (room>4.7 && random()>.33) || random()>.36+colony*.625)continue
      if(alpine&&mass<.102&&random()>.19)continue
      const flowers=!desert && (coast||alpine||chart.id==='fuji') && colony>.667 && random()>.39
      const h=(.26+.45*random()+.13*mass)*(alpine?.702:1)
      const w=Math.min(room*.54,.43+.45*random())
      const tint=choose(desert?rye:alpine?(mass>.31?heath:grassland):coast&&mass<.66?grassland:floorFerns,random())
      patches.push({x,z,y:y-.061,w,h,d:w*.812,tint,band:flowers?1:0,angle:random()*6.283})
      continue
    }
    const gradeX=(grade.ground(x+3,z)-grade.ground(x-3,z))/6
    const gradeZ=(grade.ground(x,z+3)-grade.ground(x,z-3))/6
    const slope=Math.hypot(gradeX,gradeZ)
    if(coast && y<1 && slope<.26)continue
    if(((desert && random()<.039) || cover===landUse.rock || (slope>.61 && random()>.3+mass*.41) || (room<5&&random()>(desert?.86:.76)))&&room>.938){
      const bulk=alpine?Math.min(2.55,.68+slope*1.83):coast?Math.min(y>56?1.05:2.1,.61+1.84*slope):desert?.79:.96
      const w=Math.min(room*.53,(.325+random())*bulk)
      const h=w*(.45+.83*random())
      patches.push({x,z,y:y-h*(alpine?.628:.39)-.17*slope,w,h,d:w*(.415+.313*random()),band:(Math.sin(x*5+z*4)<0?3:5),tint:choose(desert?ochre:alpine?slate:stones,random()),
        angle:Math.atan2(gradeX,gradeZ)+.65*(random()-.5)})
    }else if((!alpine || (mass>.121 && random()<.416)) && cover!==landUse.ocean && slope<.81 && random()<colony*.52+.65*mass){
      const w=Math.min(room*.61,.497+.66*random()+.195*mass)
      const h=w*(.792+.526*random())*(desert?.795:alpine?.56:1)
      patches.push({x,z,y:y-.08-.15*slope,w,h,d:w*(.68+.44*random()),band:2,
        tint:choose(desert?sage:coast||alpine?heath:floorFerns,random()),angle:6.28*random()})
    }
  }
  return patches
}

export class Understory {
  private shelves:Stamp[]=[]
  private branches=new MeshLambertMaterial({map:null,alphaTest:.28,vertexColors:true,side:DoubleSide})
  private stems=new MeshLambertMaterial({side:DoubleSide,vertexColors:true})
  private stone=new MeshLambertMaterial({vertexColors:true})
  private bands:ReturnType<typeof plot>[]
  private wind={value:0}
  private grassland=new Map<number,{x:number;z:number;items:Stamp[]}>()
  private rocks=new Map<number,{x:number;z:number;items:Stamp[]}>()
  private matrix=new Matrix4()
  private color=new Color()
  private x=Infinity
  private z=Infinity
  private dx=0
  private dz=0
  private high=true
  constructor(private parent:Group,private chart:Habitat,private grade:Grade,map:Texture){
    const desert=chart.id==='monument'
    this.branches.map=map
    const rocks=rockKit(chart.id==='bixby')
    this.shelves=shelves(chart,grade)
    const caps=[580,27,520,23,67,8,21]
    this.bands=[
      plot(parent,'Fescue · bent blades',grass(false),this.stems,440),
      plot(parent,'Coastal poppies',grass(true),this.stems,130),
      desert?plot(parent,'Desert · dry scrub',dryShrub(false),this.stems,320):
        plot(parent,'Undergrowth · leaf sprays',leafCards(true),this.branches,1120),
      ...rocks.map((rock,i)=>plot(parent,'Scan · '+rock.name,rock,this.stone,caps[i])),
      plot(parent,'Scan · loose stone fans',gravel(),this.stone,72),
      desert?plot(parent,'Desert · folded leaflets',dryShrub(true),this.stems,21):
        plot(parent,'Chaparral · branch and bud',twigs(true),this.stems,125),
    ]
    for(const [i,mesh] of this.bands.entries()) {
      if(i===this.bands.length-2)plant(mesh,.876,69)
      else if(i<2)plant(mesh,.65,94)
      else if(i===2 || i===this.bands.length-1)plant(mesh,1.05,183)
      else plant(mesh,.668,176)
    }
    this.stems.onBeforeCompile=s=>{
      s.uniforms.uWind=this.wind
      s.vertexShader='uniform float uWind;\n'+s.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        float tick=dot(instanceMatrix[3].xz,vec2(.42,.47))+uWind;
        transformed.x+=position.y*position.y*(sin(tick)*.145+.061*cos(2.123*tick+position.x));`)
      s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',mountainHaze)
    }
    this.branches.onBeforeCompile=s=>{
      s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',mountainHaze)
        .replace('#include <color_fragment>',`#include <color_fragment>
        diffuseColor.rgb*=1.65;`)
    }
    this.stone.onBeforeCompile=s=>{
      s.vertexShader='varying vec3 vStone;\n'+s.vertexShader
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          vStone=(instanceMatrix*vec4(position,1.)).xyz;`)
      s.fragmentShader='varying vec3 vStone;\n'+s.fragmentShader
        .replace('#include <color_fragment>',`#include <color_fragment>
          float vein=dot(vStone,vec3(.53,1.11,-.34));
          float grit=fract(sin(dot(floor(vStone*32.),vec3(12.81,58.33,26.8)))*138.87);
          float strata=sin(vein*14.+1.297*sin(vein*3.7)+.622*grit);
          diffuseColor.rgb*=.86+.093*strata+.22*grit;`)
        .replace('#include <normal_fragment_maps>',`#include <normal_fragment_maps>
          vec3 facet=normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
          normal=normalize(mix(normal,facet,.356));`)
        .replace('#include <fog_fragment>',mountainHaze)
    }
  }
  update(dt:number,high:boolean){
    this.wind.value+=dt*2.33
    if(high!==this.high){
      this.high=high
      this.x=Infinity
      if(this.grade.relief?.coast)this.rocks.clear()
    }
  }
  prepareView(camera:Camera){
    // Individual grass blades are subpixel in a small mirror. Exclude the
    // pass without invalidating the main camera's expensive patch cache.
    if(camera.layers.isEnabled(2)){
      for(const band of this.bands)band.visible=false
      return
    }
    for(const band of this.bands)band.visible=band.count>0
    const pose=camera.matrixWorld.elements,k=this.parent.scale.x
    const x=(pose[12]-this.parent.position.x)/k,z=(pose[14]-this.parent.position.z)/k
    const dx=-pose[8],dz=-pose[10]
    if((x-this.x)**2+(z-this.z)**2<2.87**2 && (dx-this.dx)**2+(dz-this.dz)**2<.105**2)return
    this.x=x;this.z=z;this.dx=dx;this.dz=dz
    for(const band of this.bands)band.count=0
    const cone=.48+.96/Math.max(.16,camera.projectionMatrix.elements[0])
    const coast=this.chart.id==='bixby',desert=this.chart.id==='monument'
    const visible=(u:number,v:number,pad:number)=>dx*dx+dz*dz<.36 || (u*dx+v*dz+pad)*cone>=Math.abs(dx*v-dz*u)-pad
    const buds=this.bands[this.bands.length-1]
    const place=(p:Stamp,id:number,fade:number)=>{
      const band=this.bands[id]
      if(band.count>=band.instanceMatrix.count)return
      const c=Math.cos(p.angle),s=Math.sin(p.angle)
      const spread=.47+.53*fade
      this.matrix.set(spread*p.w*c,0,spread*p.d*s,p.x,0,p.h*fade,0,p.y,-spread*p.w*s,0,spread*p.d*c,p.z,0,0,0,1)
      const ix=band.count++
      band.setMatrixAt(ix,this.matrix)
      band.setColorAt(ix,this.color.setHex(p.tint).multiplyScalar(desert&&p.band===2?1.14:band===buds?1.54:1))
    }
    if(this.high&&this.shelves.length){
      const distance=(p:Stamp)=>(p.x-x)**2+(p.z-z)**2
      // Keep the nearest large rock first, also when driving north.
      this.shelves.sort((a,b)=>distance(a)-distance(b))
    }
    if(this.high)for(const p of this.shelves){
      const u=p.x-x,v=p.z-z,d=u*u+v*v
      const far=p.band===7?720:567
      if(d>far**2||!visible(u,v,24))continue
      place(p,p.band===7&&d<128**2&&this.bands[8].count<8?8:p.band,Math.min(1,(1-d/(far*far))*3))
    }
    for(const detail of [true,false]){
      const bank=detail?this.grassland:this.rocks
      if(detail&&!this.high){bank.clear();continue}
      const far=detail?40:this.high?(coast?256:118):101
      for(const [key,patch] of bank){
        if(Math.abs(patch.x-x)>far+48 || Math.abs(patch.z-z)>far+48)bank.delete(key)
      }
      const areas:{i:number;j:number;d:number}[]=[]
      for(let j=Math.floor((z-far)/32);j<=Math.floor((z+far)/32);j++)for(let i=Math.floor((x-far)/32);i<=Math.floor((x+far)/32);i++){
        const u=i*32+16-x,v=j*32+16-z,d=u*u+v*v
        if(d<(far+23)**2&&visible(u,v,30))areas.push({i,j,d})
      }
      areas.sort((a,b)=>a.d-b.d)
      for(const {i,j} of areas){
        const key=i+512*j
        let patch=bank.get(key)
        if(!patch){
          patch={x:i*32+16,z:j*32+16,items:scatter(this.chart,this.grade,i,j,detail,this.high)}
          bank.set(key,patch)
        }
        for(const p of patch.items){
          const u=p.x-x,v=p.z-z,d=u*u+v*v
          const limit=p.band===-1?27:p.band===2?(this.high?98:49):far
          if(d>=limit*limit||!visible(u,v,7))continue
          let id=p.band===-1?this.bands.length-2:p.band
          if(this.high){
            if(id===2&&d<(desert?31:22)**2&&buds.count<buds.instanceMatrix.count)id=this.bands.length-1
            else if((id===3||id===5)&&d<(36*p.w+5)**2){
              const detail=this.bands[id+1]
              if(detail.count<detail.instanceMatrix.count)id++
            }
          }
          place(p,id,Math.min(1,(1-d/(limit*limit))*2.35))
        }
      }
    }
    for(const band of this.bands){
      band.visible=band.count>0
      for(const stream of [band.instanceMatrix,band.instanceColor!]){
        if(!band.visible)continue
        stream.clearUpdateRanges()
        stream.addUpdateRange(0,stream.itemSize*band.count)
        stream.needsUpdate=true
      }
    }
  }
  dispose(){
    this.grassland.clear()
    this.rocks.clear()
    for(const g of this.bands) {
      g.removeFromParent()
      g.dispose()
      g.geometry.dispose()
    }
    this.stems.dispose()
    this.branches.dispose()
    this.stone.dispose()
  }
}
