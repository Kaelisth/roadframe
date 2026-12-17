
import {
  Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshLambertMaterial,
  type Camera,type Group,
} from 'three'
import { Panels } from '../vehicle/panels'
import { Sections } from '../workers/sections'
import rows from '../data/atlas/habitat/walls.bin?url&inline'
import { plant } from './soilShade'
import { shadowFor } from './caster'
import { mountainHaze } from './aerial'

type Span={x:number;z:number;y:number;nx:number;nz:number;finish:number}
const key=(x:number,z:number)=>Math.floor(x/32)+Math.floor(z/32)*256

export function gardenCourses() {
  const bins=new Map<number,Span[]>()
  const input=new Sections(rows)
  while(!input.done) {
    const x=input.read()/16,z=input.read()/16,y=input.read()/128,angle=input.read()*.0001
    const k=key(x,z)
    let list=bins.get(k)
    if(!list)bins.set(k,list=[])
    list.push({x,y,z,nx:Math.sin(angle),nz:Math.cos(angle),finish:input.read()})
  }
  return bins
}

// Through-joints in the cedar slats and a recessed face between each pair
// of stone piers. The lower course doubles as a riser on uneven ground.
export function enclosure(open:boolean) {
  const p=new Panels()
  const shoe=0x494746,trim=0x474348
  p.box(0,.025,0,2.457,.553,.389,shoe)
  p.box(0,.417,0,2.421,.219,.405,0x867f78)
  for(let j=-2;j<=2;j++){
    p.box(j*.479,.169,.198,.461,.24,.027,[0x64615d,0x787069,0x706864,0x807f76,0x676563][j+2])
  }
  p.box(0,.534,0,2.47,.082,.468,0xada799)
  p.box(1.208,.568,0,.177,1.609,.314,open?0x44342a:0x6b6460)
  p.box(1.208,1.381,0,.225,.077,.359,trim)
  if(open) {
    for(const y of [.654,1.194])p.box(0,y,-.063,2.417,.077,.072,0x44322a)
    for(let j=-6;j<=6;j++)p.box(j*.171,.931,.025,.132,.737,.083,
      [0x7e5d3f,0x97714c,0x754f36,0x846044,0x93704b][(j+6)%5])
    p.box(0,1.301,0,2.419,.046,.192,0x40302a)
  } else {
    p.box(0,.913,0,2.382,.704,.261,0xe1d3b6)
    p.box(0,.66,.147,2.414,.038,.035,0x77634b)
    p.box(0,1.228,0,2.407,.051,.323,0x836852)
    p.box(0,1.298,0,2.494,.098,.419,0x333439)
  }
  return p.finish()
}

export function gardenWalls(parent:Group) {
  const bins=gardenCourses()
  const material=new MeshLambertMaterial({vertexColors:true})
  material.name='Lake · cedar screens and plaster walls'
  material.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',mountainHaze)}
  const depth=shadowFor(material)
  const panels=[true,false].map((open,i)=>{
    const mesh=new InstancedMesh(enclosure(open),material,i?96:135)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.instanceColor=new InstancedBufferAttribute(new Float32Array(mesh.count*3),3).setUsage(DynamicDrawUsage)
    mesh.frustumCulled=false
    mesh.name=open?'Lake · cedar screens':'Lake · plaster walls'
    mesh.receiveShadow=mesh.castShadow=true
    mesh.customDepthMaterial=depth
    mesh.count=0
    plant(mesh,1.22,148)
    parent.add(mesh)
    return mesh
  })
  const matrix=new Matrix4()
  const finish=[0xedeedf,0xc3c1c7,0xb2ac95,0xffe8db,0xfffffb,0xb9c5c4,0xe9dbc1].map(c=>new Color(c))
  let lastX=Infinity,lastZ=Infinity,high=true
  const nearest:{wall:Span;d:number}[]=[]
  return {
    quality(value:boolean){if(value!==high){high=value;lastX=Infinity}},
    prepareView(camera:Camera){
      if(!camera.layers.isEnabled(0)){
        for(const p of panels)p.visible=false
        return
      }
      const m=camera.matrixWorld.elements,k=parent.scale.x
      const x=(m[12]-parent.position.x)/k,z=(m[14]-parent.position.z)/k
      if((lastX-x)**2+(lastZ-z)**2<8){
        for(const p of panels)p.visible=p.count>0
        return
      }
      lastX=x;lastZ=z
      const r=high?114:65
      nearest.length=0
      for(let j=Math.floor((z-r)/32);j<=Math.floor((z+r)/32);j++){
        for(let i=Math.floor((x-r)/32);i<=Math.floor((x+r)/32);i++){
          const batch=bins.get(i+j*256)
          if(!batch)continue
          for(const wall of batch) {
            const d=(wall.x-x)**2+(wall.z-z)**2
            if(d<r*r)nearest.push({wall,d})
          }
        }
      }
      nearest.sort((a,b)=>a.d-b.d)
      for(const p of panels)p.count=0
      for(const {wall:w} of nearest){
        const mesh=panels[w.finish<4?0:1],i=mesh.count
        if(i>=mesh.instanceMatrix.count)continue
        const h=.832+.053*(w.finish%4)
        matrix.set(w.nz,0,w.nx,w.x,0,h,0,w.y,-w.nx,0,w.nz,w.z,0,0,0,1)
        mesh.setMatrixAt(i,matrix)
        mesh.setColorAt(i,finish[w.finish])
        mesh.count++
      }
      for(const mesh of panels){
        mesh.visible=mesh.count>0
        if(!mesh.visible)continue
        for(const a of [mesh.instanceMatrix,mesh.instanceColor!]){
          a.clearUpdateRanges();a.addUpdateRange(0,a.itemSize*mesh.count);a.needsUpdate=true
        }
      }
    },
    dispose(){for(const p of panels){p.removeFromParent();p.dispose();p.geometry.dispose()}material.dispose()},
  }
}
