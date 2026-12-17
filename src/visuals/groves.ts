import {
  Color, DoubleSide, Matrix4, MeshDepthMaterial, MeshLambertMaterial, RGBADepthPacking,
  type Camera, type Group,
} from 'three'
import { sugi } from './sugi'
import { woodlandHorizon } from './treeLine'
import { plant } from './soilShade'
import { nearPier, underLift } from '../map/tenjo'
import { foothold } from '../map/foothold'
import {vegetationAt} from '../map/terrainDecode'
import type { Grade } from '../map/grade'
import { landUse, type Habitat } from '../map/habitat'
import { swath, trainCrown, treeFinish } from './arbor'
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
const trees=[0xb68642,0xb6653e,0xd3b356,0xe3af49,0x914731,0x966327,0x979441,0xa1452c]
const buds=[0x638041,0x9eaa68,0x749445,0x739359,0x85934a,0x487444]
const cedar=[0x5b8555,0x587049,0x508064,0x658548,0x657542]
const cypress=[0x6c8543,0x526736,0x4b6b3a,0x536132,0x667a44,0x526943]
const size=60, spacing=5
export type TreeSeed={
  x:number;z:number;ground:number;height:number;r:number;girth:number;phase:number;genus:number;leaf:Color
}
export function stand(sheet:Habitat,grade:Grade,cx:number,cz:number,high=true) {
  const coast=sheet.id==='bixby',lake=sheet.id==='fuji'
  const out:TreeSeed[]=[]
  for(let j=0;j<size/spacing;j++)for(let i=0;i<size/spacing;i++){
    const a=cx*size+i*spacing,b=cz*size+j*spacing
    const random=seeds(a,b)
    const x=a+(.11+.78*random())*spacing,z=b+(.11+.78*random())*spacing
    if(Math.max(Math.abs(x),Math.abs(z))>1960 || lake&&(underLift(x,z,3.8)||nearPier(x,z)||sheet.reserved?.(x,z,1.64)))continue
    const use=sheet.cover(x,z)
    if(use!==landUse.wood && use!==landUse.open)continue
    const mass=vegetationAt(grade.relief!,x,z)
    const pocket=Math.sin(x*.091+2*Math.cos(z*.08))*.3+Math.sin(x*.066+z*.037)*.36+.5
    const courtyard=lake&&mass>.191&&!sheet.garden(x,z)&&grade.ground(x,z)<39
    const shore=lake&&grade.ground(x,z)<-2.6&&grade.ground(x,z)>-8.3&&sheet.margin(x,z)>3
    if(use===landUse.open && !shore && ((!coast&&!lake)||mass*.74+pocket*.26+random()*.21<(courtyard?.568:lake?.678:.83)))continue
    if(random()>(coast?.57:.645)+.28*pocket)continue
    const room=sheet.margin(x,z)
    if(room<1.82||sheet.garden(x,z))continue
    const ground=foothold(grade,x,z,high)
    if(lake&&(ground< -8.6 || mass<.18&&!shore&&use!==landUse.wood))continue
    if(coast && (ground<5.5 || (use===landUse.open && ground>58 && mass<.786)))continue
    const incline=Math.hypot(grade.rise(x,z,1,0,4),grade.rise(x,z,0,1,4))
    if(incline>1.43||(use===landUse.open&&incline>.61))continue
    // Keep the crown out of the road and the foot of the tree buried
    // on the downhill side. The road, not the DEM, is the exclusion zone.
    const evergreen=!coast&&mass*.614+pocket*.386+random()*.198>.648
    const tall=(coast?6.1:evergreen?10.3:7.52)+(coast?5:evergreen?10.5:8.05)*random()
    const height=tall*Math.min(1,.71+.074*room)*(courtyard&&!shore?.817:1)
    const r=Math.min(room+.25,height*(evergreen?.21:coast?.431:.342)*(.81+.43*random()))
    const genus=coast?(random()>.22?7:5):evergreen?3:random()<.48?5:random()<.45?1:0
    const palette=coast?cypress:evergreen?cedar:lake?buds:trees
    const family=.5+.5*Math.sin(x*.029+z*.027+Math.sin(z*.051))
    const color=palette[Math.min(palette.length-1,Math.floor((family*.77+random()*.23)*palette.length))]
    const leaf=new Color(color).offsetHSL((random()-.5)*.033,.055*(random()-.5),.093*(random()-.5))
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
  private readonly ridge:ReturnType<typeof woodlandHorizon>
  private bands:ReturnType<typeof swath>[]
  private bark=treeFinish()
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
    this.ridge=woodlandHorizon(parent,chart,grade,this.map)
    this.material.name='Woodland · sunlit foliage'
    this.material.onBeforeCompile=s=>{
      trainCrown(s,this.wind,this.bark)
      s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',mountainHaze)
        .replace('diffuseColor*=texture2D(map,vMapUv);',`
          vec4 spray=texture2D(map,vMapUv);
          if(vBough.x==9.) {
            // Retain the illuminated edges of a thin frond against the sky.
            spray.rgb*=vec3(1.47,1.396,1.37);
            spray.a=min(1.,spray.a*1.28);
          }
          diffuseColor.rgb*=(.16+spray.rgb*1.16);
          diffuseColor.a*=spray.a;`)
        .replace('vec3(.099,.154,.062)','vec3(.189,.172,.126)')
    }
    this.depth.onBeforeCompile=s=>trainCrown(s,this.wind)
    const budget=chart.id==='bixby'?[190,1400,3750,24]:[214,1360,5920,22]
    this.bands=([0,1,2,3] as const).map(level=>{
      const band=swath(parent,this.material,this.depth,level,budget[level])
      if(level===2)band.mesh.layers.enable(2)
      if(level<2)plant(band.mesh,.91,131,band.growth)
      band.mesh.name=['Timber · trunks and branches','Timber · clusters','Timber · distant canopy','Timber · leaf veins'][level]
      return band
    })
    if(chart.id==='iroha'||chart.id==='fuji')for(const level of [0,1,2] as const){
      const band=swath(parent,this.material,this.depth,level,[52,449,2300][level],sugi(level))
      band.mesh.name=['Sugi · hanging sprays','Sugi · cedar whorls','Sugi · distant crowns'][level]
      if(level===2)band.mesh.layers.enable(2)
      if(level!==2)plant(band.mesh,.87,126,band.growth)
      this.bands.push(band)
    }
  }
  update(dt:number,high:boolean){
    this.bark.enable(high)
    this.life+=Math.min(.1,dt)
    this.wind.value=this.life*1.18
    if(high!==this.high){this.high=high;this.x=Infinity;if(this.grade.relief?.coast)this.patches.clear()}
  }
  prepareView(camera:Camera) {
    this.ridge.prepareView(camera,this.high)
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
    const r=auxiliary?37:this.high?95:72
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
        chunk={x:a,z:b,trees:stand(this.chart,this.grade,i,j,this.high)}
        this.patches.set(key,chunk)
      }
      for(const t of chunk.trees) {
        const ox=t.x-x,oz=t.z-z,range=ox*ox+oz*oz
        if(range>far*far)continue
        const level=range<=33**2&&this.high&&!auxiliary?0:range<r*r?1:2
        // Include up-sun trees indoors and in the street reflection.
        if(level>0 && straight && (ox*dx+oz*dz+22)*cone<Math.abs(ox*dz-oz*dx)-24)continue
        const conifer=t.genus===3&&this.bands.length>4
        let band=this.bands[conifer?level+4:level]
        if(conifer&&level<2&&band.mesh.count>=band.growth.count)band=this.bands[level+5]
        const {mesh,growth}=band
        if(mesh.count>=growth.count)continue
        const fade=level===2?Math.min(1,(1-range/(far*far))*2.66):1
        this.matrix.makeRotationY(t.phase).setPosition(t.x,t.ground-(1-fade)*t.height,t.z)
        const index=mesh.count++
        mesh.setMatrixAt(index,this.matrix)
        mesh.setColorAt(index,t.leaf)
        growth.setXYZW(index,t.r,t.height,t.girth,conifer?9:t.genus)
        if(!conifer&&level===0&&range<20**2&&(!straight||ox*dx+oz*dz>-6)){
          const b=this.bands[3],j=b.mesh.count
          if(j>=b.growth.count)continue
          b.mesh.setMatrixAt(j,this.matrix)
          b.mesh.setColorAt(j,t.leaf)
          b.growth.setXYZW(j,t.r,t.height,t.girth,t.genus)
          b.mesh.count++
        }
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
    this.ridge.dispose()
    this.patches.clear()
    this.material.dispose()
    this.depth.dispose()
    this.bark.dispose()
    this.map.dispose()
  }
}
