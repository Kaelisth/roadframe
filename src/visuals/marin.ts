import {
  BufferAttribute,BufferGeometry,Color,DataTexture,DoubleSide,Group,LinearFilter,
  LinearMipmapLinearFilter,Matrix4,Mesh,MeshDepthMaterial,MeshLambertMaterial,
  PlaneGeometry,RGFormat,RGBADepthPacking,type Scene,
} from 'three'
import { MARIN_N,MARIN_STEP,SEA,marinGround,type Marin } from '../map/marin'
import type { Grade } from '../map/grade'
import { leafTexture } from './foliage'
import { swath,trainCrown } from './arbor'
import { hazeOnPass } from './aerial'

/** The mesh, street draping and wheel solver share every sample and
 * NE–SW diagonal. Omit only cells completely under the water sheet. */
export function headlandGrid(levels:Float32Array) {
  const n=MARIN_N+1,step=MARIN_STEP
  const pos=new Float32Array(n*n*3)
  const index=new Uint32Array(MARIN_N*MARIN_N*6)
  let count=0
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const k=j*n+i
    pos[3*k]=(i-MARIN_N/2)*step
    pos[3*k+1]=levels[k]
    pos[3*k+2]=(j-MARIN_N/2)*step
    if(i===MARIN_N||j===MARIN_N)continue
    if(Math.max(levels[k],levels[k+1],levels[k+n],levels[k+n+1])<SEA-.25)continue
    index[count++]=k;index[count++]=k+n;index[count++]=k+1
    index[count++]=k+n;index[count++]=k+n+1;index[count++]=k+1
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(pos,3))
  g.setIndex(new BufferAttribute(index.slice(0,count),1))
  g.computeVertexNormals()
  g.computeBoundingSphere()
  return g
}

/** Four-bit canopy and lightness in geographic six-metre cells. Expand
 * before filtering so mipmaps cannot blend one field into the other. */
export function coastalCover(indices:Uint8Array){
  const data=new Uint8Array(2*indices.length)
  for(let i=0;i<indices.length;i++){
    data[i*2]=(indices[i]>>4)*17
    data[i*2+1]=(indices[i]&15)*17
  }
  const map=new DataTexture(data,1024,1024,RGFormat)
  map.name='Marin · canopy cover and sunlit ground'
  map.magFilter=LinearFilter
  map.minFilter=LinearMipmapLinearFilter
  map.generateMipmaps=true
  map.needsUpdate=true
  return map
}

// Treat shoreline, grass and stone separately. The chart is never slid
// with the eye. Filter the sediment bands before they reach a pixel.
function bluff(map:DataTexture){
  const material=new MeshLambertMaterial()
  material.name='Golden Gate · serpentine and dry coastal prairie'
  material.onBeforeCompile=s=>{
    s.uniforms.uCanopy={value:map}
    s.vertexShader=s.vertexShader.replace('#include <common>',`#include <common>
      varying vec3 vStrait;
      varying float vTilt;`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vStrait=position;
        vTilt=1.-max(0.,normal.y);`)
      .replace('#include <project_vertex>',`#include <project_vertex>
        float distanceM=length(mvPosition.xyz);
        float farM=max(0.,distanceM-1750.);
        float f=min(1.,(1750.+680.*farM/(farM+680.))/max(1.,distanceM));
        gl_Position.z+=projectionMatrix[3][2]*(1./f-1.);`)
    s.fragmentShader=s.fragmentShader.replace('#include <common>',`#include <common>
      varying vec3 vStrait;
      varying float vTilt;
      uniform sampler2D uCanopy;
      float sampleOutcrop(vec2 p){
        vec3 q=fract(vec3(p.xyx)*vec3(.1517,.1611,.1329));
        q+=dot(q,q.yzx+21.38);
        return fract(q.z*(q.x+q.y));
      }
      float stone(vec2 p){
        vec2 t=fract(p),k=floor(p);
        t=t*t*(3.-2.*t);
        return mix(mix(sampleOutcrop(k),sampleOutcrop(k+vec2(1,0)),t.x),
          mix(sampleOutcrop(k+vec2(0,1)),sampleOutcrop(k+1.),t.x),t.y);
      }`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 p=vStrait.xz;
        float heightAbove=vStrait.y+60.;
        float px=length(fwidth(p));
        vec2 survey=texture2D(uCanopy,.5+p/6144.).rg;
        float swale=stone(p*.0134);
        float dry=stone(p*.049+swale*.52);
        float silt=mix(.5,stone(p*.237),1.-smoothstep(1.8,6.,px));
        float grain=mix(.5,stone(p*1.362),1.-smoothstep(.13,.84,px));
        float woody=smoothstep(.04,.86,survey.r+.28*dry+.16*silt-.22);
        float bare=smoothstep(.05,.31,vTilt+.12*(dry-.62)+.1*(silt-.52));
        float chalk=clamp(.54*survey.g+.31*swale+.29*dry-.12,.0,1.);
        vec3 grass=mix(vec3(.078,.09,.043),vec3(.52,.369,.158),smoothstep(.21,.86,chalk));
        vec3 cypress=mix(vec3(.016,.051,.038),vec3(.095,.142,.059),swale*dry+.19);
        // Fold the exposed rock along the bluff, breaking up long
        // regular contours and filtering mineral seams in the distance.
        vec2 bed=vec2(dot(p,vec2(.82,.57)),dot(vStrait,vec3(.21,1.,-.37)));
        bed=bed*vec2(.065,.19)+vec2(swale*2.1,dry*1.8+silt*.53);
        float ledge=stone(bed);
        float seam=1.-smoothstep(.015,.16,abs(ledge-.48));
        seam*=1.-smoothstep(.09,.48,length(fwidth(bed)));
        vec3 rock=mix(vec3(.077,.082,.079),vec3(.376,.302,.222),
          clamp(.13+chalk*.63+ledge*.34-.11*seam,0.,1.));
        rock*=.77+.31*ledge+.16*grain-.12*seam;
        vec3 terrain=mix(mix(grass,cypress,woody),rock,bare);
        terrain=mix(terrain,vec3(.307,.291,.231)*(.49+.82*dry),.64*smoothstep(.69,.92,survey.g));
        terrain*=.61+.42*silt+.21*grain+.18*dry;
        terrain=mix(terrain,vec3(.337,.278,.195),.6*(1.-smoothstep(.3,3.8,heightAbove))*dry);
        terrain*=.42+.58*smoothstep(.03,1.28,heightAbove+.47*silt);
        diffuseColor.rgb*=terrain;`)
      .replace('#include <fog_fragment>',hazeOnPass('.181'))
  }
  return material
}

export class Strait {
  readonly root=new Group()
  private readonly mask:DataTexture
  private readonly shore:Mesh<BufferGeometry,MeshLambertMaterial>
  private readonly leaves=leafTexture()
  private readonly foliage=new MeshLambertMaterial({map:this.leaves,vertexColors:true,side:DoubleSide,alphaTest:.335})
  private readonly depth=new MeshDepthMaterial({map:this.leaves,side:DoubleSide,alphaTest:.335,depthPacking:RGBADepthPacking})
  private readonly forest:ReturnType<typeof swath>
  private sea?:Mesh<PlaneGeometry,MeshLambertMaterial>
  private wind={value:0}
  constructor(scene:Scene,grade:Grade,readonly chart:Marin) {
    this.root.name='Marin Headlands · Presidio'
    this.mask=coastalCover(chart.cover)
    this.shore=new Mesh(headlandGrid(chart.height),bluff(this.mask))
    this.shore.name='Marin · fixed 12 m topography'
    this.shore.layers.enable(1)
    this.shore.receiveShadow=true
    this.shore.frustumCulled=false
    this.root.add(this.shore)
    this.foliage.onBeforeCompile=s=>{
      trainCrown(s,this.wind)
      s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',hazeOnPass('.181'))
    }
    this.foliage.name='Presidio · cypress and eucalyptus'
    const p=chart.trees
    const {mesh,growth}=this.forest=swath(this.root,this.foliage,this.depth,2,p.length/4)
    mesh.name='Golden Gate · coastal woodland'
    mesh.layers.enable(1)
    const matrix=new Matrix4(),green=new Color(),dark=new Color(0x2c5143),light=new Color(0x82804a)
    for(let j=0;j<p.length;j+=4){
      const x=p[j]/8,z=p[j+1]/8,h=p[j+2]/128,shade=p[j+3]/255
      const y=marinGround(chart,x,z)-.39
      const phase=(x*2.4-z*.91)%6.28
      const r=h*(.265+.086*shade+.054*Math.cos(phase))
      matrix.makeRotationY(phase).setPosition(x,y,z)
      mesh.setMatrixAt(mesh.count,matrix)
      green.copy(light).lerp(dark,.32+.63*shade).multiplyScalar(.85+.16*Math.sin(x+z))
      mesh.setColorAt(mesh.count,green)
      growth.setXYZW(mesh.count,r,h,h*.029,shade>.68?3:5)
      mesh.count++
    }
    this.rebase(grade)
    scene.add(this.root)
  }

  rebase(grade:Grade){
    const scale=grade.step/MARIN_STEP
    this.root.position.set((grade.lowX+grade.highX)*.5,0,(grade.lowZ+grade.highZ)*.5)
    this.root.scale.set(scale,1,scale)
  }

  setLake(material?:MeshLambertMaterial){
    if(!material)return
    if(this.sea){this.sea.material=material;return}
    const g=new PlaneGeometry(6600,6600,66,66)
    g.rotateX(-Math.PI*.5).translate(0,SEA,0)
    g.setAttribute('color',new BufferAttribute(new Uint8Array(g.attributes.position.count*3).fill(185),3,true))
    this.sea=new Mesh(g,material)
    this.sea.name='Golden Gate Strait · mean water'
    this.sea.layers.set(0)
    this.root.add(this.sea)
  }

  update(high:boolean,dt:number){
    this.forest.mesh.count=Math.min(high?8000:3600,this.chart.trees.length/4)
    this.wind.value=(this.wind.value+dt*.75)%6283.18
  }
  dispose(){
    this.root.removeFromParent()
    this.shore.geometry.dispose()
    this.shore.material.dispose()
    this.mask.dispose()
    this.forest.mesh.dispose()
    this.forest.mesh.geometry.dispose()
    this.depth.dispose()
    this.foliage.dispose()
    this.leaves.dispose()
    // The stream owns the shared, reflective water material.
    this.sea?.geometry.dispose()
    this.root.clear()
  }
}
