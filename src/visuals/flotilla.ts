import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Euler, type Group,
  InstancedMesh, Matrix4, MeshLambertMaterial,
} from 'three'
import type { Point3 } from './structure'
import { promenade,waterline } from '../map/eastRiver'
import type { Sight } from '../map/sights'

// Centres and safe turning radii in metres in the local bridge frames.
type Course=[x:number,z:number,radiusX:number,radiusZ:number,start:number,period:number,scale:number]
export const waterways:Partial<Record<Sight['id'],{waterline:number;sails:boolean;paths:Course[]}>>={
  fuji:{waterline:-9,sails:true,paths:[
    [88,38,39,59,1.21,170,1.16],[205,177,67,43,4.2,205,1.04],
    [-131,103,81,49,2.85,225,.97],[323,-34,43,32,.72,156,1.27],
  ]},
  gate:{waterline:-60,sails:true,paths:[
    [235,390,84,139,1.64,242,1.89],[-221,257,134,109,1.12,332,1.66],
    [355,-28,93,121,.71,234,1.68],[-309,583,144,148,2.05,314,1.93],
  ]},
  brooklyn:{waterline:waterline-promenade,sails:false,paths:[
    [227,46,138,60,3.84,143,1.66],[-216,-96,105,53,2.08,132,1.95],
    [194,-175,133,36,1.02,167,1.35],
  ]},
  eiffel:{waterline:-7,sails:false,paths:[
    [-184,-245,104,23,.53,174,1.12],[181,-264,101,28,2.3,158,1.36],
  ]},
}

function boat(sails:boolean) {
  const pos:number[]=[],color:number[]=[],glow:number[]=[]
  const c=new Color(),white=0xfff6dc,navy=0x174160,ice=0xc7edec,tan=0xb69876
  function panel(a:Point3,b:Point3,d:Point3,e:Point3,col:number,light=0) {
    c.setHex(col)
    for(const p of [a,b,d,d,e,a]) {
      pos.push(...p)
      color.push(c.r,c.g,c.b)
      glow.push(light)
    }
  }
  function cabin(x:number,y:number,z:number,w:number,h:number,d:number,col:number,light=0) {
    const p=(u:number,v:number,l:number):Point3=>[x+u*w/2,y+v*h/2,z+l*d/2]
    for (const s of [-1,1]) {
      panel(p(s,-1,s),p(s,-1,-s),p(s,1,-s),p(s,1,s),col,light)
      panel(p(-s,-1,s),p(s,-1,s),p(s,1,s),p(-s,1,s),col,light)
    }
    panel(p(-1,1,1),p(1,1,1),p(1,1,-1),p(-1,1,-1),col,light)
  }
  const stations=[[-6.4,.07,1.46],[-4.37,1.08,1.17],[-2.4,1.74,1.1],[1,1.89,1.01],[4.36,1.63,1.06],[5.28,1.36,1.11]]
  for(const side of [-1,1]) {
    const at=(i:number,k:number):Point3=>{
      const [z,w,h]=stations[i]
      return [side*w*[.32,.81,1,1.02,0][k],[-1.1,.12,h-.12,h,h][k],z+(k===0?.53:0)]
    }
    for(let i=1;i<stations.length;i++) for(let k=0;k<4;k++) {
      panel(at(i-1,k),at(i-1,k+1),at(i,k+1),at(i,k),[0x26334a,navy,white,tan][k])
    }
    const z=stations.length-1
    panel(at(z,0),at(z,3),at(z,4),[0,-1,5.28],navy)
    // Broken patches of foam extend behind the moving stern.
    for(let i=0;i<24;i++){
      const u=side*(1.53+i*.121),v=i*.45+4.71,w=.18+.29*Math.sin(i)**2
      panel([u,.078,v],[u+w,.081,v+.09],[u+w+.13,.073,v+.37],[u+.11,.076,v+.44],ice,.21)
    }
  }
  if (sails) {
    cabin(0,1.31,0,2.46,.54,4.43,white)
    cabin(0,1.76,0,2.13,.37,3.88,navy,.29)
    cabin(0,1.96,0,2.43,.14,4.01,white)
    cabin(0,8.53,-.71,.16,14.7,.22,navy)
    cabin(0,15.94,-.71,.27,.32,.27,0xffca66,6)
    cabin(0,2.61,1.81,.17,.18,5.01,navy)
    // Curved mainsail and overlapping foresail, not a crossed sprite.
    for(const side of [-1,1]) {
      const at=(u:number,v:number):Point3=>[
        .96*Math.sin(u*Math.PI)*Math.sqrt(1-v)+.65*u*(1-v),
        (side<0?1.57:2.69)+v*(side<0?13.4:12.99),
        -.71+side*u*(1-v)*(side<0?5.25:4.83),
      ]
      for (let i=0;i<7;i++) for(let j=0;j<13;j++) {
        const a=i/7,b=(i+1)/7,y=j/13,l=(j+1)/13
        panel(at(a,y),at(b,y),at(b,l),at(a,l),j===10?(side<0?0xe39248:0x426a88):white,.12)
      }
    }
  } else {
    cabin(0,1.46,.25,3.19,1.12,8.23,white)
    cabin(0,2.52,.32,3.16,1.24,8.07,0x3d7185,1.18)
    cabin(0,3.22,.37,3.47,.21,8.63,white)
    for(let i=-4;i<=4;i++) cabin(0,2.45,.29+.94*i,3.23,1.41,.093,white)
    cabin(0,3.91,-1.85,2.46,1.2,2.01,0x39697b,.96)
    cabin(0,4.56,-1.8,2.81,.18,2.63,white)
    cabin(0,4.04,2.48,1,1.51,.98,0xdc773b)
    cabin(0,5.49,-.41,.1,2.04,.11,white)
    cabin(0,6.5,-.41,.27,.28,.27,0xfb6541,6.3)
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new BufferAttribute(new Float32Array(pos),3))
  g.setAttribute('color',new BufferAttribute(new Float32Array(color),3))
  g.setAttribute('navigationLight',new BufferAttribute(new Float32Array(glow),1))
  g.computeVertexNormals()
  return g
}

export function flotilla(group:Group,key:Sight['id']) {
  const site=waterways[key]
  if (!site) return
  const material=new MeshLambertMaterial({side:DoubleSide,vertexColors:true})
  const night={value:1}
  material.onBeforeCompile=shader=>{
    shader.uniforms.uMarina=night
    shader.vertexShader='attribute float navigationLight; varying float vSailGlow;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\n vSailGlow=navigationLight;')
    shader.fragmentShader='uniform float uMarina; varying float vSailGlow;\n'+shader.fragmentShader
      .replace('#include <opaque_fragment>',`
        outgoingLight+=diffuseColor.rgb*vSailGlow*uMarina;
        #include <opaque_fragment>`)
      .replace('#include <fog_fragment>',`
        #ifdef USE_FOG
          gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,1.-exp(-.18*pow(vFogDepth*fogDensity,2.)));
        #endif`)
  }
  const {paths,waterline}=site
  const mesh=new InstancedMesh(boat(site.sails),material,paths.length)
  mesh.name=site.sails?'Sailing club':'River ferries'
  mesh.frustumCulled=false
  mesh.instanceMatrix.setUsage(DynamicDrawUsage)
  mesh.layers.enable(1)
  group.add(mesh)
  const matrix=new Matrix4(),angles=new Euler(0,0,0,'YXZ')
  let time=0
  return {
    update(dt:number,factor:number) {
      time+=dt
      night.value=factor
      for (let i=0;i<paths.length;i++) {
        const [x,z,a,b,p,period,s]=paths[i]
        const u=p+time*Math.PI*2/period
        const yaw=Math.atan2(a*Math.sin(u),-b*Math.cos(u))
        angles.set(.006*Math.cos(time*.73+i),yaw,.013*Math.sin(1.46*time+i))
        matrix.makeRotationFromEuler(angles)
        matrix.multiplyScalar(s)
        matrix.elements[15]=1
        matrix.setPosition(x+a*Math.cos(u),waterline+.038*Math.sin(time*1.57+i),z+b*Math.sin(u))
        mesh.setMatrixAt(i,matrix)
      }
      mesh.instanceMatrix.needsUpdate=true
    },
    dispose() {
      mesh.removeFromParent()
      mesh.dispose()
      mesh.geometry.dispose()
      material.dispose()
    },
  }
}
