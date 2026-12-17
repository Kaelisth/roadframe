import {
  BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedMesh, Matrix4, MeshLambertMaterial,
  type Scene,
} from 'three'
import type { LocalFrame } from '../core/geo'
import { spanInTile } from '../map/sights'
import type { TileData } from '../map/types'

const cap=1640
const palette=[0x3d6249,0x536d39,0x6c8249,0x4b6940,0x566742,0x6f7f47,0x597963]

/** An asymmetric, faceted crown with a shaded base. Used at distances where
 * individual leaves are subpixel. Near trees belong to the street sampler. */
function grove() {
  const g=new BufferGeometry()
  const pos:number[]=[],tri:number[]=[]
  for (const [h,w,offset] of [[-.22,.87,0],[.4,1,.32],[.86,.59,.5]]) for(let i=0;i<5;i++) {
    const a=Math.PI*.4*i+offset
    pos.push(Math.sin(a)*w,h+.09*Math.sin(a*3),Math.cos(a)*w)
  }
  pos.push(.11,1,-.19)
  for(let i=0;i<5;i++) {
    const j=(i+1)%5
    for(const k of [0,5]) tri.push(k+i,k+j,k+i+5,k+i+5,k+j,k+j+5)
    tri.push(i+10,j+10,15)
  }
  g.setAttribute('position',new BufferAttribute(new Float32Array(pos),3))
  g.setIndex(tri)
  g.computeVertexNormals()
  return g
}

/** Derive the distant tree belt directly from the extruded shoreline. A
 * single fixed-size matrix buffer is rewritten only as tile residency changes.
 * Never use a straight line between samples on opposite sides of a tile. */
export class Banks {
  private material=new MeshLambertMaterial()
  private mesh=new InstancedMesh(grove(),this.material,cap)
  private revision=-1
  private key=''
  constructor(scene:Scene) {
    const {mesh}=this
    mesh.name='Distant waterfront trees'
    mesh.frustumCulled=false
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.layers.enable(1)
    mesh.count=0
    mesh.visible=false
    this.material.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader
        .replace('#include <common>',`#include <common>
          varying float vBankShade; varying vec3 vTree;`)
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          float distanceToBank=length(instanceMatrix[3].xz-cameraPosition.xz);
          float farBand=smoothstep(118.,216.,distanceToBank)*(1.-smoothstep(1120.,1430.,distanceToBank));
          transformed.y=(position.y+.3)*farBand-.3;
          transformed.xz*=farBand;
          vBankShade=.52+.38*position.y;
          vTree=(instanceMatrix*vec4(position,1.)).xyz;`)
      shader.fragmentShader=shader.fragmentShader
        .replace('#include <common>',`#include <common>
          varying float vBankShade; varying vec3 vTree;`)
        .replace('#include <opaque_fragment>',`
          vec3 a=fract(floor(vTree*.91)*vec3(.142,.1378,.1454));
          a+=dot(a,a.zxy+29.43);
          float broad=fract((a.x+a.y)*a.z);
          vec3 b=fract(floor(vTree*2.9)*vec3(.117,.1468,.1194));
          b+=dot(b,b.yzx+39.51);
          float leaf=fract((b.x+b.y)*b.z);
          float patchiness=.42*broad+.58*leaf;
          float edge=abs(dot(normalize(normal),normalize(vViewPosition)));
          if (edge+.96*patchiness<.43) discard;
          outgoingLight*=vBankShade*(.47+.88*patchiness);
          #include <opaque_fragment>`)
        .replace('#include <fog_fragment>',`
          #ifdef USE_FOG
            float aerial=1.-exp(-.088*pow(vFogDepth*fogDensity,2.));
            gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,aerial);
          #endif`)
    }
    scene.add(mesh)
  }

  invalidate() { this.revision=-1 }

  refresh(tiles:Iterable<Readonly<TileData>>,frame:LocalFrame,revision:number,key:string) {
    if (this.revision===revision&&this.key===key) return
    this.revision=revision
    this.key=key
    const chart=key==='eiffel'?frame.toLocal(2.2945,48.85826):undefined
    const color=new Color(),matrix=new Matrix4(),m=this.mesh
    m.count=0
    for(const tile of tiles) {
      const batch=tile.meshes.surfaces
      if (!tile.basin||!batch) continue
      const {positions:p,normals}=batch,t=frame.tileTransform(tile.id)
      const span=spanInTile(tile.id,frame.tileGroundSize(tile.id))
      // Normals can be signed bytes or floats. Only the bank walls have
      // horizontal normals and two low vertices followed by two upper ones.
      for (let k=0;k+11<p.length;k+=3) {
        if (normals[k+1]!==0 || p[k+1]>-1 || !(p[k+7]>-1)) continue
        const ax=p[k],az=p[k+2],dx=p[k+3]-ax,dz=p[k+5]-az
        const len=Math.hypot(dx,dz)
        if (len<.05) continue
        let seed=(Math.round(ax*61+az*83)+tile.id.x*317+tile.id.y*493)|0
        const noise=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
        const lake=key==='fuji'
        const interval=lake?4.28:key==='eiffel'?7.8:11.9
        if (!lake && noise()>.65) continue
        for(let d=noise()*interval;d<len&&m.count<cap;d+=interval*(.62+.83*noise())) {
          const u=d/len,out=(1.6+noise()*(lake?18:7))/len
          const localX=ax+u*dx+dz*out, localZ=az+u*dz-dx*out
          if (span?.(localX,localZ)) continue
          const x=t.x+t.scale*localX,z=t.z+t.scale*localZ
          if(chart&&(x-chart.x)**2+(z-chart.z)**2<637**2)continue
          const height=(lake?4.6:5.1)+noise()*(lake?9.6:7.4),width=(lake?.398:.41)*height
          matrix.makeScale(width,height,width*(.71+noise()*.37)).setPosition(x,0,z)
          m.setMatrixAt(m.count,matrix)
          m.setColorAt(m.count,color.setHex(palette[Math.floor(noise()*palette.length)]))
          m.count++
        }
        k+=9
      }
    }
    m.visible=!!m.count
    if (m.count) {
      m.instanceMatrix.needsUpdate=true
      m.instanceColor!.needsUpdate=true
    }
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.dispose()
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
