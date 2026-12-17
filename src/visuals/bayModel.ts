import {
  BufferAttribute,BufferGeometry,DoubleSide,DynamicDrawUsage,Float32BufferAttribute,
  Mesh,MeshLambertMaterial,type Group,
} from 'three'
import { bayLevel,bayPoint,type BayWay } from '../map/bayBridge'
import { cables,member,saddles } from './baySteel'
import { type Point3,signs } from './structure'

/** Beyond the resident approach, continue the bridge all the way to the
 * opposite shore. Keep its measured profile. Use two crossed ribbons at
 * most per structural member instead of thousands of individual beams.
 * A single draw with a changing index prefix covers both far approaches. */
export function bayModel(root:Group,breaks:number[]){
  const positions:number[]=[],colour:number[]=[],index:number[]=[],pages=[0]
  function face(a:Point3,b:Point3,c:Point3,d:Point3,shade:number,light=0){
    const i=positions.length/3
    positions.push(...a,...b,...c,...d)
    for(let j=0;j<4;j++)colour.push(shade*.86,shade,shade*1.09,light)
    index.push(i,i+1,i+2,i,i+2,i+3)
  }
  const shade=.221
  for(let i=0;i+1<breaks.length;i++){
    const first=breaks[i],last=breaks[i+1]
    const west=first<3250
    const n=Math.ceil((last-first)/43)
    const y=(u:number,t:number,h:number,way:BayWay='west'):Point3=>{
      const p=bayPoint(u,way,t)
      return [p.x,h,p.z]
    }
    const post=(u:number,t:number,diameter:number,top:number,low:number,way:BayWay='west',glow=0)=>{
      const l=diameter*.5,p=(x:number,z:number,h:number)=>y(u+x,t+z,h,way)
      face(p(-l,0,top),p(-l,0,low),p(l,0,low),p(l,0,top),shade,glow)
      face(p(0,-l,top),p(0,-l,low),p(0,l,low),p(0,l,top),shade,glow)
    }
    function bed(way:BayWay){
      const h=west?2.5:5.23
      for(let j=0;j<n;j++){
        const u=first+(last-first)*j/n,v=first+(last-first)*(j+1)/n
        const pt=(z:number,t:number,d:number)=>member(z,t,d,way)
        face(pt(u,-10,0),pt(u,10,0),pt(v,10,0),pt(v,-10,0),.078)
        for(const s of signs){
          const t=s*10
          face(pt(u,t,1),pt(v,t,1),pt(v,t,-h),pt(u,t,-h),shade,.148)
          if(west){
            face(pt(u,t,-6),pt(v,t,-6),pt(v,t,-9.3),pt(u,t,-9.3),.132)
            post(u,t,2.8,bayLevel(u),bayLevel(u)-7)
          }
        }
        if(!west&&j%3===0&&(u<3700||u>4250))post(u,0,9,bayLevel(u,way)-3,0,way)
      }
    }
    bed('west')
    if(!west)bed('east')
    for(const [u,h] of saddles)if(u>=first&&u<last){
      for(const s of signs)post(u,11*s,4.66,h,0)
      for(const k of [.55,.79,.99])face(y(u,-11,h*k),y(u,11,h*k),y(u,11,h*k-4),y(u,-11,h*k-4),shade,.05)
    }
    if(first<=1343&&1343<last)post(1343,0,52,bayLevel(1343)+4,-2)
    for(const [a,b,h,g,k] of cables){
      const n=Math.round((b-a)/14.42)
      for(let j=0;j<n;j++){
        const u=a+(b-a)*j/n,v=a+(b-a)*(j+1)/n
        if(u<first||u>=last)continue
        const f=(x:number)=>h+x*(g+k*x)
        const r=f(j/n),s=f((j+1)/n)
        face(y(u,-10,r),y(v,-10,s),y(v,-10,s-1.72),y(u,-10,r-1.72),.217,.41)
        post(u,-10,1.24,r,bayLevel(u)-1,'west',1.56)
      }
    }
    if(first===3658){
      post(3900,22,11.6,163.7,-2,'west',.32)
      for(const end of [-170,354]){
        const at=(i:number,d:number)=>{
          const x=end*i/14
          const h=x<0?159+.692*x+.0008*x*x:159-.576*x+.000795*x*x
          return y(3900+x,20-31*i/14,h+d)
        }
        for(let i=0;i<14;i++)face(at(i,0),at(i+1,0),at(i+1,-2.25),at(i,-2.25),.435,.42)
      }
    }
    pages.push(index.length)
  }
  const source=new Uint16Array(index)
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(positions,3))
  g.setAttribute('stock',new Float32BufferAttribute(colour,4))
  const buffer=new BufferAttribute(source.slice(),1).setUsage(DynamicDrawUsage)
  g.setIndex(buffer)
  g.computeVertexNormals()
  const light={value:1}
  const material=new MeshLambertMaterial({side:DoubleSide})
  material.onBeforeCompile=s=>{
    s.uniforms.bayLight=light
    s.vertexShader='attribute vec4 stock; varying vec4 alloy;\n'+s.vertexShader.replace('#include <project_vertex>',`
      #include <project_vertex>
      alloy=stock;
      float d=length(mvPosition.xyz),r=max(0.,d-560.);
      gl_Position=projectionMatrix*vec4(mvPosition.xyz*min(1.,(560.+1000.*r/(r+1200.))/max(.01,d)),1.);`)
    s.fragmentShader='uniform float bayLight; varying vec4 alloy;\n'+s.fragmentShader
      .replace('#include <color_fragment>','diffuseColor.rgb*=alloy.rgb;')
      .replace('#include <opaque_fragment>',`
        outgoingLight+=bayLight*alloy.a*vec3(.41,.55,.68);
        #include <opaque_fragment>`)
      .replace('#include <fog_fragment>',`
        #ifdef USE_FOG
          float moisture=max(0.,fogDensity-.00483);
          float haze=1.-exp(-max(0.,vFogDepth)*(.127*fogDensity+moisture*.79));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,haze);
        #endif`)
  }
  const mesh=new Mesh(g,material)
  mesh.name='I-80 · far suspension silhouette'
  mesh.frustumCulled=false
  mesh.layers.enable(1)
  root.add(mesh)
  let visible=-1
  return {
    mesh,
    update(mask:number,night:number){
      light.value=night
      if(mask===visible)return
      visible=mask
      let count=0
      for(let i=0;i+1<pages.length;i++)if((mask&(1<<i))===0){
        buffer.array.set(source.subarray(pages[i],pages[i+1]),count)
        count+=pages[i+1]-pages[i]
      }
      g.setDrawRange(0,count)
      buffer.clearUpdateRanges()
      if(count){buffer.addUpdateRange(0,count);buffer.needsUpdate=true}
    },
    dispose(){mesh.removeFromParent();g.dispose();material.dispose()},
  }
}
