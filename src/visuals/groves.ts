import {
  Color, DoubleSide, Matrix4, MeshDepthMaterial, MeshLambertMaterial, RGBADepthPacking,
  type Camera, type Group,
} from 'three'
import type { Grade } from '../map/grade'
import { landUse, type Habitat } from '../map/habitat'
import { swath, trainCrown } from './arbor'
import { leafTexture } from './foliage'
import { mountainHaze } from './aerial'

/** Coordinate-based hash. Entering a grove from the opposite side, or
 * coming back after releasing a patch, reproduces the same individual. */
export function seeds(i:number,j:number,salt=0) {
  let n=Math.imul(i,1597334677)^Math.imul(j,3812015801)^Math.imul(salt+173,2798796415)
  return ()=>{
    n=(n+0x6D2B79F5)|0
    let t=Math.imul(n^(n>>>15),n|1)
    t^=t+Math.imul(t^(t>>>7),t|61)
    return ((t^(t>>>14))>>>0)/4294967296
  }
}
const trees=[0xcb8b3b,0xda5a35,0xe8c049,0xedbd54,0xae5536,0xbf8931,0x9da83e,0xbf5b2e]
const cedar=[0x5b8555,0x587049,0x508064,0x658548,0x657542]
const cypress=[0x6c8543,0x526736,0x4b6b3a,0x536132,0x667a44,0x526943]
const size=60, spacing=5
export type TreeSeed={
  x:number;z:number;ground:number;height:number;r:number;girth:number;phase:number;genus:number;leaf:Color
}
export function stand(sheet:Habitat,grade:Grade,cx:number,cz:number) {
  const coast=sheet.id==='bixby'
  const out:TreeSeed[]=[]
  for(let j=0;j<size/spacing;j++)for(let i=0;i<size/spacing;i++){
    const a=cx*size+i*spacing,b=cz*size+j*spacing
    const random=seeds(a,b)
    const x=a+(.11+.78*random())*spacing,z=b+(.11+.78*random())*spacing
    if(Math.max(Math.abs(x),Math.abs(z))>1960)continue
    const use=sheet.cover(x,z)
    if(use!==landUse.wood && use!==landUse.open)continue
    const pocket=Math.sin(x*.091+2*Math.cos(z*.08))*.3+Math.sin(x*.066+z*.037)*.36+.5
    if(use===landUse.open && (!coast||pocket+random()*.41<1.195))continue
    if(random()>(coast?.57:.645)+.28*pocket)continue
    const room=sheet.margin(x,z)
    if(room<1.82)continue
    const ground=grade.ground(x,z)
    if(coast && (ground<5.5 || (use===landUse.open && ground>58)))continue
    const incline=Math.hypot(grade.rise(x,z,1,0,4),grade.rise(x,z,0,1,4))
    if(incline>1.43||(use===landUse.open&&incline>.61))continue
    // Keep the crown out of the road and the foot of the tree buried
    // on the downhill side. The road, not the DEM, is the exclusion zone.
    const evergreen=!coast&&pocket*.64+random()*.48>.777
    const tall=(coast?6.1:evergreen?10.3:7.52)+(coast?5:evergreen?10.5:8.05)*random()
    const height=tall*Math.min(1,.71+.074*room)
    const r=Math.min(room+.25,height*(evergreen?.21:coast?.431:.342)*(.81+.43*random()))
    const genus=coast?(random()>.22?7:5):evergreen?3:random()<.48?5:random()<.45?1:0
    const palette=coast?cypress:evergreen?cedar:trees
    const family=.5+.5*Math.sin(x*.129+z*.088+Math.sin(z*.116))
    const color=palette[Math.min(palette.length-1,Math.floor((family*.62+random()*.38)*palette.length))]
    const leaf=new Color(color).offsetHSL((random()-.5)*.044,.04*(random()-.5),.118*(random()-.5))
    const girth=height*(.023+.018*random())
    const phase=random()*6.2832
    out.push({x,z,ground:ground-.37-.4*incline,height,r,girth,phase,genus,leaf})
  }
  return out
}

/** Fixed GPU budgets. Retain one patch beyond the furthest visible band,
 * so crossing a patch boundary never regenerates the complete forest. */
export class Groves {
  private wind={value:0}
  readonly map=leafTexture()
  private material=new MeshLambertMaterial({map:this.map,vertexColors:true,side:DoubleSide,alphaTest:.322})
  private depth=new MeshDepthMaterial({map:this.map,alphaTest:.322,side:DoubleSide,depthPacking:RGBADepthPacking})
  private bands:ReturnType<typeof swath>[]
  private patches=new Map<number,{x:number;z:number;trees:TreeSeed[]}>()
  private matrix=new Matrix4()
  private x=Infinity
  private z=Infinity
  private dx=0
  private dz=0
  private span=0
  private auxiliary=false
  private high=true
  private life=0
  constructor(private parent:Group,private chart:Habitat,private grade:Grade){
    this.material.name='Woodland · sunlit foliage'
    this.material.onBeforeCompile=s=>{
      trainCrown(s,this.wind)
      s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',mountainHaze)
        .replace('diffuseColor*=texture2D(map,vMapUv);',`
          vec4 spray=texture2D(map,vMapUv);
          diffuseColor.rgb*=(.16+spray.rgb*1.16);
          diffuseColor.a*=spray.a;`)
        .replace('vec3(.099,.154,.062)','vec3(.189,.172,.126)')
    }
    this.depth.onBeforeCompile=s=>trainCrown(s,this.wind)
    const budget=chart.id==='bixby'?[190,1400,3750]:[264,1760,7400]
    this.bands=([0,1,2] as const).map(level=>{
      const band=swath(parent,this.material,this.depth,level,budget[level])
      if(level===2)band.mesh.layers.enable(2)
      band.mesh.name=['Timber · trunks and branches','Timber · clusters','Timber · distant canopy'][level]
      return band
    })
  }
  update(dt:number,high:boolean){
    this.life+=Math.min(.1,dt)
    this.wind.value=this.life*1.18
    if(high!==this.high){this.high=high;this.x=Infinity}
  }
  prepareView(camera:Camera) {
    const p=camera.matrixWorld.elements,k=this.parent.scale.x
    const x=(p[12]-this.parent.position.x)/k,z=(p[14]-this.parent.position.z)/k
    const dx=-p[8],dz=-p[10],span=camera.projectionMatrix.elements[0]
    const auxiliary=camera.layers.isEnabled(2)
    if(auxiliary===this.auxiliary && (x-this.x)**2+(z-this.z)**2<3.2**2&&(dx-this.dx)**2+(dz-this.dz)**2<.135**2 && Math.abs(span-this.span)<.17)return
    this.auxiliary=auxiliary
    this.x=x;this.z=z;this.dx=dx;this.dz=dz;this.span=span
    const coast=this.chart.id==='bixby'
    const window=this.high?(coast?510:315):(coast?270:178)
    const far=auxiliary?139:window
    const r=auxiliary?37:this.high?114:79
    const first=Math.floor((x-far)/size),last=Math.floor((x+far)/size)
    const top=Math.floor((z-far)/size),bottom=Math.floor((z+far)/size)
    for(const [key,c] of this.patches) {
      if(Math.abs(c.x-x)>window+108 || Math.abs(c.z-z)>window+108)this.patches.delete(key)
    }
    for(const band of this.bands)band.mesh.count=0
    const straight=dx*dx+dz*dz>.66
    const cone=1/Math.max(.09,span)+.56
    for(let j=top;j<=bottom;j++)for(let i=first;i<=last;i++){
      const key=i+512*j
      const a=size*(i+.5),b=size*(j+.5),u=a-x,v=b-z
      if(u*u+v*v>(far+44)**2)continue
      if(straight && u*u+v*v>139**2 && (dx*u+dz*v+74)*cone<Math.abs(dx*v-dz*u)-62)continue
      let chunk=this.patches.get(key)
      if(!chunk) {
        chunk={x:a,z:b,trees:stand(this.chart,this.grade,i,j)}
        this.patches.set(key,chunk)
      }
      for(const t of chunk.trees) {
        const ox=t.x-x,oz=t.z-z,range=ox*ox+oz*oz
        if(range>far*far)continue
        const level=range<=40**2&&this.high&&!auxiliary?0:range<r*r?1:2
        // Include up-sun trees indoors and in the street reflection.
        if(level>0 && straight && (ox*dx+oz*dz+22)*cone<Math.abs(ox*dz-oz*dx)-24)continue
        const {mesh,growth}=this.bands[level]
        if(mesh.count>=growth.count)continue
        this.matrix.makeRotationY(t.phase).setPosition(t.x,t.ground,t.z)
        const index=mesh.count++
        mesh.setMatrixAt(index,this.matrix)
        mesh.setColorAt(index,t.leaf)
        growth.setXYZW(index,t.r,t.height,t.girth,t.genus)
      }
    }
    for(const {mesh,growth} of this.bands) {
      mesh.visible=mesh.count>0
      if(!mesh.visible)continue
      for(const b of [mesh.instanceMatrix,mesh.instanceColor!,growth]) {
        b.clearUpdateRanges()
        b.addUpdateRange(0,b.itemSize*mesh.count)
        b.needsUpdate=true
      }
    }
  }
  dispose() {
    for(const {mesh} of this.bands){
      mesh.removeFromParent()
      mesh.dispose()
      mesh.geometry.dispose()
    }
    this.patches.clear()
    this.material.dispose()
    this.depth.dispose()
    this.map.dispose()
  }
}
