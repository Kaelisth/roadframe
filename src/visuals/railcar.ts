import {
  BoxGeometry, Color, CylinderGeometry, DynamicDrawUsage, Float32BufferAttribute,
  InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial, type BufferGeometry,
} from 'three'
import { colored, merge } from './shapes'

/** Stainless 20 m electric commuter coach. All ribs, handles, door frames,
 * suspended equipment, glazing and signal lenses are part of one prototype.
 * Local +Z is the cab end. The wheels sit on y=0. */
export function railcar(capacity:number) {
  const metal=0xadb9bf,alloy=0xd2dcdf,gasket=0x26343e,trucks=0x334046,ink=0x132634,blue=0xc2e1ff
  const shapes:BufferGeometry[]=[]
  function add(g:BufferGeometry,c:number,mode=0) {
    const b=colored(g,new Color(c))
    const value=new Float32Array(b.getAttribute('position').count)
    value.fill(mode)
    b.setAttribute('finishId',new Float32BufferAttribute(value,1))
    shapes.push(b)
  }
  function box(x:number,y:number,z:number,w:number,h:number,d:number,c:number,mode=0,rx=0,rz=0) {
    add(new BoxGeometry(w,h,d).rotateX(rx).rotateZ(rz).translate(x,y,z),c,mode)
  }
  box(0,2.42,0,2.872,2.84,19.4,metal)
  box(0,3.923,0,2.51,.175,19.31,alloy)
  box(0,1.05,0,2.98,.14,19.55,gasket)
  box(0,.742,0,1.1,.15,20.27,trucks)
  const sides=[-1,1]
  for(const end of sides) {
    box(0,.68,end*6.86,2.35,.53,3.62,trucks)
    for(const a of [-1.08,1.08]) {
      add(new CylinderGeometry(.43,.43,1.33,10).rotateZ(Math.PI/2).translate(0,.43,end*6.89+a),0x293238)
    }
    box(0,4.126,end*3.95,1.83,.31,3.86,metal)
    for(let j=-3;j<=3;j++) box(0,4.287,end*3.95+.47*j,1.53,.021,.23,0x55646b)
    box(0,2.38,9.747*end,2.65,2.78,.13,ink)
    box(0,1.69,9.822*end,2.67,.65,.08,0xffffff,1)
    box(0,1.16,9.84*end,2.53,.25,.13,gasket)
    box(0,2.96,9.827*end,2.44,1.02,.06,0x345265)
    box(0,3.616,9.836*end,1.12,.147,.053,0xffc666,4)
    for(const s of sides) {
      box(s*.81,3.096,end*9.864,.038,1.3,.034,gasket)
      box(s*1.032,2.255,end*9.848,.372,.121,.07,blue,end>0?2:3)
      box(s*.998,.913,end*6.92,.43,.22,3.59,0x536066)
    }
  }
  for (let j=-2;j<=2;j++) box(0,.7,1.725*j,2.06,.58,1.58,j%2===0?trucks:0x565f65)
  for(const side of sides) {
    const pane=(x:number,y:number,z:number,w:number,h:number,d:number,color:number,mode=0)=>
      box(side*x,y,z,w,h,d,color,mode)
    box(side*1.336,3.86,0,.295,.154,19.328,metal,0,0,-side*.65)
    pane(1.448,3.588,0,.052,.118,19.32,0xffffff,1)
    pane(1.445,1.936,0,.054,.329,19.28,0xffffff,1)
    pane(1.45,1.697,0,.054,.051,19.29,0xffffff,1)
    for(let j=-2;j<=2;j++) {
      const z=4.3*j,wide=j===2||j===-2?.939:2.17
      pane(1.455,2.813,z,.054,1.112,wide+.12,gasket)
      pane(1.482,2.813,z,.03,.97,wide,0xffecd1,5)
      pane(1.501,2.813,z,.027,1.017,.051,gasket)
      pane(1.485,3.136,z,.036,.04,wide,gasket)
    }
    for(const z of [-6.45,-2.15,2.15,6.45]) {
      pane(1.477,2.346,z,.042,2.372,1.563,0x526069)
      for(const d of [-.38,.38]) {
        pane(1.504,2.353,z+d,.05,2.281,.724,alloy)
        pane(1.541,2.794,z+d,.037,1.196,.578,gasket)
        pane(1.563,2.794,z+d,.025,1.09,.488,0xffffec,5)
        pane(1.54,1.932,z+d,.03,.328,.722,0xffffff,1)
        pane(1.54,1.697,z+d,.03,.052,.722,0xffffff,1)
      }
      pane(1.489,1.171,z,.154,.055,1.495,alloy)
    }
  }
  const geometry=merge(shapes)
  const state=new InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(DynamicDrawUsage)
  geometry.setAttribute('consist',state)
  const night={value:1}
  const material=new MeshStandardMaterial({vertexColors:true,roughness:.46,metalness:.41})
  material.name='Commuter rail · alloy, livery and saloon lighting'
  material.onBeforeCompile=shader=>{
    shader.uniforms.uRailNight=night
    const vary='flat varying float vPart;flat varying vec3 vCoach; varying vec3 vCarriage;'
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
        attribute float finishId;attribute vec3 consist; ${vary}`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vPart=finishId; vCoach=consist; vCarriage=position;`)
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        uniform float uRailNight; ${vary}`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        if(vPart==1.) diffuseColor.rgb=vCoach.x>1.5 ? vec3(.221,.253,.29) : vCoach.x<.5 ? vec3(.315,.751,.056) : vec3(.016,.326,.625);
        if(vPart==5.) {
          vec2 p=vCarriage.zy;
          float lamp=step(3.08,p.y)*.49;
          float rail=step(.035,abs(fract(1.41*p.x)-.5));
          float seat=fract((floor(p.x*1.6)+vCoach.z)*.735);
          vec2 head=vec2((fract(p.x*1.6)-.5)*3.3,(p.y-2.62-seat*.2)*4.82);
          float crowd=step(.36,seat)*(1.-smoothstep(.29,.52,length(head)));
          float torso=step(.36,seat)*(1.-smoothstep(2.54,2.62,p.y));
          vec3 tint=mix(vec3(.048,.079,.115),vec3(.91,.8,.54),
            rail*(.84+lamp)*(1.-.8*max(torso,crowd))*(.16+.84*uRailNight));
          diffuseColor.rgb=tint;
          totalEmissiveRadiance+=tint*(.22+.88*uRailNight);
        }
        if(vPart==4. && vCoach.y==1.) totalEmissiveRadiance+=diffuseColor.rgb*1.72;
        if(vPart==2. || vPart==3.) {
          if (vPart==2. && vCoach.y==1.) totalEmissiveRadiance+=diffuseColor.rgb*3.5;
          else if (vPart==3. && vCoach.y==-1.) totalEmissiveRadiance+=vec3(3.,.02,.008);
          else diffuseColor.rgb=vec3(.07);
        }`)
  }
  const mesh=new InstancedMesh(geometry,material,capacity)
  mesh.name='Shibuya · electric commuter trains'
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.frustumCulled=false
  mesh.layers.enable(1)
  mesh.count=0
  return {mesh,state,night,dispose() {mesh.removeFromParent();mesh.dispose();geometry.dispose();material.dispose()}}
}
