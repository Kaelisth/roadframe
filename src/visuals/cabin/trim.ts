import {
  BufferAttribute,DoubleSide,MeshStandardMaterial,TorusGeometry,type BufferGeometry,
} from 'three'
import { Panels } from '../../vehicle/panels'
import { merge } from '../shapes'

export const tau=2*Math.PI
export const black=0x0e1217, shadow=0x050709,coal=0x272b31,slate=0x42464c,steel=0xa7afb9

/** Upholstery, brushed metal, inlays and switch legends are assembled before
 * upload. Assign a physical finish per triangle without splitting the draw. */
export class Trim {
  hide=new Panels()
  metal=new Panels()
  inlay=new Panels()
  silk=new Panels()
  join(){
    const parts:BufferGeometry[]=[]
    for(const [i,p] of [this.hide,this.metal,this.inlay,this.silk].entries()){
      const g=p.finish()
      if(g.index?.count){
        g.setAttribute('finishId',new BufferAttribute(new Uint8Array(g.getAttribute('position').count).fill(i),1))
        parts.push(g)
      }else g.dispose()
    }
    return merge(parts)
  }
}

export function ring(p:Panels,x:number,y:number,z:number,r:number,w:number,color:number,steps=48) {
  p.add(new TorusGeometry(r,w,6,steps).translate(x,y,z),color)
}

export function upholstery(){
  const material=new MeshStandardMaterial({side:DoubleSide,vertexColors:true,fog:false,envMapIntensity:.64})
  material.name='Cabin · leather, brushed aluminium, inlay and backlighting'
  const ambient={value:1},glow={value:1}
  material.onBeforeCompile=s=>{
    Object.assign(s.uniforms,{cabinFill:ambient,cabinLamps:glow})
    const shared='flat varying float vFinish; varying vec3 vTrimPos;'
    s.vertexShader=`attribute float finishId; ${shared}\n`+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vFinish=finishId;
      vTrimPos=position;`)
    s.fragmentShader=shared+`
      uniform float cabinFill,cabinLamps;
      float pore(vec3 p){
        p=fract(p*vec3(.1079,.1591,.1345));
        p+=dot(p,p.yzx+32.56);
        return fract((p.x+p.y)*p.z);
      }
    `+s.fragmentShader
      .replace('#include <metalnessmap_fragment>',`
        float metalnessFactor=vFinish<.5?.037:vFinish<1.5?.8:.16;`)
      .replace('#include <roughnessmap_fragment>',`
        float roughnessFactor=vFinish<.5?.58:vFinish<1.5?.282:.3;`)
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        float grain=pore(floor(vTrimPos*1150.))-.5;
        if(vFinish<.5)diffuseColor.rgb*=1.+grain*.117;
        if(abs(vFinish-2.)<.25){
          vec2 u=vec2(vTrimPos.x+vTrimPos.z*.7,vTrimPos.y+vTrimPos.z*.4);
          float weave=dot(sin(1760.*u),cos(1760.*u.yx));
          diffuseColor.rgb*=1.+weave*.127;
        }`)
      .replace('#include <opaque_fragment>',`
        // Soft daylight from the windshield. Keep the instrument well
        // legible at night without lights affecting the world outside.
        float grazing=pow(1.-abs(dot(normalize(vViewPosition),normal)),3.);
        vec3 fill=vec3(.74,.81,1.)*cabinFill;
        outgoingLight=outgoingLight*.73+fill*(diffuseColor.rgb*(.34+.34*normal.y)+.028*grazing);
        if(vFinish<.5)outgoingLight*=1.+grain*.081;
        if(vFinish>2.5)outgoingLight=diffuseColor.rgb*(.95+cabinLamps*.71);
        #include <opaque_fragment>`)
  }
  return {material,ambient,glow}
}
