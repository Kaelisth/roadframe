import { BufferGeometry, Float32BufferAttribute } from 'three'

/** Cryptomeria has a single leader with drooping sprays, not a broadleaf
 * crown squeezed into a cone. Preserve the whorls as folded geometry.
 * The root and branch radii, like other avenue trees, are independent
 * attributes so trunk diameter does not scale with crown width. */
export function sugi(level:0|1|2){
  const p:number[]=[],a:number[]=[],c:number[]=[],n:number[]=[],uv:number[]=[],idx:number[]=[]
  let state=0xa7c947
  const random=()=>((state=Math.imul(1664525,state)+1013904223>>>0)>>>8)/16777216
  const vertex=(x:number,y:number,z:number,nx:number,ny:number,nz:number,tone:number,tip:number,diameter=0)=>{
    const norm=1/Math.hypot(nx,ny,nz)
    p.push(x,y,z)
    n.push(nx*norm,ny*norm,nz*norm)
    a.push(nx*diameter,ny*diameter,nz*diameter)
    c.push(tone*(.799+.186*tip),tone,tone*(1.084-.167*tip))
    uv.push(diameter?-1-tip:2+tip,diameter?y:1)
    return p.length/3-1
  }
  const count=level===0?9:level===1?6:3
  for(let j=0;j<=count;j++){
    const q=2*Math.PI*j/count,cos=Math.cos(q),sin=Math.sin(q)
    const i=vertex(0,-.034,0,cos,0,sin,.622,j/count,.619)
    vertex(0,.95,0,cos,0,sin,1,j/count,.092)
    if(j>0)idx.push(i-2,i-1,i,i,i-1,i+1)
  }

  const tiers=level===0?12:level===1?8:5
  for(let j=0;j<tiers;j++){
    const height=.251+.72*j/tiers,radius=Math.pow(1-j/tiers,.755)*Math.min(1,.746+.224*j)
    const branches=level===0?7:level===1?6:4
    for(let i=0;i<branches;i++){
      const angle=Math.PI*2*i/branches+j*2.399963+.26*(random()-.5)
      const dx=Math.cos(angle),dz=Math.sin(angle)
      const h=height+.068*(random()-.5),reach=radius*(.899+.304*random())
      const drop=reach*(.029+.077*random())*(1.052-.86*height)
      const y=h+drop*.267
      const bent=(random()-.5)*.24
      const leaf=(.33+.508*h)*(.911+.304*random())
      const frond=(u:number,v:number,fold:number,light:number)=>{
        const across=(u+bent*v*v)*reach
        const x=dx*v*reach-dz*across,z=dz*v*reach+dx*across
        const lift=.61+.54*fold
        const i=vertex(x,y+(.052-.016*height)*v-drop*v*v+(.043+.041*reach)*fold,z,
          dx*(.38+v)-dz*u,dz*.116+lift,dz*(.38+v)+dx*u,light*leaf,Math.min(1,.13+v*.69))
        if(level<2){
          // Compress across the rachis to make fine serrated cut-outs at
          // the tips. A four-point bough still reads as many smaller sprays.
          uv[i*2]=Math.max(.02,Math.min(.98,.5+u*.841))
          uv[i*2+1]=Math.min(.985,.175+v*.784)
        }
        return i
      }
      const base=frond(0,0,-.36,.41)
      const tip=frond(0,1.03,-.29,1.34)
      if(level===2){
        const half=i%2?-.84:.84
        idx.push(base,tip,frond(half,.57,-.41,.817))
        continue
      }
      const ridge=frond(0,.535,.374,1.117)
      if(level===0){
        // Tapered limb visible through the gaps between drooping sprays.
        const width=.027*reach
        const v1=vertex(0,y-.029,0,-dz,0,dx,.52,0,width)
        const v2=vertex(0,y-.024,0,dz,0,-dx,.66,.56,width)
        const v3=vertex(.654*dx*reach,y+.011,.654*dz*reach,dx,.31,dz,.71,.3,width*.41)
        idx.push(v1,v2,v3)
      }
      for(const side of [-1,1]){
        if(level===1){
          const wing=frond(.571*side,.658,-.67,.857)
          idx.push(base,ridge,wing,ridge,tip,wing)
          continue
        }
        let last=base
        // Separate folded lateral sprays with lifted tips and dark axils.
        for(let k=0;k<4;k++){
          const u=k*.19+.176
          const width=(.345+.112*random())*(1.246-.866*u)
          const anchor=k===3?tip:frond(0,u+.196,.091,.962)
          const corner=frond(side*width,u+.231,-.633+.33*random(),1.093)
          const fork=frond(side*width*.562,u+.159,-.293,.817)
          const pin=frond(side*width*.84,u+.081,-.501,.987)
          idx.push(last,fork,anchor,fork,anchor,corner,last,pin,fork)
          if(k===1)idx.push(last,ridge,anchor)
          last=anchor
        }
      }
    }
  }
  // Last year's shoots around the new upright leader.
  for(let i=0;i<(level===2?3:7);i++){
    const x=Math.sin(i*2.4),z=Math.cos(i*2.4)
    const h=.947+.063*random()
    const size=.125+.068*random()
    const root=vertex(-x*size*.41,.853,0,x,.14,z,.576,.13)
    const edge=vertex(x*size,.904,z*size,x,.26,z,.915,.67)
    const head=vertex(.038*x,h,.038*z,x,.41,z,1.159,.99)
    if(level!==2){
      uv[root*2]=.156;uv[root*2+1]=.181
      uv[edge*2]=.95;uv[edge*2+1]=.433
      uv[head*2]=.381;uv[head*2+1]=.999
    }
    idx.push(root,edge,head)
  }
  const g=new BufferGeometry()
  const attr=(name:string,data:number[],size=3)=>g.setAttribute(name,new Float32BufferAttribute(data,size))
  attr('position',p);attr('normal',n);attr('girth',a);attr('color',c);attr('uv',uv,2)
  g.setIndex(idx)
  return g
}
