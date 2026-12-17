import { shadowFor } from './caster'
import {
  BufferGeometry, Color, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group,
  InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshLambertMaterial, type Camera,
} from 'three'
import { plant } from './soilShade'
import { foothold } from '../map/foothold'
import { atMile,type Habitat } from '../map/habitat'
import type { Grade } from '../map/grade'
import { vegetationAt } from '../map/terrainDecode'
import { mountainHaze } from './aerial'
import { leafTexture } from './foliage'
import { seeds } from './groves'
import { Understory } from './understory'
import { scenicSigns } from './scenicSigns'
import { Structure,type Point3 } from './structure'

/** A waxy rosette with folded, recurving leaves. The last ring is dry at
 * the tips. Only the nearby form carries the stalk and seed pods. */
export function soapweed(near:boolean) {
  const points:number[]=[],triangles:number[]=[],rgb:number[]=[]
  const random=seeds(96,44)
  const color=new Color()
  const add=(a:Point3,tint:number,lum:number)=>{
    points.push(...a)
    color.setHex(tint).multiplyScalar(lum)
    rgb.push(color.r,color.g,color.b)
    return points.length/3-1
  }
  const size=near?46:11
  for(let i=0;i<size;i++){
    const edge=i/size
    const theta=i*2.39996323+random()*.32,c=Math.cos(theta),s=Math.sin(theta)
    const length=.75+.48*random()
    const reach=(.082+.53*edge)*length
    const shade=edge>.81?0xc79955:edge>.54?0x8b985c:0x92ac82
    const light=.6+.6*random()
    const point=(d:number,w:number,lift=0):Point3=>[
      c*(.042+d*reach)-s*w,
      -.081+d*length*(1.15-.39*edge)-edge*length*.72*d**3+.11*edge+lift,
      s*(.042+d*reach)+c*w,
    ]
    const base=add(point(0,0),0x675630,.19)
    const width=(near?.035:.105)*(.71+.49*random())
    const l=add(point(.53,-width),shade,.59*light)
    const r=add(point(.53,width),shade,.76*light)
    const tip=add(point(1,.013),edge>.7?0xe4be7b:shade,1.21*light)
    if(!near){triangles.push(base,r,l,l,r,tip);continue}
    const fold=add(point(.46,0,.034),shade,light)
    triangles.push(base,fold,l,base,r,fold,l,fold,tip,fold,r,tip)
  }
  if(near){
    for(let i=0;i<5;i++){
      const a=i*Math.PI*.4,b=a+Math.PI*.4
      const stalk=(angle:number,y:number)=>add([.017*Math.cos(angle)+.036*y,y,.017*Math.sin(angle)],0xb7a05f,.9)
      const x=stalk(a,.24),y=stalk(b,.24),v=stalk(b,1.86),u=stalk(a,1.86)
      triangles.push(x,y,u,u,y,v)
    }
    for(let j=0;j<25;j++){
      const y=1.24+.024*j,c=Math.cos(2.4*j),s=Math.sin(2.4*j),d=.175-.0048*j
      const u=add([.036*y,y,0],0xa89760,.6)
      const v=add([.036*y+d*c-.016*s,y+.068,d*s+.016*c],0xe0c982,1.13)
      const w=add([.036*y+d*c+.016*s,y+.068,d*s-.016*c],0xe0c982,1.23)
      const tip=add([.036*y+d*c,y+.159,d*s],0xffedc8,1.45)
      triangles.push(u,v,w,w,v,tip)
    }
  }
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(points,3))
  geometry.setAttribute('color',new Float32BufferAttribute(rgb,3))
  geometry.setIndex(triangles)
  geometry.computeVertexNormals()
  return geometry
}

/** Both hands of the fence run roughly parallel to the surveyed road.
 * Break at junctions rather than stringing wire across a turnout. */
function rangeFence(group:Group,sheet:Habitat,grade:Grade){
  const c=new Structure()
  const wire:number[]=[],indices:number[]=[]
  for(const line of sheet.roads){
    if(!line.main)continue
    for(const side of [-1,1]){
      const off=side*(side===1?32.8:26.9)
      const random=seeds(Math.round(line.length),side)
      const count=Math.ceil(line.length/13)
      let last:Point3|undefined
      for(let i=0;i<count;i++){
        const p=atMile(line,line.length*(i+.5)/count,off)
        const {x,z}=p
        if(sheet.margin(x,z)<10 || Math.max(Math.abs(x),Math.abs(z))>3728){
          last=undefined
          continue
        }
        const y=foothold(grade,x,z,true),h=y+1.14
        const w=i%9===0?.182:.107
        c.beam([x,y-.26,z],[x+(random()-.5)*.14,h+.13+.13*random(),z],w,w*.8,random()>.54?0x705742:0x564236)
        if(last&&Math.hypot(last[0]-x,last[2]-z)<22){
          const [a,b,d]=last
          for(const shift of [0,.39,.74]){
            const k=wire.length/3
            wire.push(a,b-shift,d,x,h-shift,z,x,h-shift-.021,z,a,b-shift-.021,d)
            indices.push(k,k+1,k+2,k,k+2,k+3)
          }
        }
        last=[x,h,z]
      }
      for(let j=39+random()*16;j<line.length;j+=83.5){
        const {x,z,dx,dz}=atMile(line,j,side*(line.half+.987))
        if(sheet.margin(x,z)<.61 || Math.max(Math.abs(x),Math.abs(z))>3740)continue
        const y=grade.ground(x,z),a=Math.atan2(dx,dz)
        c.box(x,y+.51,z,.14,1.54,.06,0x87695c,0,0,a)
        c.box(x,y+1.21,z,.151,.216,.072,0xf5edcc,0,0,a)
        c.box(x,y+1.216,z,.104,.14,.08,0xffac48,.32,0,a)
      }
    }
  }
  const poles=c.join(group,true)
  const mat=new MeshLambertMaterial({side:DoubleSide,color:0x80624b})
  mat.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',mountainHaze)}
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(wire,3))
  g.setIndex(indices)
  g.computeVertexNormals()
  const strands=new Mesh(g,mat)
  strands.name='Range wire'
  group.add(strands)
  return {light:poles.light,dispose(){poles.dispose();strands.removeFromParent();g.dispose();mat.dispose()}}
}

/** OSM ribbons below the streamed surface extend US 163 into the distance.
 * No physics or traffic ever registers against this far-only geometry. */
export function desertRoad(sheet:Habitat,grade:Grade){
  const positions:number[]=[],across:number[]=[],index:number[]=[]
  for(const line of sheet.roads){
    if(!line.main)continue
    for(const s of line.spans){
      const count=Math.ceil(s.length/4)
      for(let i=0;i<=count;i++){
        const d=(s.length+.56)*(i/count)-.28
        const k=positions.length/3
        for(const t of [-4.95,4.95]){
          const x=s.x+s.dx*d+s.dz*t,z=s.z+s.dz*d-s.dx*t
          const y=grade.ground(x,z)
          across.push(t)
          positions.push(x,y+.128,z)
        }
        if(i)index.push(k-2,k,k-1,k-1,k,k+1)
      }
    }
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(positions,3))
  g.setAttribute('across',new Float32BufferAttribute(across,1))
  g.setIndex(index)
  g.computeVertexNormals()
  const mat=new MeshLambertMaterial({color:0x525c65,side:DoubleSide})
  mat.onBeforeCompile=s=>{
    s.vertexShader='attribute float across; varying float vAcross;\n'+s.vertexShader.replace('#include <project_vertex>',`
      vAcross=across;
      #include <project_vertex>
      gl_Position.z=min(gl_Position.z,gl_Position.w*.999988-.344);`)
    s.fragmentShader='varying float vAcross;\n'+s.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        float lateral=abs(vAcross);
        float aa=clamp(.59*fwidth(vAcross),.011,2.);
        float paint=1.-smoothstep(.069-min(.069,aa),.069+aa,abs(lateral-.133));
        float stripe=1.-smoothstep(.076-min(.076,aa),.076+aa,abs(lateral-4.57));
        float tracks=1.-smoothstep(.14,.43+aa,abs(abs(lateral-2.4)-.82));
        diffuseColor.rgb*=1.-.148*tracks;
        diffuseColor.rgb+=min(1.,.128/aa)*(vec3(.82,.46,.056)*paint+vec3(.72)*stripe);
      `)
      .replace('#include <fog_fragment>',`
        #ifdef USE_FOG
          if(vFogDepth<438.)discard;
          float optical=vFogDepth*(.071*fogDensity+max(0.,fogDensity-.00305)*.63);
          gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,1.-exp(-optical));
        #endif`)
  }
  const ribbon=new Mesh(g,mat)
  ribbon.name='US 163 · highway beyond the streaming window'
  ribbon.frustumCulled=false
  ribbon.layers.enable(1)
  return ribbon
}

/** Saltbush is low and asymmetrical. Intersecting five-sided fans
 * overlap at ground level, with a brighter top and cool, dusty stems. */
export function saltbush() {
  const xyz:number[]=[],rgb:number[]=[],t:number[]=[]
  const vertex=(x:number,y:number,z:number,l:number)=>{
    xyz.push(x,y,z);rgb.push(l,.94*l,.81*l)
    return xyz.length/3-1
  }
  const random=seeds(29,135)
  for(let i=0;i<3;i++) {
    const dir=i*2.31
    const x=.32*Math.cos(dir),z=.227*Math.sin(dir),r=.52-.065*i
    const h=i===0?.69:i===1?.513:.396
    const peak=vertex(x-.04,h,z+.061,1.13)
    for(let j=0;j<5;j++){
      const a=j*1.256637+dir,d=r*(.83+.27*random())
      vertex(x+d*Math.cos(a),h*(.26+.48*random()),z+d*Math.sin(a),.34+.44*random())
    }
    const low=vertex(x*.62,-.286,z*.7,.086)
    for(let j=0;j<5;j++){
      const u=peak+1+j,v=peak+1+(j+1)%5
      t.push(peak,v,u,low,u,v)
    }
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(xyz,3))
  g.setAttribute('color',new Float32BufferAttribute(rgb,3))
  g.setIndex(t)
  g.computeVertexNormals()
  return g
}

function rosettes(parent:Group,sheet:Habitat,grade:Grade){
  const mat=new MeshLambertMaterial({vertexColors:true,side:DoubleSide})
  mat.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',mountainHaze)}
  const bands=[0,1,2].map(lod=>{
    const near=lod===0
    const mesh=new InstancedMesh(lod===2?saltbush():soapweed(near),mat,near?48:lod===2?2950:1450)
    mesh.name=lod===2?'Saltbush · dry scrub':near?'Soapweed · seeds and folded leaves':'Soapweed · rosettes'
    mesh.frustumCulled=false
    mesh.instanceColor=new InstancedBufferAttribute(new Float32Array(mesh.count*3),3).setUsage(DynamicDrawUsage)
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.layers.enable(1)
    plant(mesh,lod===2?.907:.544,lod===2?174:158)
    mesh.receiveShadow=true
    mesh.castShadow=near
    if(near)mesh.customDepthMaterial=shadowFor(mat)
    mesh.count=0
    parent.add(mesh)
    return mesh
  })
  let atX=Infinity,atZ=Infinity,oldHigh=false,dx=0,dz=0
  const pose=new Matrix4(),color=new Color()
  return {
    update(camera:Camera,high:boolean){
      const skip=camera.layers.isEnabled(2)
      for(const b of bands)b.visible=!skip&&b.count>0
      if(skip)return
      const m=camera.matrixWorld.elements,k=parent.scale.x
      const x=(m[12]-parent.position.x)/k,z=(m[14]-parent.position.z)/k
      if(high===oldHigh&&(x-atX)**2+(z-atZ)**2<25 && (dx+m[8])**2+(dz+m[10])**2<.014)return
      atX=x;atZ=z;dx=-m[8];dz=-m[10];oldHigh=high
      for(const b of bands)b.count=0
      const far=high?472:203
      const blocks=Math.ceil(far/36)
      const cone=.42+.99/Math.max(.125,camera.projectionMatrix.elements[0])
      const i0=Math.floor(x/36),j0=Math.floor(z/36)
      for(let shell=0;shell<=blocks;shell++)for(let i=-shell;i<=shell;i++)for(let j=-shell;j<=shell;j++){
        if(Math.max(Math.abs(i),Math.abs(j))!==shell)continue
        const a=(i0+i)*36,b=(j0+j)*36
        const rand=seeds(a,b,7)
        const mass=vegetationAt(grade.relief!,a+18,b+18)
        const count=9+64*mass
        for(let p=0;p<count;p++) {
          const u=a+rand()*36,v=b+rand()*36,r=rand(),s=rand(),t=rand()
          const left=u-x,right=v-z,d=left**2+right**2
          if((left*dx+right*dz+5)*cone<Math.abs(dx*right-dz*left)-5||d>=far*far)continue
          const bush=p>3+22*mass
          const radius=bush?far:far*.58
          if(d>radius*radius || (bush && d<68**2))continue
          if(Math.max(Math.abs(u),Math.abs(v))>4010 || sheet.margin(u,v)<1.4)continue
          const mesh=bush?bands[2]:high&&d<47**2&&bands[0].count<bands[0].instanceMatrix.count?bands[0]:bands[1]
          if(mesh.count>=mesh.instanceMatrix.count)continue
          const y=foothold(grade,u,v,high)
          const fade=Math.min(1,3*(1-d/(radius*radius)),bush?(d-68**2)/5940:1)
          const w=(bush?.58+1.24*r:.42+.86*r)*fade,h=w*(.66+.47*t)
          const co=Math.cos(s*6.28),si=Math.sin(s*6.28)
          pose.set(w*co,0,w*si,u,0,h,0,y-.09,-w*si,0,w*co,v,0,0,0,1)
          mesh.setMatrixAt(mesh.count,pose)
          if(bush)color.setRGB(.139+.216*s,.119+.142*r,.064+.108*t)
          else color.setRGB(.47+.61*s,.61+.48*r,.52+.43*t)
          mesh.setColorAt(mesh.count++,color)
        }
      }
      for(const b of bands) {
        b.visible=b.count>0
        if(!b.visible)continue
        for(const stream of [b.instanceColor!,b.instanceMatrix]){
          stream.clearUpdateRanges();stream.addUpdateRange(0,b.count*stream.itemSize);stream.needsUpdate=true
        }
      }
    },
    dispose(){for(const b of bands){b.removeFromParent();b.dispose();b.geometry.dispose()}mat.dispose()},
  }
}

export function valleyFloor(root:Group,sheet:Habitat,grade:Grade) {
  root.name='Monument Valley · US 163'
  const markers=scenicSigns(root,sheet,grade)
  const fence=rangeFence(root,sheet,grade)
  const road=desertRoad(sheet,grade)
  const map=leafTexture()
  const ground=new Understory(root,sheet,grade,map)
  const yucca=rosettes(root,sheet,grade)
  root.add(road)
  let quality=true
  return {
    root,
    update(dt:number,night:number,_rain:boolean,high:boolean){
      quality=high
      ground.update(dt,high)
      fence.light(night)
    },
    prepareView(camera:Camera){ground.prepareView(camera);yucca.update(camera,quality)},
    dispose(){
      root.removeFromParent()
      ground.dispose()
      yucca.dispose()
      map.dispose()
      markers.dispose()
      fence.dispose()
      road.removeFromParent()
      road.material.dispose()
      road.geometry.dispose()
    },
  }
}
