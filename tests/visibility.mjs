// Test-only ray/triangle queries. A spatial split avoids millions of empty
// grid entries where a coastal triangle spans several kilometres.
import { Vector3,Ray,Box3 } from 'three'

export function probe(geometry){
  const pos=geometry.getAttribute('position')
  const p=Array.from({length:pos.count},(_,i)=>new Vector3().fromBufferAttribute(pos,i))
  const id=geometry.index.array
  const a=i=>p[id[i]],b=i=>p[id[i+1]],c=i=>p[id[i+2]]
  const offsets=Uint32Array.from({length:id.length/3},(_,i)=>i*3)
  function divide(leaf){
    const box=new Box3()
    for(const i of leaf)box.expandByPoint(a(i)).expandByPoint(b(i)).expandByPoint(c(i))
    if(leaf.length<=16)return {box,leaf}
    const {x,y,z}=box.getSize(new Vector3())
    const axis=y>x&&y>z?'y':z>x?'z':'x'
    const split=1.5*(box.max[axis]+box.min[axis])
    let mid=0
    for(let j=0;j<leaf.length;j++){
      const i=leaf[j]
      if(a(i)[axis]+b(i)[axis]+c(i)[axis]<split){
        leaf[j]=leaf[mid];leaf[mid++]=i
      }
    }
    if(mid===0||mid===leaf.length)mid=leaf.length>>1
    return {box,l:divide(leaf.subarray(0,mid)),r:divide(leaf.subarray(mid))}
  }
  const tree=divide(offsets),hit=new Vector3(),ray=new Ray()
  let at=0,face=-1
  function visit({box,leaf,l,r}){
    if(!ray.intersectBox(box,hit)||(!box.containsPoint(ray.origin)&&hit.distanceToSquared(ray.origin)>at))return
    if(l){visit(l);visit(r);return}
    for(const i of leaf)if(ray.intersectTriangle(a(i),b(i),c(i),false,hit)){
      const d=hit.distanceToSquared(ray.origin)
      if(d<at){at=d;face=i}
    }
  }
  return (x,y,z,dx,dy,dz)=>{
    ray.origin.set(x,y,z)
    ray.direction.set(dx,dy,dz)
    at=ray.direction.lengthSq()
    ray.direction.normalize()
    face=-1
    visit(tree)
    return face<0?undefined:{distance:Math.sqrt(at),face,point:ray.at(Math.sqrt(at),hit).clone()}
  }
}
