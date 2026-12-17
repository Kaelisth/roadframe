import {
  Color, Group, InstancedBufferAttribute, InstancedMesh, MeshStandardMaterial,
  PlaneGeometry,
} from 'three'

/** A row of display cases has two layers. Physical cabinets and lamps sit
 * in front of this back wall. Behind the cases each pane has a deep room.
 * Trace the far slab of the box in the window's own metre coordinates. */
export class Showroom {
  private readonly matrix:number[]=[]
  private readonly tints:number[]=[]
  private readonly sizes:number[]=[]
  private readonly covers:number[]=[]
  private readonly tint=new Color()

  pane(x:number,y:number,z:number,yaw:number,w:number,h:number,hex:number,depth:number,light:number,cover=false) {
    const c=Math.cos(yaw),s=Math.sin(yaw)
    this.matrix.push(w*c,0,-w*s,0,0,h,0,0,s,0,c,0,x,y,z,1)
    this.tints.push(...this.tint.setHex(hex).toArray())
    this.sizes.push(w,h,depth,light)
    if(cover)this.covers.push(w*c,0,-w*s,0,0,h,0,0,s,0,c,0,x+s*.647,y,z+c*.647,1)
  }

  join(root:Group,near:Group) {
    const g=new PlaneGeometry()
    g.setAttribute('room',new InstancedBufferAttribute(new Float32Array(this.sizes),4))
    const m=new MeshStandardMaterial({roughness:.226,metalness:.53})
    const dark={value:1}
    m.name='Shibuya · tinted rooms'
    m.onBeforeCompile=s=>{
      s.uniforms.uRoomNight=dark
      const v='flat varying vec4 vRoom; varying vec3 vViewer; varying vec2 vWindow;'
      s.vertexShader=s.vertexShader
        .replace('#include <common>',`#include <common>
          attribute vec4 room;
          ${v}`)
        .replace('#include <begin_vertex>',`#include <begin_vertex>
          mat4 w= modelMatrix * instanceMatrix;
          vec3 eye=cameraPosition-(w*vec4(position,1.)).xyz;
          vViewer=vec3(dot(eye,normalize(w[0].xyz)),eye.y,dot(eye,normalize(w[2].xyz)));
          vWindow=(uv-.5)*room.xy;
          vRoom=room;`)
      s.fragmentShader=s.fragmentShader
        .replace('#include <common>',`#include <common>
          uniform float uRoomNight;
          ${v}
          vec3 roomRadiance(vec3 wall){
            vec3 view=normalize(vViewer);
            // Positive room Z points through the glass, away from the viewer.
            vec3 ray=vec3(-view.xy,max(.001,view.z));
            vec3 side=vec3(mix(-.5*vRoom.xy,.5*vRoom.xy,step(vec2(0.),ray.xy))-vWindow,vRoom.z);
            vec3 lengthTo=abs(side)/max(vec3(.00001),abs(ray));
            float dist=min(lengthTo.x,min(lengthTo.y,lengthTo.z));
            vec3 hit=vec3(vWindow,0.)+ray*dist;
            bool top=dist==lengthTo.y;
            vec2 p=top?hit.xz:vec2(dist==lengthTo.x?hit.z:hit.x,hit.y+vRoom.y*.5);
            vec3 amber=mix(vec3(.96,.46,.204),vec3(1.,.843,.586),step(.62,vRoom.w));
            float lamp=vRoom.w*(.46+1.38*uRoomNight);
            float ceiling=step(0.,hit.y);
            float warm=top?mix(.036,.3,ceiling):mix(.044,.29,smoothstep(.45,vRoom.y,p.y));
            vec3 lit=amber*warm;
            vec2 grid=fract(p/vec2(2.6,2.2)+.5)-.5;
            if(top){
              vec2 b=1.-smoothstep(vec2(.37,.028),vec2(.39,.057),abs(grid));
              lit+=ceiling*b.x*b.y*amber*3.15;
              lit+=.04*ceiling*step(.24,fract(p.y*1.38));
            }else{
              float shelf=1.-smoothstep(.01,.034,abs(fract(p.y/.375+.5)-.5));
              float row=step(.04,fract(p.x*.71))*step(p.y,2.17);
              float r=fract(dot(floor(p*vec2(10.,2.6667)),vec2(1.414,.746)));
              vec3 binding=mix(amber.bgr,amber*1.2,r);
              lit+=row*(shelf*amber*.23+binding*(.09+.13*r)*(1.-shelf));
              lit*=mix(.14,1.,step(.019,fract(p.x/2.76)));
              lit+=amber*.34*smoothstep(.66,1.,p.y/vRoom.y);
            }
            float edge=min(vRoom.x*.5-abs(vWindow.x),vRoom.y*.5-abs(vWindow.y));
            float fresnel=.11+.76*pow(1.-clamp(view.z,0.,1.),3.);
            float air=.74+.26*exp(-.66*dist);
            vec3 pane=mix(wall*vec3(.19,.27,.4),lit*lamp,air);
            return pane*(1.-fresnel)*mix(.31,1.,smoothstep(0.,.19,edge));
          }`)
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          totalEmissiveRadiance += roomRadiance(diffuseColor.rgb);`)
    }
    const mesh=new InstancedMesh(g,m,this.sizes.length/4)
    mesh.instanceMatrix.array.set(this.matrix)
    mesh.instanceColor=new InstancedBufferAttribute(new Float32Array(this.tints),3)
    mesh.name='Shibuya · shop interiors'
    mesh.layers.enable(1)
    mesh.receiveShadow=true
    mesh.computeBoundingSphere()
    root.add(mesh)
    const pane=new PlaneGeometry()
    const cover=new MeshStandardMaterial({color:0x627987,transparent:true,opacity:.17,depthWrite:false,
      metalness:.68,roughness:.108})
    cover.name='Storefront · plate glass'
    cover.onBeforeCompile=shader=>{
      shader.uniforms.uEvening=dark
      shader.fragmentShader='uniform float uEvening;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
        vec3 direction=normalize(vViewPosition);
        vec3 reflected=inverseTransformDirection(reflect(-direction, normal), viewMatrix);
        float f=pow(1.-saturate(dot(direction,normal)),3.);
        vec2 b=vec2(atan(reflected.z,reflected.x)*5.,reflected.y*12.);
        float haze=1.-smoothstep(.07,.46,length(fwidth(b)));
        vec2 frame=abs(fract(b)-.5);
        vec2 pane=1.-smoothstep(vec2(.33,.19),vec2(.402,.32),frame);
        vec2 cell=floor(b);
        float glow=fract(sin(dot(cell,vec2(7.12,54.87)))*890.12);
        float skyline=smoothstep(-.105,.061,reflected.y)*(1.-smoothstep(.35,.75,reflected.y));
        outgoingLight+=pane.x*pane.y*skyline*haze*mix(vec3(.119,.189,.29),vec3(.99,.664,.28)*uEvening,step(.68,glow));
        outgoingLight+=vec3(.207,.33,.51)*smoothstep(.03,.79,reflected.y);
        diffuseColor.a=clamp(.186+.44*f,0.,1.);
        #include <opaque_fragment>`)
    }
    const windows=new InstancedMesh(pane,cover,this.covers.length/16)
    windows.instanceMatrix.array.set(this.covers)
    windows.computeBoundingSphere()
    windows.name='Arcade glass · reflections'
    near.add(windows)
    return {
      light(v:number){dark.value=v},
      dispose(){
        windows.removeFromParent();windows.dispose();pane.dispose();cover.dispose()
        mesh.removeFromParent();mesh.dispose();g.dispose();m.dispose()
      }
    }
  }
}
