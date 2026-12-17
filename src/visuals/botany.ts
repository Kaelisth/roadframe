import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three'

/** Sculpt the outer leaf layer in volume. Coordinates use one crown
 * radius horizontally and the plant height vertically. The smaller
 * plant uses the same folded blades, without the far card impostors. */
export function twigs(shrub=false) {
  const positions:number[]=[],normals:number[]=[],tones:number[]=[],indices:number[]=[],uv:number[]=[]
  let seed=shrub?7188:19938
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>8)/16777216
  const scaleY=shrub?.94:.338
  const p=new Vector3(),right=new Vector3(),normal=new Vector3(),out=new Vector3(),back=new Vector3()
  function put(v:Vector3,n:Vector3,brightness:number,tip:number,stem=false){
    positions.push(v.x,v.y*scaleY,v.z)
    normals.push(n.x,n.y,n.z)
    if(stem)tones.push(brightness*.142,brightness*.082,brightness*.043)
    else tones.push(brightness*(.952+tip*.119),brightness,brightness*(1.01-.2*tip))
    uv.push(2+tip,stem?0:1)
    return positions.length/3-1
  }
  function wood(a:Vector3,b:Vector3,width:number) {
    const vec=b.clone().sub(a).normalize()
    const axis=vec.clone().cross(new Vector3(.072,-.96,.215)).normalize()
    const cross=vec.clone().cross(axis)
    const start=positions.length/3
    for(let j=0;j<3;j++){
      const t=j*2.0943951
      normal.copy(axis).multiplyScalar(Math.cos(t)).addScaledVector(cross,Math.sin(t))
      put(p.copy(a).addScaledVector(normal,width),normal,.64,0,true)
      put(p.copy(b).addScaledVector(normal,width*.36),normal,.71,0,true)
      const i=start+j*2,k=start+(j+1)%3*2
      indices.push(i,k,i+1,i+1,k,k+1)
    }
  }
  function blade(origin:Vector3,a:number,tilt:number,length:number,wide:boolean) {
    const ca=Math.cos(a),sa=Math.sin(a)
    const width=length*(wide?.487:.34)*(.77+.39*random())
    out.set(ca*Math.cos(tilt),Math.sin(tilt),sa*Math.cos(tilt))
    right.set(sa,.41*(random()-.5),-ca).normalize()
    back.copy(out).cross(right).normalize()
    normal.set(origin.x,.56+(origin.y-(shrub?.42:1.54))*.697,origin.z).normalize()
    const power=(.83+.41*random())*(shrub?.57+.65*origin.y:.9+.28*(origin.y-1.55))
    function node(u:number,v:number,k:number,t:number){
      p.copy(origin).addScaledVector(out,length*v).addScaledVector(right,u*width).addScaledVector(back,k*length)
      const n=back.clone().multiplyScalar(.47).addScaledVector(normal,.65).addScaledVector(right,.213*u).normalize()
      return put(p,n,power*t,v)
    }
    const base=node(0,0,0,.56)
    const ridge=node(0,.504,.131,1.23)
    const tip=node(0,1,-.077,1.1)
    for(const s of [-1,1]){
      if(wide){
        // Paired lobes with a lifted central rib. Creases are real edges
        // so the silhouette and highlights survive close camera moves.
        const heel=node(s*.99,.211,-.042,.74)
        const mid=node(s*.564,.377,.017,.82)
        const tooth=node(s*.844,.724,-.023,1.04)
        const neck=node(s*.329,.608,.064,.95)
        indices.push(base,heel,ridge,heel,mid,ridge,mid,tooth,ridge,tooth,neck,ridge,neck,tip,ridge)
      }else{
        const wing=node(s,.415,-.081,.89)
        indices.push(base,wing,ridge,ridge,wing,tip)
      }
    }
  }
  // Normalised major scaffold positions match the fans in arbor.ts.
  const count=shrub?12:39
  for(let j=0;j<count;j++){
    const a=shrub?j*2.39996:.72+2.4*(j%6)+.31*Math.sin(j*3.44)
    const tier=(j%5)%3
    const radius=shrub?.19+.583*random():(tier===2?.52:.815)+random()*.217
    const y=shrub?.26+random()*.487:(.425+tier*.16+random()*.106)/scaleY
    const base=.72+2.4*(j%6)
    const inner=shrub?new Vector3(.213*Math.cos(a),-.046,.213*Math.sin(a)):
      new Vector3(.266*Math.cos(base),(.416+.032*(j%6))/scaleY,.266*Math.sin(base))
    const outer=new Vector3(radius*Math.cos(a),y,radius*Math.sin(a))
    wood(inner,outer,shrub?.024:.0069)
    for(let i=0;i<(shrub?1:2);i++){
      const dir=a+(i===1?.77:-.53)+random()*.567
      const mid=inner.clone().lerp(outer,.81+i*.18)
      const tip=mid.clone().add(new Vector3(.167*Math.cos(dir),(.5-random())*.345,.167*Math.sin(dir)))
      if(!shrub)wood(mid,tip,.004)
      const blades=shrub?7:8
      for(let b=0;b<blades;b++){
        const side=b%2?1:-1
        const pin=mid.clone().lerp(tip,b/blades)
        const incline=(random()-.52)*1.318+(shrub?.53:-.14)
        const leafLen=(shrub?.303:.09)*(.69+random()*.61)
        blade(pin,dir+side*(.39+.87*random()),incline,leafLen,!shrub && b%3===0)
      }
    }
  }
  const geo=new BufferGeometry()
  const attr=(name:string,a:number[],size=3)=>geo.setAttribute(name,new Float32BufferAttribute(a,size))
  attr('position',positions)
  attr('normal',normals)
  attr('color',tones)
  attr('uv',uv,2)
  if(!shrub)attr('girth',Array(positions.length).fill(0))
  geo.setIndex(indices)
  return geo
}

/** Far foliage is a radial set of folded, intersecting lobes. Their
 * centreline sits deep in the hillside. A lobe stays fixed to its plant
 * even when viewed in a mirror, from the side or looking straight down. */
export function treeLineShape(){
  const pos:number[]=[],norm:number[]=[],col:number[]=[],uv:number[]=[],index:number[]=[]
  for(let j=0;j<4;j++){
    const a=.91*j,c=Math.cos(a),s=Math.sin(a)
    const r=1.19-.07*(j%3)
    const skew=[.77,-.93,.61,-.57][j]
    const height=1.01+.16*Math.sin(a*4)
    const start=pos.length/3
    for(let i=0;i<3;i++){
      const u=i-1
      for(const h of [0,1]){
        const z=skew*(h-.43)-Math.abs(u)*.245
        const x=c*u*r+s*z,b=c*z-s*u*r
        const y=h*height-(1-h)*.83-Math.abs(u)*.18
        pos.push(x,y,b)
        const n=new Vector3(x,y+.24,b).normalize()
        norm.push(n.x,n.y,n.z)
        const k=h?1.12:.416
        col.push(k,k,k)
        uv.push(i*.5,h)
      }
      if(i){
        const k=start+2*i
        index.push(k-2,k-1,k,k,k-1,k+1)
      }
    }
  }
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute(pos,3))
  g.setAttribute('normal',new Float32BufferAttribute(norm,3))
  g.setAttribute('color',new Float32BufferAttribute(col,3))
  g.setAttribute('uv',new Float32BufferAttribute(uv,2))
  g.setIndex(index)
  return g
}
