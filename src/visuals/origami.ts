import {
  BufferGeometry, Color, DoubleSide, Float32BufferAttribute, Mesh,
  MeshStandardMaterial, type Group,
} from 'three'

type P=[number,number,number]

/** A kinetic folded-metal crane suspended in front of the cinema screen.
 * Rotate each folded wing around its longitudinal hinge. Both creases keep
 * their measured lengths and the body remains a rigid sheet. */
export function crane(group:Group,x:number,y:number,z:number,yaw:number) {
  const coords:number[]=[],ink:number[]=[],sides:number[]=[]
  const ivory=0xffeedb,gold=0xffc260,ice=0xb2deff,cyan=0x68babc,red=0xfa633a
  function leaf(a:P,b:P,c:P,color:number,side=0) {
    const rgb=new Color(color).toArray()
    for(const p of [a,b,c]){
      coords.push(...p)
      ink.push(...rgb)
      sides.push(side)
    }
  }
  const tail:P=[2.64,2.44,-1.16],breast:P=[-.48,-.52,1.28],spine:P=[.09,1.08,.1]
  const keel:P=[0,-1.39,.03],rump:P=[.32,-.35,-.92],chin:P=[-2.68,1.12,2.39]
  const crown:P=[-2.34,1.66,2.21],beak:P=[-3.64,.78,2.72]
  for(const s of [-1,1]){
    const a:P=[.79*s,0,.72],b:P=[.79*s,0,-.71]
    const bend:P=[s*3.73,.96,-1.16],tip:P=[6.71*s,4.12,-.45],lean:P=[2.99*s,2.11,.214]
    leaf(a,b,spine,s>0?gold:ice)
    leaf(a,b,keel,s>0?cyan:gold)
    leaf(b,rump,tail,s>0?ivory:gold)
    leaf(b,spine,tail,s>0?gold:ice)
    leaf(b,rump,keel,cyan)
    leaf(a,breast,keel,red)
    leaf(a,breast,spine,ivory)
    // The two inner vertices coincide with the actual pins at X = ±.79.
    leaf(a,b,bend,s>0?ice:gold,s)
    leaf(a,bend,lean,s>0?ivory:ice,s)
    leaf(lean,bend,tip,s>0?gold:ivory,s)
    leaf(lean,a,tip,s>0?cyan:ivory,s)
  }
  const shoulder:P=[-1,0,1.532]
  leaf(breast,spine,crown,ice)
  leaf(breast,crown,shoulder,ivory)
  leaf(shoulder,crown,chin,gold)
  leaf(chin,crown,beak,red)
  const g=new BufferGeometry()
  const position=new Float32BufferAttribute(coords,3)
  g.setAttribute('position',position)
  g.setAttribute('color',new Float32BufferAttribute(ink,3))
  g.computeVertexNormals()
  g.computeBoundingSphere()
  g.boundingSphere!.radius+=2
  const material=new MeshStandardMaterial({side:DoubleSide,metalness:.36,roughness:.264,vertexColors:true})
  const glow={value:.9}
  material.onBeforeCompile=s=>{
    s.uniforms.uChrome=glow
    s.fragmentShader='uniform float uChrome;\n'+s.fragmentShader.replace('#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n totalEmissiveRadiance+=diffuseColor.rgb*uChrome;')
  }
  const bird=new Mesh(g,material)
  bird.name='Sora · folded crane'
  bird.rotation.y=yaw
  bird.layers.enable(1)
  group.add(bird)
  let time=0,elapsed=Infinity
  return {
    update(dt:number,night:number,high:boolean) {
      elapsed+=dt
      time+=dt
      glow.value=.13+.75*night
      if(elapsed<(high?1/32:1/15))return
      elapsed=0
      const angle=-.21+.41*Math.sin(time*1.65)
      const c=Math.cos(angle),s=Math.sin(angle)
      for(let i=0;i<sides.length;i++) {
        if(!sides[i])continue
        const dx=coords[3*i]*sides[i]-.79,dy=coords[3*i+1]
        position.setXY(i,sides[i]*(.79+c*dx-s*dy),s*dx+c*dy)
      }
      position.needsUpdate=true
      g.computeVertexNormals()
      bird.position.set(x,y+.42*Math.cos(1.65*time-.46),z)
      bird.rotation.set(0,yaw+.077*Math.sin(.63*time),.112*Math.sin(.91*time),'YXZ')
    },
    dispose(){bird.removeFromParent();g.dispose();material.dispose()},
  }
}
