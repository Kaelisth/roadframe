import { shadowFor } from './caster'
import {
  Box3, BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Matrix4, Mesh, MeshDepthMaterial,
  MeshLambertMaterial, RGBADepthPacking, Sphere, Vector3, type Group,
} from 'three'
import crown from '../data/city/tunnel.bin?url&inline'
import eucalypts from '../data/city/eucalyptus.bin?url&inline'
import { islandRoadGap } from '../map/islandRamps'
import { bayCity, bayLevel, baySide, bayST, pointST } from '../map/bayBridge'
import { Grade } from '../map/grade'
import { LocalFrame } from '../core/geo'
import aggregate from '../data/scans/aggregate.jpg'
import { detailSample,finish } from './finish'
import { hazeOnPass } from './aerial'
import { leafTexture } from './foliage'
import { swath, trainCrown } from './arbor'
import { signs } from './structure'

const at=(url:string)=>atob(url.slice(url.indexOf(',')+1))
const first=2912,last=3086
const clamp=(n:number)=>Math.min(1,Math.max(0,n))

/** The tiled collision surface is continuous *under* the motorway. Restore
 * the measured 5 m profile of the hill above it as a separate hollow shell.
 * The cut follows both carriageways until the lower deck is clear of land. */
export function envelope(){
  const h=at(crown)
  function sample(u:number,t:number) {
    const a=Math.min(116,Math.max(0,(u-2750)*.2))
    const b=Math.min(36,Math.max(0,18+t*.2))
    const i=Math.min(115,Math.floor(a)),j=Math.min(35,Math.floor(b))
    const at=(r:number)=>h.charCodeAt(r)*(1-a+i)+h.charCodeAt(r+1)*(a-i)
    return (at(i+j*117)*(1-b+j)+at(i+(j+1)*117)*(b-j))*.5
  }
  function cut(u:number,s:number) {
    const t=s<0?Math.min(3.81,baySide(u,'west')):Math.max(3.81,baySide(u,'east'))
    return (t-3.81)*s+10.79
  }
  const grade=Grade.at(new LocalFrame(bayCity.lon,bayCity.lat))!
  function profile(u:number,t:number,roof:boolean){
    const d=Math.min(u-first,last-u)
    const y=bayLevel(u)
    let level=sample(u,t)
    if(roof&&Math.abs(t)<27) {
      const shoulder=clamp((27-Math.abs(t))/10)
      const top=Math.max(level,y+11.32)
      const target=d<7?Math.min(top,y+11.55+Math.max(0,d)*.97):top
      level+=(target-level)*shoulder
    }else{
      level=Math.min(level,y+7.96+Math.max(0,Math.abs(t)-11)*.76)
    }
    if(!roof&&u>3100){
      const gap=islandRoadGap(u,t+3.81)
      if(gap<14){
        // Preserve the rock crown above the tunnel. Beyond its portal
        // the four slip roads must not drive through the hillside.
        const p=pointST(u,t+3.81)
        level-=Math.max(0,level-grade.elevation(p.x,p.z)+1.1)*clamp((14-gap)/5)
      }
    }
    // Feather through the unmodified coarse terrain at the outer edge.
    return level-15*clamp(1-Math.min(u-2750,3330-u,90-Math.abs(t))*.068)
  }
  const xyz:number[]=[],rgb:number[]=[],indices:number[]=[]
  const color=new Color()
  const add=(u:number,t:number,y:number,concrete=false)=>{
    const {x,z}=pointST(u,t+3.81)
    const k=xyz.length/3
    xyz.push(x,y,z)
    const heat=.5+.28*Math.sin(.16*u+.52*t)+.22*Math.cos(.34*t)
    color.setHex(concrete?0x7e7971:heat>.74?0xa3915e:heat>.3?0x6d733d:0x50603a).multiplyScalar(.81+heat*.3)
    rgb.push(color.r,color.g,color.b)
    return k
  }
  const grid=(u0:number,u1:number,roof:boolean)=>{
    const n=Math.ceil((u1-u0)/5)
    for(const sign of signs){
      let prev:number[]=[]
      for(let j=0;j<=n;j++) {
        const row:number[]=[],u=u0+(u1-u0)*j/n
        const wall=cut(u,sign)
        const x=sign*wall
        if(roof)for(let i=0;i<3;i++)row.push(add(u,x*i/3,profile(u,x*i/3,true)))
        else{
          const top=profile(u,x,false)
          row.push(add(u,x,32,true),add(u,x,Math.max(32.1,top),true))
        }
        for(let i=0;i<=16;i++){
          const t=x+(sign*90-x)*i/16
          row.push(add(u,t,profile(u,t,roof)))
        }
        if(j)for(let i=1;i<row.length;i++){
          if(!roof&&i===2)continue
          const [a,b,c,d]=[prev[i-1],prev[i],row[i],row[i-1]]
          if(sign>0)indices.push(a,b,c,a,c,d)
          else indices.push(c,b,a,d,c,a)
        }
        prev=row
      }
    }
  }
  grid(2750,first,false)
  grid(first,last,true)
  grid(last,3330,false)
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(xyz,3))
  g.setAttribute('color',new Float32BufferAttribute(rgb,3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return {g,surface(u:number,t:number){
    if(u<2750||u>3330||Math.abs(t-3.81)>90)return 0
    const roof=u>=first&&u<=last
    if(!roof&&Math.abs(t-3.81)<cut(u,Math.sign(t-3.81)))return 0
    return profile(u,t-3.81,roof)
  }}
}

/** Overlapping unclassified returns supply positions and crown heights,
 * not individual tree species. Taper the stand to the tallest trees in
 * the distance. Reuse the existing wind and cutout shaders. */
export function island(root:Group) {
  const {g,surface}=envelope()
  const ground=new MeshLambertMaterial({vertexColors:true,side:DoubleSide})
  const grit=finish(aggregate,'Island · aggregate')
  ground.onBeforeCompile=s=>{
    s.uniforms.uGrit=grit.map
    s.uniforms.uRock=grit.ready
    s.vertexShader='varying vec3 outcrop;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      outcrop=position;`)
    s.fragmentShader=`uniform bool uRock;
      uniform sampler2D uGrit;
      varying vec3 outcrop;
      ${detailSample}\n`+s.fragmentShader.replace('#include <color_fragment>',`
      #include <color_fragment>
      if(uRock) {
        vec2 coord=outcrop.xz+outcrop.y*vec2(.854,.529);
        float fine=mineralSample(texture2D(uGrit,coord*.216).rgb).z;
        float middle=mineralSample(texture2D(uGrit,coord*.052).rgb).z;
        float coarse=mineralSample(texture2D(uGrit,coord*vec2(.011,.019)).rgb).z;
        diffuseColor.rgb*=clamp(.86+fine*1.99+middle*1.58+coarse*1.44,.18,1.71);
      }
    `).replace('#include <fog_fragment>',hazeOnPass('.134'))
  }
  const earth=new Mesh(g,ground)
  earth.name='Yerba Buena · lidar rock cut'
  earth.customDepthMaterial=shadowFor(ground)
  earth.castShadow=earth.receiveShadow=true
  earth.layers.enable(1)
  root.add(earth)
  const wind={value:0},map=leafTexture()
  const foliage=new MeshLambertMaterial({map,alphaTest:.329,vertexColors:true,side:DoubleSide})
  foliage.onBeforeCompile=s=>{
    trainCrown(s,wind)
    s.fragmentShader=s.fragmentShader.replace('#include <fog_fragment>',hazeOnPass('.134'))
  }
  foliage.customProgramCacheKey=()=>'island-woodland'
  const depth=new MeshDepthMaterial({map,alphaTest:.329,side:DoubleSide,depthPacking:RGBADepthPacking})
  depth.onBeforeCompile=s=>trainCrown(s,wind)
  depth.customProgramCacheKey=()=>'island-depth'
  const data=at(eucalypts)
  const short=(p:number)=>data.charCodeAt(p)+data.charCodeAt(p+1)*256
  const grade=Grade.at(new LocalFrame(bayCity.lon,bayCity.lat))!
  const bands=[swath(root,foliage,depth,1,512),swath(root,foliage,depth,2,data.length/6)]
  const matrix=new Matrix4(),leaf=new Color(),bounds=[new Box3(),new Box3()]
  const point=new Vector3()
  const dyes=[0x445639,0x687339,0x424f25,0x5e703e,0x4e6742,0x728147,0x6f7545]
  for(let i=0;i<data.length;i+=6){
    const x=2560+short(i)/8,z=-2760+short(i+2)/8
    const {u,t}=bayST(x,z)
    // Do not let the edge of a tree's crown sweep across the roadway.
    if((u<2920||u>3078)&&Math.min(Math.abs(t-baySide(u)),Math.abs(t-baySide(u,'east')))<20)continue
    if(islandRoadGap(u,t)<10)continue
    const y=Math.max(grade.elevation(x,z),surface(u,t))
    if(y<1.3)continue
    const h=Math.min(36,short(i+4)/8)
    const near=Math.abs(t-4)<81&&u>2785&&u<3270
    const band=near&&bands[0].mesh.count<512?0:1
    const {mesh,growth}=bands[band]
    bounds[band].expandByPoint(point.set(x,y,z)).expandByPoint(point.set(x,y+h,z))
    const k=mesh.count++,seed=short(i)*73+short(i+2)*89
    matrix.makeRotationY(seed*.15).setPosition(x,y-2.77,z)
    mesh.setMatrixAt(k,matrix)
    mesh.setColorAt(k,leaf.setHex(dyes[seed%dyes.length]))
    growth.setXYZW(k,Math.min(7.8,1.64+h*.20),h+2.79,h*.021,seed%4===1?7:0)
  }
  const sizes=bands.map(({mesh},i)=>{
    mesh.name=i?'Island canopy · slopes':'Island canopy · portal'
    const ball=bounds[i].getBoundingSphere(new Sphere())
    ball.radius+=12
    mesh.boundingSphere=ball
    mesh.frustumCulled=true
    if(!i){
      // A 128 px paint reflection cannot resolve individual twigs.
      // The outer slope silhouette already contributes to the skyline.
      mesh.layers.disable(1)
    }
    return mesh.count
  })
  return {
    update(time:number,d:number,high:boolean) {
      grit.enable(high)
      wind.value=time*3.84
      for(let i=0;i<bands.length;i++){
        const {mesh}=bands[i]
        const far=i?d/(high?230:108):d/(high?432:216)
        mesh.count=Math.floor(sizes[i]*clamp(1.62/(1+far)))
        mesh.visible=mesh.count>0
      }
    },
    dispose(){
      g.dispose()
      earth.removeFromParent()
      ground.dispose()
      grit.dispose()
      for(const {mesh} of bands){
        mesh.removeFromParent()
        mesh.geometry.dispose()
        mesh.dispose()
      }
      map.dispose()
      foliage.dispose()
      depth.dispose()
    },
  }
}
