import { BufferGeometry,Float32BufferAttribute,Vector3 } from 'three'
import bush from '../data/scans/sprigs.bin?url&inline'

/** Two meshes from one fork structure. New growth is brighter and less
 * woody. Explicit folded leaves keep a fine silhouette in a low lens. */
export function dryShrub(close:boolean) {
  const packed=Uint8Array.from(atob(bush.slice(bush.indexOf(',')+1)),c=>c.charCodeAt(0))
  const view=new DataView(packed.buffer)
  let at=0
  const read=()=>{at+=2;return view.getInt16(at-2,true)}
  const point=()=>new Vector3(read(),read(),read()).multiplyScalar(1/8192)
  const count=read(),n=read(),groups=read()
  const points:number[]=[],normals:number[]=[],tints:number[]=[],faces:number[]=[]
  const normal=new Vector3()
  function vertex(p:Vector3,l:number,tone:number) {
    const u=Math.min(1,Math.max(0,p.y*.77))
    const brightness=l*(.379+.64*u+.245*Math.min(1,p.x**2+p.z**2))
    tints.push(brightness*(1+.132*tone),brightness*(.976-.118*tone),brightness*(.87-.136*tone))
    points.push(p.x,p.y,p.z)
    normal.set(p.x,.57*p.y-.114,p.z).normalize()
    normals.push(normal.x,normal.y,normal.z)
    return points.length/3-1
  }
  for(let i=0;i<count;i++) {
    const p=point()
    if(close)vertex(p,.421,1.93)
  }
  const first=new Vector3(),last=new Vector3(),side=new Vector3()
  for(let i=0;i<groups;i++){
    const a=point(),b=point()
    if(!close&&i%2===1)continue
    const theta=i*2.39996,c=Math.cos(theta),s=Math.sin(theta)
    const l=.88+.34*Math.sin(5.13*i)
    const tone=.29+.57*Math.sin(2.783*i)
    const u=vertex(a,.524*l,tone)
    // Two principal leaves at range, five shorter blades and a folded
    // centre up close. Their azimuths follow the original branch sites.
    const leaves=close?5:2
    for(let j=0;j<leaves;j++){
      const angle=theta+j*2.0944
      side.set(Math.cos(angle),.41*Math.sin(3.7*j+i),Math.sin(angle))
      first.copy(a).lerp(b,.34).addScaledVector(side,close?.059:.128)
      last.copy(b).addScaledVector(side,close?.048:.103)
      last.y+=.041+.057*Math.cos(5.61*i+j)
      last.x+=.034*c;last.z+=.034*s
      const edge=vertex(first,l,tone)
      const tip=vertex(last,1.77*l,tone)
      if(close){
        first.copy(a).lerp(b,.52).addScaledVector(side,-.017)
        first.y+=.027
        const ridge=vertex(first,.96*l,tone)
        faces.push(u,edge,ridge,ridge,edge,tip)
      }else faces.push(u,edge,tip)
    }
  }
  if(close)for(let i=0;i<n;i++)faces.push(read())
  const g=new BufferGeometry()
  g.name=close?'Dry scrub · woody stem and folded leaflets':'Dry scrub · branch clusters'
  g.setAttribute('position',new Float32BufferAttribute(points,3))
  g.setAttribute('normal',new Float32BufferAttribute(normals,3))
  g.setAttribute('color',new Float32BufferAttribute(tints,3))
  g.setIndex(faces)
  return g
}
