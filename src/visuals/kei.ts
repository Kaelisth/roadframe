import {
  Float32BufferAttribute, Color, CylinderGeometry, DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh,
  Matrix4, MeshStandardMaterial, ShaderChunk, type Camera, type BufferGeometry,
} from 'three'
import { Panels } from '../vehicle/panels'
import { type Bay, type Forecourts } from '../map/forecourts'
import { shadowFor } from './caster'
import { mountainHaze } from './aerial'
import { plant } from './soilShade'

const enamel=0x00ff81,glass=0x293646,edge=0x1c2026,rubber=0x16161b,chrome=0x9ba8ae
const lens=0xf1f5e9,brake=0x9d1826,yellow=0xf6cc46,iron=0x34363c
const paint=[0xd5d4d1,0x86949f,0xedece3,0xe9e5d8,0x356180,0x36414b,0x404449,0xc7c9cb,0x899573,0xa53135]

/** Upright Japanese microvan and a cab-over light truck, both <3.4 m long.
 * All glazing, steel stampings, wheel faces and lamps share the paint pass. */
export function keiGeometry(truck:boolean){
  const b=new Panels()
  b.box(0,.411,0,1.379,.228,3.251,iron)
  b.box(0,.684,-.796,1.476,.547,1.748,enamel,.083)
  b.box(0,.644,.841,1.45,.445,1.677,enamel)
  b.box(0,.955,-1.344,1.45,.139,.638,enamel,.061)
  b.box(0,.594,-1.673,1.295,.266,.048,edge)
  b.box(0,.424,-1.668,1.469,.152,.082,iron)
  b.box(0,.449,1.664,1.462,.206,.054,iron)
  for(let i=0;i<=3;i++)b.box(0,.562+i*.072,-1.706,1.27,.019,.028,chrome)
  for(const s of [-1,1]){
    b.box(.524*s,.838,-1.667,.304,.253,.07,chrome)
    b.box(.51*s,.86,-1.709,.251,.161,.031,lens)
    b.box(.669*s,.84,-1.694,.064,.204,.027,0xe4932b)
    b.box(0,.554,s*1.732,.346,.172,.027,yellow)
    // Roof drip rails, mirrors on stalks, weather strip, door handles.
    b.box(.782*s,1.158,-1.168,.186,.055,.054,edge)
    b.box(.864*s,1.222,-1.181,.119,.172,.156,edge)
    b.box(.865*s,1.234,-1.095,.092,.124,.017,chrome)
    b.box(.743*s,.903,-.259,.024,.069,.167,edge)
    b.box(.744*s,.767,-.101,.015,.683,.014,iron)
    b.box(.741*s,.402,.045,.029,.114,1.96,iron)
    for(const d of [-1,1]){
      const z=d*1.081
      const disc=(x:number,r:number,w:number,tint:number)=>{
        b.add(new CylinderGeometry(r,r,w,12,1,false).rotateZ(1.571).translate(x*s,.289,z),tint)
      }
      disc(.654,.294,.193,rubber)
      disc(.753,.183,.023,chrome)
      disc(.769,.105,.021,iron)
      disc(.781,.059,.021,chrome)
      b.box(.685*s,.243,z+.283,.151,.21,.051,edge)
    }
  }
  const roof=truck?.043:1.634
  const length=roof+1.334,cz=.5*(roof-1.334)
  b.box(0,1.341,cz,1.384,.841,length,glass)
  b.box(0,1.747,cz,1.413,.143,length+.131,enamel,.062)
  b.box(0,.969,cz,1.463,.139,length+.073,enamel)
  for(const s of [-1,1]){
    // Close the triangular gap in the cab between the A-pillar and the
    // sliding window. In the van variant the rear glass is divided as well.
    b.grid(1,1,(u,v)=>[s*(.692-.013*v*(1-u)),1.019+.681*v,
      -1.577+.234*v+u*(.258-.234*v)],glass,s>0)
    b.bar([s*.688,.986,-1.579],[s*.658,1.736,-1.319],.095,.103,enamel)
    b.bar([s*.714,1.026,-1.469],[s*.714,1.024,roof],.066,.051,rubber)
    b.box(s*.69,1.405,-.053,.097,.752,.117,enamel)
    b.box(s*.694,1.417,roof,.076,.722,.108,enamel)
    b.box(s*.697,1.715,cz,.079,.076,length+.101,enamel)
    if(truck){
      b.box(s*.712,.934,.886,.047,.343,1.516,enamel)
      b.box(s*.714,1.111,.891,.061,.061,1.557,chrome)
      b.box(s*.601,.551,1.691,.228,.107,.029,brake)
      if(s===1)b.box(0,.931,1.643,1.39,.348,.082,enamel)
      b.box(.687*s,1.327,.122,.063,1.021,.057,chrome)
      b.box(.365*s,1.134,.709,.644,.681,.888,s>0?0x667768:0x856646)
      b.box(.343*s,1.484,.704,.07,.021,.892,0x393d38)
    }else{
      b.box(.699*s,1.336,.916,.044,.697,.073,edge)
      b.box(.74*s,.891,.196,.032,.065,.168,chrome)
      b.box(.662*s,1.127,1.665,.105,.956,.09,brake)
      b.box(.662*s,1.155,1.686,.118,.083,.083,lens)
      b.box(.548*s,1.832,.176,.043,.052,1.991,iron)
    }
  }
  b.grid(1,1,(u,v)=>[(2*u-1)*(.687-v*.042),1.026+.674*v,-1.573+.234*v],glass,true)
  for(const s of [-1,1]){
    b.bar([s*.159,1.066,-1.575],[s*.552,1.064,-1.58],.021,.021,edge)
    b.bar([s*.302,1.012,-1.62],[s*.41,1.066,-1.578],.016,.021,iron)
  }
  b.box(0,.783,1.684,.49,.067,.04,chrome)
  return b.finish()
}

function bayGeometry(){
  const b=new Panels()
  b.box(0,-.101,0,2.578,.202,4.76,0x6e6b65)
  for(const s of [-1,1]){
    b.box(1.256*s,.01,0,.062,.02,4.578,0xe8e4d7)
    b.box(1.038*s,.01,-2.305,.497,.024,.08,0xe8e4d7)
    b.box(.607*s,.081,1.569,.63,.161,.181,0x9f9d94)
    b.box(.607*s,.101,1.469,.234,.058,.028,0xd9aa46)
  }
  return b.finish()
}

function tint(g:BufferGeometry) {
  const c=g.getAttribute('color'),mask=new Float32Array(c.count),col=new Color()
  for(let i=0;i<c.count;i++) {
    const n=col.fromBufferAttribute(c,i).getHex()
    if(n===enamel){mask[i]=1;c.setXYZ(i,1,1,1)}
    if(n===chrome)mask[i]=2
    if(n===glass)mask[i]=3
  }
  return g.setAttribute('finishCode',new Float32BufferAttribute(mask,1))
}

export function parked(parent:Group,lots:Forecourts) {
  const material=new MeshStandardMaterial({vertexColors:true})
  material.name='Light commercial fleet · lacquer, glass and alloy'
  material.onBeforeCompile=s=>{
    s.vertexShader='attribute float finishCode; flat varying float vCode;\n'+s.vertexShader
      .replace('#include <color_vertex>',ShaderChunk.color_vertex.replace('vColor.xyz *= instanceColor.xyz;',
        'vCode=finishCode; if(finishCode==1.)vColor.xyz *= instanceColor.xyz;'))
    s.fragmentShader='flat varying float vCode;\n'+s.fragmentShader
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=vCode==3.?.103:vCode==0.?.792:.331;')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=vCode==2.?.847:vCode==0.?.032:.417;')
      .replace('#include <fog_fragment>',mountainHaze)
  }
  const depth=shadowFor(material)
  const groups=[bayGeometry(),keiGeometry(false),keiGeometry(true)].map((g,i)=>{
    const mesh=new InstancedMesh(tint(g),material,i===0?214:54)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.instanceColor=new InstancedBufferAttribute(new Float32Array(mesh.count*3),3).setUsage(DynamicDrawUsage)
    mesh.receiveShadow=true
    mesh.castShadow=i>0
    mesh.customDepthMaterial=depth
    mesh.frustumCulled=false
    mesh.name=['Lake · parking bays','Lake · kei vans','Lake · light trucks'][i]
    mesh.count=0
    if(i!==0)plant(mesh,1.169,149)
    parent.add(mesh)
    return mesh
  })
  const paintwork=paint.map(hex=>new Color(hex)),pavement=new Color()
  const matrix=new Matrix4()
  const proximity:{bay:Bay;d:number}[]=[]
  let lastX=Infinity,lastZ=Infinity,lastA=0,lastB=0,lastLens=0
  let high=true
  const draw=(bay:Bay,i:number)=>{
    const mesh=groups[i],index=mesh.count
    if(index>=mesh.instanceMatrix.count)return
    const {x,y,z,nx,nz,grade,cross,paint}=bay
    const s=i!==0&&paint%4===0?-1:1
    matrix.set(nz*s,0,nx*s,x,cross*s,1,grade*s,y,-nx*s,0,nz*s,z,0,0,0,1)
    mesh.setMatrixAt(index,matrix)
    mesh.setColorAt(index,i===0?pavement:paintwork[paint])
    mesh.count++
  }
  return {
    quality(value:boolean){if(value!==high){high=value;lastX=Infinity}},
    prepareView(camera:Camera){
      const main=camera.layers.isEnabled(0)
      if(!main){
        for(const mesh of groups)mesh.visible=false
        return
      }
      const e=camera.matrixWorld.elements,k=parent.scale.x,px=(e[12]-parent.position.x)/k,pz=(e[14]-parent.position.z)/k
      const ax=-e[8],az=-e[10],lens=camera.projectionMatrix.elements[0]
      if((lastX-px)**2+(lastZ-pz)**2<4&&(lastA-ax)**2+(lastB-az)**2<.048**2&&Math.abs(lastLens-lens)<.089){
        for(const mesh of groups)mesh.visible=mesh.count>0
        return
      }
      lastX=px;lastZ=pz;lastA=ax;lastB=az;lastLens=lens
      const range=high?154:82
      for(const group of groups)group.count=0
      proximity.length=0
      const cone=1/Math.max(lens,.1)+.26
      for(const bay of lots.spaces){
        const u=bay.x-px,v=bay.z-pz,d=u*u+v*v
        if(d>range*range || ax*ax+az*az>.37&&d>24**2&&Math.abs(ax*v-az*u)>(u*ax+v*az+16)*cone+13)continue
        proximity.push({bay,d})
      }
      proximity.sort((a,b)=>a.d-b.d)
      for(const {bay,d} of proximity) {
        draw(bay,0)
        if(bay.kind&&d<(high?114:61)**2)draw(bay,bay.kind)
      }
      for(const mesh of groups){
        mesh.visible=mesh.count>0
        if(!mesh.visible)continue
        for(const a of [mesh.instanceMatrix,mesh.instanceColor!]){
          a.clearUpdateRanges();a.addUpdateRange(0,a.itemSize*mesh.count);a.needsUpdate=true
        }
      }
    },
    dispose(){for(const group of groups){group.removeFromParent();group.dispose();group.geometry.dispose()}material.dispose()},
  }
}
