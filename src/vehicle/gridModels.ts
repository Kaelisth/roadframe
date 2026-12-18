import { BufferAttribute, BufferGeometry, Color, DoubleSide, MeshStandardMaterial, Vector4, type Texture } from 'three'
import { frontAxle,rearAxle,frontTrack,rearTrack,frontWidth,rearWidth } from './singleSeater'
import { numbered } from './competitionPlates'
import { merge } from '../visuals/shapes'
import type { Competitor } from '../game/race'
import { AXLES,WHEEL_RADIUS,makeBodywork,wheelGeometry } from './coachwork'

export const gridModels=['s72','r4','apex'] as const

function assemble(body:BufferGeometry[],wheel:BufferGeometry,lod?:Uint16Array[],open=false){
  for(const axle of open?[frontAxle,rearAxle]:AXLES)for(const side of [-1,1]){
    const front=axle<0
    const half=open?front?frontTrack:rearTrack:front?.839:.877
    const scale=open?front?frontWidth:rearWidth:1
    body.push(wheel.clone().scale(scale,1,1).rotateY(side<0?Math.PI:0).translate(side*half,WHEEL_RADIUS,axle))
  }
  wheel.dispose()
  body.forEach((g,i)=>g.setAttribute('surfaceId',new BufferAttribute(
    new Uint8Array(g.getAttribute('position').count).fill(Math.min(6,i)),1)))
  const geometry=merge(body)
  if(lod){
    const near=geometry.index!,count=near.count
    const lists=body.map((_,i)=>lod[Math.min(6,i)])
    const size=lists.reduce((n,ar)=>n+ar.length,count)
    const Index=geometry.getAttribute('position').count>65535?Uint32Array:Uint16Array
    const combined=new Index(size)
    combined.set(near.array)
    let pos=count,base=0
    lists.forEach((list,i)=>{
      for(const id of list)combined[pos++]=base+id
      base+=body[i].getAttribute('position').count
    })
    geometry.setIndex(new BufferAttribute(combined,1))
    geometry.setDrawRange(0,count)
    geometry.userData.full=count
  }
  geometry.computeBoundingSphere()
  geometry.boundingSphere!.radius+=.24
  return geometry
}

/** The failure path uses the same source panels. It has no dependency
 * on an external decoder or on the availability of gzip in the browser. */
export function unpackGrid(raw?:ArrayBuffer,open=false){
  if(!raw&&open){
    const p=makeBodywork('f6',1,true)
    return [assemble([p.paint,p.glass,p.trim,p.metal,p.head,p.rear],wheelGeometry('f6'),undefined,true)]
  }
  if(!raw)return gridModels.map((model,id)=>{
    const body=makeBodywork(model,1,false)
    return assemble([body.paint,body.glass,numbered(body.trim,id),body.metal,body.head,body.rear],wheelGeometry(model))
  })
  const bytes=new DataView(raw)
  if(bytes.getUint32(0)!==0x47524944||bytes.getUint8(4)!==(open?70:50))throw Error('Grid version')
  let cursor=5
  const read=(lod:Uint16Array[])=>{
    const count=bytes.getUint16(cursor,true),indices=bytes.getUint32(cursor+2,true)
    const reduced=bytes.getUint32(cursor+6,true)
    cursor+=10
    if(!count||!indices||indices%3||reduced%3||indices+reduced>400000||cursor+count*12+(indices+reduced)*2>raw.byteLength)
      throw Error('Grid size')
    const position=new Float32Array(count*3),normal=new Int8Array(count*3)
    const color=new Uint8Array(count*3),index=new Uint16Array(indices)
    for(let i=0;i<count;i++,cursor+=12) for(let k=0;k<3;k++){
      position[i*3+k]=bytes.getInt16(cursor+k*2,true)/8192
      normal[i*3+k]=bytes.getInt8(cursor+6+k)
      color[i*3+k]=bytes.getUint8(cursor+9+k)
    }
    const low=new Uint16Array(reduced)
    lod.push(low)
    for(const list of [index,low])for(let i=0;i<list.length;i++,cursor+=2){
      list[i]=bytes.getUint16(cursor,true)
      if(list[i]>=count)throw Error('Grid index')
    }
    const geometry=new BufferGeometry()
    geometry.setIndex(new BufferAttribute(index,1))
    geometry.setAttribute('position',new BufferAttribute(position,3))
    geometry.setAttribute('normal',new BufferAttribute(normal,3,true))
    geometry.setAttribute('color',new BufferAttribute(color,3,true))
    return geometry
  }
  const result=Array.from({length:open?1:gridModels.length},()=>{
    const lod:Uint16Array[]=[]
    return assemble(Array.from({length:6},()=>read(lod)),read(lod),lod,open)
  })
  if(cursor!==raw.byteLength)throw Error('Grid length')
  return result
}

/** One draw per visible rival, including both axles and the brake lights.
 * The GPU turns each animated wheel about its own axle before pitching the
 * shell. No transparent glazing or alpha blend required on the course. */
export function gridFinish(id:Competitor,badges:Texture,baked:boolean,open=false){
  const material=new MeshStandardMaterial({vertexColors:true,side:DoubleSide,metalness:.55,roughness:.23})
  const motion=new Vector4(),light=new Vector4(0,0,1,+baked)
  const paint=new Color([0xffb415,0x00c5a1,0xe91048][id])
  material.name='Road Cup · lacquer and optics'
  material.onBeforeCompile=shader=>{
    shader.uniforms.uMotion={value:motion}
    shader.uniforms.uLight={value:light}
    shader.uniforms.uOpen={value:open}
    shader.uniforms.uTeam={value:paint}
    shader.uniforms.uId={value:id}
    shader.uniforms.uRoundels={value:badges}
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
        attribute float surfaceId;
        varying float vFinish;
        varying vec3 vPoint;
        uniform vec4 uMotion;
        uniform bool uOpen;
        mat2 swivel(float a){
          float s=sin(a),c=cos(a);
          return mat2(c,s,-s,c);
        }`)
      .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
        vFinish=surfaceId;
        vPoint=position;
        vec3 panel=position;
        if(surfaceId>5.5){
          bool front=panel.z<0.;
          vec3 pivot=vec3(sign(panel.x)*(front?.839:.877),.365,front?-1.34:1.33);
          if(uOpen)pivot=vec3(sign(panel.x)*(front?${frontTrack}:${rearTrack}),${WHEEL_RADIUS},front?${frontAxle}:${rearAxle});
          panel-=pivot;
          mat2 spin=swivel(uMotion.x);
          panel.yz=spin*panel.yz;
          objectNormal.yz=spin*objectNormal.yz;
          if(front){
            mat2 steer=swivel(uMotion.y);
            panel.xz=steer*panel.xz;
            objectNormal.xz=steer*objectNormal.xz;
          }
          panel+=pivot;
        }else{
          mat2 lean=swivel(uMotion.z),pitch=swivel(uMotion.w);
          panel.y-=.39;
          panel.xy=lean*panel.xy;
          panel.yz=pitch*panel.yz;
          panel.y+=.39;
          objectNormal.xy=lean*objectNormal.xy;
          objectNormal.yz=pitch*objectNormal.yz;
        }`)
      .replace('#include <begin_vertex>','vec3 transformed=panel;')
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        varying float vFinish;
        varying vec3 vPoint;
        uniform vec3 uTeam;
        uniform bool uOpen;
        uniform vec4 uLight;
        uniform float uId;
        uniform sampler2D uRoundels;
        float line(float distance, float radius){
          float w=clamp(.62*fwidth(distance),.001,.066);
          return 1.-smoothstep(radius-w,radius+w,abs(distance));
        }`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        // The coverage ramp is restricted to a near overlap or a retiring
        // car. Keep the correctly sorted opaque depth everywhere else.
        if(uLight.z<.999 && uLight.z<fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00583)))))discard;
        diffuseColor.rgb*=mix(vec3(1.),diffuseColor.rgb,uLight.w);
        float r=.48,m=.19;
        if(vFinish<.5){
          r=.212;m=.55;
          float h=vPoint.y,x=abs(vPoint.x),z=vPoint.z;
          vec3 white=vec3(.92,.904,.827),ink=vec3(.006,.011,.022),lacquer=uTeam;
          if(uOpen){
            float arc=h+.092*z-.122*x-.412;
            if(z>1.66) {
              float stripe=x>.51?h-.64*z+.406:h-.12*x;
              lacquer=mix(ink,uTeam,smoothstep(-.006,.006,x>.51?stripe:stripe-.972));
              lacquer=mix(lacquer,white,line(stripe-(x>.51?.028:.987),.01));
            }else if(z<-.68 && x<.326) {
              float pip=x-.061-.037*(z+1.85);
              lacquer=mix(ink,uTeam,smoothstep(.01,.016,pip));
              lacquer=mix(lacquer,white,line(pip-.022,.008));
            }else if(x>.3) {
              lacquer=mix(ink,uTeam,smoothstep(.036,.042,arc));
              lacquer=mix(lacquer,white,line(arc-.055,.019));
            }else if(h>.796&&z>.44){
              float stripe=h+.58*z-1.49;
              lacquer=mix(uTeam,ink,smoothstep(-.009,.009,stripe));
              lacquer=mix(lacquer,white,line(stripe+.045,.011));
            }
          }else if(uId<.5){
            // Sol wears a pair of offset rally stripes and double sill tape.
            float decal=abs(vPoint.x+.082)-.122;
            float pin=abs(decal)-.112;
            if(h>.55){
              lacquer=mix(lacquer,ink,line(decal,.091));
              lacquer=mix(lacquer,white,line(pin,.007));
            }
            if(x>.69){
              lacquer=mix(lacquer,ink,line(h-.321,.066));
              lacquer=mix(lacquer,white,line(h-.32,.011));
            }
          }else if(uId<1.5){
            float d=.61*z+1.18*h+.24*x;
            lacquer=mix(white,lacquer,smoothstep(.26,.31,d));
            lacquer=mix(lacquer,ink,line(d-1.4,.142));
            lacquer=mix(lacquer,vec3(.87,.98,.034),line(d-1.598,.041));
            lacquer=mix(lacquer,ink,line(x-.37,.059)*step(z,-.871));
          }else{
            float arc=z-1.17*h+.24*x;
            lacquer=mix(lacquer,ink,line(arc+.851,.202)*smoothstep(.54,.78,x));
            lacquer=mix(lacquer,white,line(arc+.616,.022)*smoothstep(.54,.78,x));
            if(h>.61 && x<.63){
              lacquer=mix(lacquer,ink,line(vPoint.x-.261,.161));
              lacquer=mix(lacquer,vec3(.978,.224,.111),line(vPoint.x-.052,.022));
            }
          }
          // Use the front quarter of each door for a competition plate,
          // plus a small bonnet roundel. UV orientation is mirrored by side.
          bool side=x>.72 && abs(z)<.68;
          vec2 st=side?vec2(-sign(vPoint.x)*(z+.08),.612-h)*vec2(1.94,2.74):
            vec2(-vPoint.x-.325,z+1.49)*vec2(2.81,3.37);
          if(uOpen){
            side=(z>.574&&h>.756)||(x>.486&&z<.765);
            st=z>1.65?vec2(vPoint.x*3.63,(1.053-h)*6.7):
              h>.756?vec2((1.283-z)*sign(vPoint.x)*3.19,(.979-h)*3.92):
              vec2((.042-z)*sign(vPoint.x)*3.12,(.494-h)*4.98);
          }
          st+=.5;
          if((side || (!uOpen && h>.56 && z<-.84)) && all(lessThan(abs(st-.5),vec2(.5)))){
            vec4 badge=texture2D(uRoundels,vec2(st.x,1.-(uId+st.y)/3.));
            lacquer=mix(lacquer,badge.rgb,badge.a);
          }
          diffuseColor.rgb*=lacquer;
        }else if(vFinish<1.5){
          r=.106;m=.32;
          diffuseColor.rgb=vec3(.012,.024,.037)*(.47+.6*vPoint.y);
        }else if(vFinish>5.5){
          float tyre=length(vec2(vPoint.y-.365,vPoint.z-(vPoint.z<0.?-1.34:1.33)));
          if(uOpen){
            tyre=length(vec2(vPoint.y-.365,vPoint.z-(vPoint.z<0.?${frontAxle}:${rearAxle})));
            diffuseColor.rgb+=line(tyre-.333,.005)*uTeam*.93;
          }
          m=tyre>.241?.036:.59;
          r=tyre>.241?.77:.29;
        }else if(vFinish>2.5){r=.26;m=.63;}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=r;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=m;')
      .replace('#include <opaque_fragment>',`
        if(vFinish<.5){
          float edge=1.-abs(dot(normal,normalize(vViewPosition)));
          outgoingLight+=diffuseColor.rgb*(.24*uLight.x+.23*edge*edge);
        }else if(vFinish>3.5 && vFinish<5.5){
          vec3 nose=uId<.5?vec3(1.,.802,.506):vec3(.78,.91,1.);
          vec3 lamp=vFinish<4.5?nose*(1.+uLight.x*3.34):
            vec3(1.,.008,.014)*(1.95+2.5*uLight.x+10.*uLight.y);
          outgoingLight=diffuseColor.rgb*lamp;
        }
        #include <opaque_fragment>`)
  }
  return {material,motion,light}
}
