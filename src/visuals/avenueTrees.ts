import {
  Color, DoubleSide, Matrix4,
  MeshDepthMaterial, MeshLambertMaterial, RGBADepthPacking,
  type Camera,type Group,
} from 'three'
import { Grade } from '../map/grade'
import { LocalFrame } from '../core/geo'
import { precincts } from '../map/woodland'
import type { TreeChart } from '../map/woodland'
import { Sections } from '../workers/sections'
import { leafTexture } from './foliage'
import { swath, trainCrown, treeFinish } from './arbor'
import sf from '../data/atlas/canopy/san-francisco.bin?url&inline'
import arc from '../data/atlas/canopy/paris.bin?url&inline'
import seine from '../data/atlas/canopy/eiffel.bin?url&inline'

const files={'san-francisco':sf,paris:arc,eiffel:seine}
const palettes=[0x719447,0x8ead52,0x638843,0x426749,0x80a054,0x95b440,0x52874d]
const spreads=[.342,.405,.409,.266,.377,.308,.329]
/** Parse only the current precinct. No scene nodes, per-tree matrices or
 * copies of unused inventory files in GPU memory. */
type Inventory={data:string;lon:number;lat:number;distant?:boolean}
export function inventory(id:TreeChart|Inventory){
  const source=typeof id==='string'?precincts.find(p=>p.id===id)!.site:id
  const grade=Grade.at(new LocalFrame(source.lon,source.lat))
  const data=new Sections(typeof id==='string'?files[id]:id.data)
  const trees=[]
  while(!data.done) {
    const x=data.read()*.1,z=data.read()*.1,height=data.read()*.1,d=data.read()*.001,species=data.read()
    const phase=(x*5.73+z*10.2)%Math.PI*2
    const s=Math.sin(phase+height)
    const r=Math.min(7.6,Math.max(1.53,height*spreads[species]*(1+.123*s)))
    const leaf=new Color(palettes[species]).offsetHSL(.028*s,.082*Math.sin(z*1.32),.057*Math.cos(x))
    trees.push({x,z,height,d,species,r,phase,leaf,ground:grade?.elevation(x,z)??0})
  }
  return trees
}

export class AvenueTrees {
  readonly trees:ReturnType<typeof inventory>
  private readonly wind={value:0}
  private readonly bark=treeFinish()
  private readonly map=leafTexture()
  private readonly material=new MeshLambertMaterial({map:this.map,vertexColors:true,side:DoubleSide,alphaTest:.315})
  private readonly depth=new MeshDepthMaterial({map:this.map,alphaTest:.315,side:DoubleSide,depthPacking:RGBADepthPacking})
  private readonly bands:ReturnType<typeof swath>[]
  private readonly matrix=new Matrix4()
  private x=Infinity
  private z=Infinity
  private high=true
  private distant:boolean
  constructor(private parent:Group,id:TreeChart|Inventory|ReturnType<typeof inventory>) {
    this.distant=typeof id!=='string'&&!Array.isArray(id)&&!!id.distant
    this.trees=Array.isArray(id)?id:inventory(id)
    this.material.name='Plane, lime and cherry · measured canopy'
    this.material.onBeforeCompile=shader=>{
      trainCrown(shader,this.wind,this.bark)
      if(this.distant)shader.fragmentShader=shader.fragmentShader.replace('#include <fog_fragment>',`
        #ifdef USE_FOG
          float distanceToTree=length(vViewPosition);
          float band=1.-exp(-.163*pow(fogDensity*distanceToTree,2.));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,band);
        #endif`)
    }
    this.material.customProgramCacheKey=()=>this.distant?'river-woods':'street-woods'
    this.depth.onBeforeCompile=shader=>trainCrown(shader,this.wind)
    this.bands=([0,1,2,3] as const).map(k=>swath(parent,this.material,this.depth,k,k===3?26:this.trees.length))
  }
  update(dt:number,high:boolean) {
    this.bark.enable(high)
    this.wind.value+=dt*1.4
    if(this.high!==high) {this.high=high;this.x=Infinity}
  }
  prepareView(camera:Camera) {
    // A mirror has the same horizontal eye as the main view. Keep the
    // neighbourhood omnidirectional so near trees can cast offscreen shadows.
    const p=camera.matrixWorld.elements
    const x=(p[12]-this.parent.position.x)/this.parent.scale.x
    const z=(p[14]-this.parent.position.z)/this.parent.scale.z
    if((x-this.x)**2+(z-this.z)**2<4)return
    this.x=x;this.z=z
    for(const band of this.bands)band.mesh.count=0
    const middle=(this.high?170:64)**2,limit=this.distant?(this.high?723:510)**2:(this.high?397:268)**2
    for(const tree of this.trees) {
      const dx=tree.x-x,dz=tree.z-z,range=dx*dx+dz*dz
      if(range>=limit)continue
      const level=range<56**2&&this.high?0:range<middle?1:2
      const {mesh,growth}=this.bands[level]
      const i=mesh.count++
      this.matrix.makeRotationY(tree.phase).setPosition(tree.x,tree.ground-.083,tree.z)
      mesh.setMatrixAt(i,this.matrix)
      mesh.setColorAt(i,tree.leaf)
      growth.setXYZW(i,tree.r,tree.height,tree.d,tree.species)
      if(level===0&&range<=21**2){
        const b=this.bands[3],j=b.mesh.count
        if(j>=b.growth.count)continue
        b.mesh.setMatrixAt(j,this.matrix)
        b.mesh.setColorAt(j,tree.leaf)
        b.growth.setXYZW(j,tree.r,tree.height,tree.d,tree.species)
        b.mesh.count++
      }
    }
    for(const {mesh,growth} of this.bands){
      mesh.visible=mesh.count>0
      if(!mesh.visible)continue
      for(const b of [mesh.instanceMatrix,mesh.instanceColor!,growth]){
        b.clearUpdateRanges()
        b.addUpdateRange(0,b.itemSize*mesh.count)
        b.needsUpdate=true
      }
    }
  }
  dispose(){
    for(const {mesh} of this.bands){
      mesh.removeFromParent()
      mesh.dispose()
      mesh.geometry.dispose()
    }
    this.depth.dispose()
    this.material.dispose()
    this.bark.dispose()
    this.map.dispose()
  }
}
