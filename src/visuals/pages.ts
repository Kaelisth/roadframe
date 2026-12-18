import { Box3,BufferAttribute,DynamicDrawUsage,Frustum,Matrix4,Vector3,type BufferGeometry,type Camera,type InstancedMesh,type Mesh } from 'three'

interface Cell {
  box:Box3
  start:number
  count:number
  visible:boolean
}

/** Keep one draw, one vertex buffer set and one element buffer per
 * material. Divide the *indices* into metre cells and select visible
 * ranges again for each shadow, cubemap, planar and primary camera.
 * A triangle belongs to exactly one cell, whose bounds cover all three
 * vertices (including the tips of long breakwaters and narrow spires).
 */
export function partition(geometry:BufferGeometry,size:number){
  const source=geometry.index!.array,p=geometry.getAttribute('position')
  const pos=new Vector3()
  const buckets=new Map<number,Cell>()
  const cache:Cell[]=[]
  for(let i=0;i<source.length;i+=3){
    const a=source[i],b=source[i+1],c=source[i+2]
    const x=(p.getX(a)+p.getX(b)+p.getX(c))/3,z=(p.getZ(a)+p.getZ(b)+p.getZ(c))/3
    const scale=Math.max(1,Math.floor(Math.max(Math.abs(x),Math.abs(z))/2163))
    const key=Math.floor(x/(size*scale))*65536+Math.floor(z/(size*scale))+scale*4294967296
    let cell=buckets.get(key)
    if(!cell) {
      cell={box:new Box3(),start:0,count:0,visible:false}
      buckets.set(key,cell)
    }
    for(let j=i;j<i+3;j++)cell.box.expandByPoint(pos.fromBufferAttribute(p,source[j]))
    cell.count+=3
    cache.push(cell)
  }
  let offset=0
  const cells=[...buckets.values()]
  for(const c of cells){c.start=offset;offset+=c.count;c.count=0}
  const pages=source.slice()
  for(let i=0;i<source.length;i+=3){
    const cell=cache[i/3],j=cell.start+cell.count
    pages[j]=source[i]
    pages[j+1]=source[i+1]
    pages[j+2]=source[i+2]
    cell.count+=3
  }
  const grid=new Float32Array(cells.length*8)
  let i=0
  for(const c of cells){
    c.box.min.toArray(grid,i)
    c.box.max.toArray(grid,i+3)
    grid[i+6]=c.start
    grid[i+7]=c.count
    i+=8
  }
  return {size,pages,grid}
}

type Table=ReturnType<typeof partition>
const ready=new WeakMap<BufferGeometry,Table>()
export function preparePages(geometry:BufferGeometry,data:Table){ready.set(geometry,data)}

export function pageMesh(mesh:Mesh,size=72,radius=Infinity,mirrorRadius=radius,compressed=false){
  const geometry=mesh.geometry
  if(!geometry.index?.count)return
  const pos=new Vector3(),q=new Matrix4(),frustum=new Frustum()
  const built=ready.get(geometry)
  const {grid,pages}=built?.size===size?built:partition(geometry,size)
  ready.delete(geometry)
  const cells:Cell[]=[]
  for(let i=0;i<grid.length;i+=8){
    const box=new Box3()
    box.min.fromArray(grid,i)
    box.max.fromArray(grid,i+3)
    cells.push({box,start:grid[i+6],count:grid[i+7],visible:false})
  }
  const source=geometry.index.array
  const a=new BufferAttribute(source,1).setUsage(DynamicDrawUsage)
  geometry.setIndex(a)
  function cut(camera:Camera,shadow=false) {
    q.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld)
    frustum.setFromProjectionMatrix(q)
    // Skyline and elevation shaders compress distant depth only. Their
    // side planes remain exact but the far limit is no longer linear.
    if(compressed&&!shadow)frustum.planes[4].constant=1e7
    const cap=shadow?Infinity:camera.layers.isEnabled(0)?radius:mirrorRadius
    if(Number.isFinite(cap)){
      q.copy(mesh.matrixWorld).invert()
      pos.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(q)
    }
    let changed=false
    for(const cell of cells){
      const visible=frustum.intersectsBox(cell.box)&&(cap===Infinity||cell.box.distanceToPoint(pos)<cap)
      if(visible!==cell.visible){changed=true;cell.visible=visible}
    }
    if(!changed&&geometry.drawRange.count!==Infinity)return
    let n=0
    for(const c of cells)if(c.visible){
      source!.set(pages.subarray(c.start,c.start+c.count),n)
      n+=c.count
    }
    geometry.setDrawRange(0,n)
    if(n){
      a.clearUpdateRanges()
      a.addUpdateRange(0,n)
      a.needsUpdate=true
    }
  }
  mesh.frustumCulled=false
  mesh.onBeforeRender=(_,__,cam)=>cut(cam)
  mesh.onBeforeShadow=(_,__,___,shadow)=>cut(shadow,true)
}

/** Cull *whole* fittings, including every triangle in each cylinder and
 * girder. Upload a changed set once, from Scene.onBeforeRender, before
 * Three binds the instance attributes. The sun still sees nearby beams
 * outside the viewing pyramid. No per-instance scene nodes or draw calls. */
export function pageFittings(mesh:InstancedMesh){return fittings(mesh,false)}
export function longFittings(mesh:InstancedMesh){return fittings(mesh,true)}
function fittings(mesh:InstancedMesh,span:boolean){
  const matrices=mesh.instanceMatrix
  const channels=[matrices,mesh.instanceColor!,mesh.geometry.getAttribute('lampAndStone') as BufferAttribute]
  const temp=new Vector3(),box=new Box3(),plane=new Matrix4(),frustum=new Frustum()
  const groups=new Map<number,{members:number[];limit:number;box:Box3}>()
  const m=matrices.array
  for(let i=0;i<mesh.count;i++){
    mesh.getMatrixAt(i,plane)
    temp.setFromMatrixPosition(plane)
    const a=i*16
    const length=(j:number)=>Math.hypot(m[j],m[j+1],m[j+2])
    const x=length(a),y=length(a+4),z=length(a+8)
    const area=Math.max(x*y,y*z,x*z)
    const glow=channels[2].getX(i)
    const extent=Math.max(x,y,z)
    const limit=span?
      area>65||glow>9||temp.z< -7000?11000:area>9.83||extent>26?4480:
      area>1.38||extent>12||glow>1.75?1860:area>.168||extent>3.5?817:421
      :area>2.4?641:area>.58||glow>1.9?367:area>.069||glow>0?237:98
    const cell=span?55:29
    const key=(Math.floor(temp.x/cell)*4096+Math.floor(temp.z/cell))*12000+limit
    let g=groups.get(key)
    if(!g)groups.set(key,g={members:[],box:new Box3(),limit})
    g.members.push(i)
    box.min.setScalar(-.5)
    box.max.setScalar(.5)
    g.box.union(box.applyMatrix4(plane))
  }
  let count=0
  const cells=[...groups.values()].map(g=>{
    const c={limit:g.limit,box:g.box,visible:false,start:count,count:g.members.length}
    count+=g.members.length
    return c
  })
  const entries=channels.map(attr=>{
    const stride=attr.itemSize
    const source=attr.array.slice()
    let offset=0
    for(const g of groups.values())for(const i of g.members){
      for(let n=0;n<stride;n++)source[offset++]=attr.array[i*stride+n]
    }
    attr.setUsage(DynamicDrawUsage)
    return {source,attr,stride}
  })
  groups.clear()
  mesh.frustumCulled=false
  return (camera:Camera,high:boolean)=>{
    const driving=camera.layers.isEnabled(0)
    const distance=driving?high?1:span?.712:.72:span?.249:.41
    plane.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse).multiply(mesh.matrixWorld)
    frustum.setFromProjectionMatrix(plane)
    if(span)frustum.planes[4].constant=1e7
    plane.copy(mesh.matrixWorld).invert()
    temp.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(plane)
    let changed=false,all=0
    for(const c of cells){
      const d=c.box.distanceToPoint(temp)
      const on=(driving&&high&&d<56)||(d<c.limit*distance&&frustum.intersectsBox(c.box))
      if(c.visible!==on){c.visible=on;changed=true}
      if(on)all+=c.count
    }
    if(!changed&&mesh.count===all)return
    mesh.count=all
    if(!all)return
    for(const {source,attr,stride} of entries){
      let n=0
      for(const c of cells)if(c.visible){
        attr.array.set(source.subarray(c.start*stride,(c.start+c.count)*stride),n)
        n+=c.count*stride
      }
      attr.clearUpdateRanges()
      attr.addUpdateRange(0,n)
      attr.needsUpdate=true
    }
  }
}
