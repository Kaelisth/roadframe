import {
  Color, DoubleSide, Float32BufferAttribute, Mesh, MeshStandardMaterial, type Group,
} from 'three'
import type { Panels } from '../vehicle/panels'
import { shadowFor } from './caster'
import { mountainHaze } from './aerial'

export const brass=0xeeb758,ink=0x171b25,honey=0xffc065,cream=0xfdefd6
export const scarlet=0xbd2622,oxblood=0x651b22,pane=0x305065,plank=0xc1814f

/** Colour-coded surface recipes allow glass, enamel, lanterns, wood and
 * metal on each moving rigid body to share the same indexed geometry. */
export function lacquer(root:Group,builder:Panels,name:string){
  const g=builder.finish()
  const t=g.getAttribute('color'),swatch=new Color()
  const code=new Float32Array(t.count*3)
  for(let i=0;i<t.count;i++){
    const colour=swatch.fromBufferAttribute(t,i).getHex()
    const glass=colour===pane,gold=colour===brass
    code.set([glass?.072:gold?.24:colour===plank?.69:.362,gold?.69:glass?.34:.108,
      glass?-1:colour===honey?4.68:colour===cream?.082:0],i*3)
  }
  g.setAttribute('coat',new Float32BufferAttribute(code,3))
  const m=new MeshStandardMaterial({vertexColors:true,side:DoubleSide})
  const night={value:0}
  m.name='Kawaguchiko · maki-e'
  m.onBeforeCompile=s=>{
    s.uniforms.uLantern=night
    s.vertexShader='attribute vec3 coat; varying vec3 vCoat;\n'+s.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvCoat=coat;')
    s.fragmentShader='varying vec3 vCoat; uniform float uLantern;\n'+s.fragmentShader
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=vCoat.y;')
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=vCoat.x;')
      .replace('#include <emissivemap_fragment>',`
        totalEmissiveRadiance+=uLantern*(vCoat.z<-.5?vec3(.509,.241,.078):diffuseColor.rgb*vCoat.z);`)
      .replace('#include <fog_fragment>',mountainHaze)
  }
  const mesh=new Mesh(g,m)
  mesh.name=name
  mesh.castShadow=mesh.receiveShadow=true
  mesh.customDepthMaterial=shadowFor(m)
  mesh.layers.enable(1)
  root.add(mesh)
  return {mesh,light(value:number){night.value=value},dispose(){mesh.removeFromParent();g.dispose();m.dispose()}}
}
