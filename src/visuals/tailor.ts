import {
  BufferAttribute,BufferGeometry,Color,Float32BufferAttribute,
} from 'three'

const tau=Math.PI*2
const skin=0xc68b6c,lip=0x9f5c52,navy=0x25334a,jeans=0x344054
const coat=0xffffff,hem=0xf1f3f6,hair=0x2e2425,ink=0x211d24,silver=0xa69d8e
type V=[x:number,y:number,z:number]
type Ring=[height:number,width:number,depth:number,offset?:number,lateral?:number]

/** Pattern the rings along each limb, then skin them to the joint ids
 * in pedestrians.ts. A ring shares vertices down the sleeve as well as
 * around it. No per-person bones, draw groups or draw-time CPU posing. */
class Pattern {
  position:number[]=[]
  index:number[]=[]
  joint:number[]=[]
  color:number[]=[]
  private shade=new Color()

  vertex(j:number,c:number,x:number,y:number,z:number,tone=1){
    this.position.push(x,y,z)
    this.joint.push(j)
    const {r,g,b}=this.shade.setHex(c)
    this.color.push(r*tone,g*tone,b*tone)
    return this.joint.length-1
  }
  quilt(i:number,j:number,k:number,l:number){
    this.index.push(i,j,k,k,j,l)
  }
  // Order runs from sole to head, front to right side. Centre, depth
  // and roundness change with height for seams, hems and shoe vamps.
  cut(joint:number,color:number,x:number,rings:Ring[],n=8,curve?:(
    point:V,ring:number,front:number,right:number)=>V){
    const start=this.joint.length
    for(let j=0;j<rings.length;j++){
      const [y,w,d,z=0,s=0]=rings[j]
      for(let i=0;i<n;i++){
        const a=i*tau/n,front=Math.cos(a),right=Math.sin(a)
        const v:V=[x+s+w*right,y,z+d*front]
        const p=curve?curve(v,j,front,right):v
        this.vertex(joint,color,...p,!j?.899:1)
        if(!j)continue
        const b=start+j*n,lo=b+i,hi=b+(i+1)%n
        this.quilt(lo-n,hi-n,lo,hi)
      }
    }
    // Hidden end caps prevent gaps when a knee or elbow bends.
    const top=start+(rings.length-1)*n
    for(let i=1;i<n-1;i++)this.index.push(start,start+i+1,start+i,top,top+i,top+i+1)
  }

  // Wide or narrow trim, e.g. a lapel edge, shoelace or umbrella rib.
  cord(joint:number,color:number,r:number,from:V,to:V,n=4){
    const [x,y,z]=from
    const a=to[0]-x,b=to[1]-y,c=to[2]-z
    const len=Math.hypot(a,b,c),d=Math.hypot(a,b)
    const ux=d?b/d:1,uy=d?-a/d:0
    const vx= -c*uy/len,vy=c*ux/len,vz=(a*uy-b*ux)/len
    const start=this.joint.length
    for(let i=0;i<n;i++){
      const t=i*tau/n,u=r*Math.cos(t),v=r*Math.sin(t)
      const dx=ux*u+vx*v,dy=uy*u+vy*v,dz=vz*v
      this.vertex(joint,color,x+dx,y+dy,z+dz)
      this.vertex(joint,color,to[0]+dx,to[1]+dy,to[2]+dz)
      const cur=start+i*2,next=start+((i+1)%n)*2
      this.quilt(cur,next,cur+1,next+1)
    }
  }

  finish(){
    const g=new BufferGeometry()
    g.setAttribute('position',new Float32BufferAttribute(this.position,3))
    g.setAttribute('joint',new BufferAttribute(new Int8Array(this.joint),1))
    g.setAttribute('color',new Float32BufferAttribute(this.color,3))
    g.setIndex(this.index)
    g.computeVertexNormals()
    return g
  }
}

function outfit(p:Pattern,s:number) {
  const x=.091*s
  p.cut(s,jeans,x,[
    [.423,.063,.063,.015],[.46,.073,.077,.014],[.52,.07,.078,.01],
    [.686,.086,.097,-.002],[.827,.097,.103,-.008],[.946,.092,.098,-.016],
  ])
  p.cut(2*s,jeans,x,[
    [.125,.055,.064],[.148,.062,.068,.007],[.17,.051,.065,-.007],
    [.207,.053,.06,.006],[.328,.072,.084,-.017],[.393,.07,.075,-.012],
    [.453,.063,.069,.007],[.481,.064,.068,.01],
  ])
  p.cut(2*s,0x445267,x,[[.113,.055,.064],[.141,.062,.071,.004]])
  const ankle=3*s
  p.cut(ankle,0x191f29,x,[[.079,.042,.057,-.016],[.168,.042,.053,-.009]],6)
  p.cut(ankle,0xb9ac9a,x,[
    [.012,.06,.124,.047],[.014,.067,.137,.053],[.038,.071,.143,.056],[.046,.069,.141,.056],
  ],10,([x,y,z])=>[x,y+.019*Math.max(0,(z-.145)*19),z])
  p.cut(ankle,0x272532,x,[
    [.042,.069,.14,.057],[.064,.07,.137,.055],
    [.085,.066,.114,.03],[.119,.059,.072,-.004],[.13,.049,.06,-.011],
  ],10,([x,y,z],j)=>[x,j===1&&z>.14?y+.011:y,z])
  p.cord(ankle,0x8a7767,.008,[x+s*.056,.086,-.013],[x+s*.071,.054,.078])
  for(let i=0;i<3;i++)
    p.cord(ankle,0xb8aea2,.003,[x-.023,.113-i*.008,.075+i*.016],[x+.023,.113-i*.008,.075+i*.016])

  // Rounded sleeve caps, folds at the elbow, cinched cuffs and a thumb.
  const a=.23*s
  p.cut(4*s,coat,a,[
    [1.047,.051,.055,-.004],[1.077,.068,.072,-.007],
    [1.142,.069,.068,-.013],[1.204,.066,.067,-.01],
    [1.35,.078,.083,-.001,-.023*s],[1.409,.079,.084,.009,-.027*s],
    [1.45,.052,.06,.003,-.044*s],[1.468,.022,.04,-.006,-.074*s],
  ],7)
  p.cut(5*s,coat,a,[
    [.817,.048,.048,.004],[.853,.057,.06],[.866,.049,.055,.003],
    [.914,.061,.065,-.006],[.985,.064,.061,.003],[1.053,.069,.074,-.008],
    [1.085,.06,.07,-.004],[1.113,.058,.063,-.009],
  ],7)
  p.cut(5*s,hem,a,[[.797,.043,.051,.003],[.83,.052,.053,.001]],7)
  p.cut(5*s,skin,a,[
    [.683,.009,.024,.007,-.005*s],[.694,.024,.04,.011,-.006*s],
    [.748,.035,.048,.002],[.784,.028,.039],[.831,.024,.035],
  ],6)
  p.cord(5*s,skin,.014,[a-s*.021,.772,.015],[a-s*.043,.73,.036],5)
  // The removable backpack is strapped to the ribcage, keeping the
  // shoulder straps in contact even while a commuter swings their arms.
  p.cord(13,navy,.021,[.134*s,1.462,-.103],[.13*s,1.486,.036])
  p.cord(13,navy,.023,[.13*s,1.486,.036],[.166*s,1.274,.101])
  p.cord(13,navy,.019,[.166*s,1.275,.101],[.19*s,1.126,-.024])
  p.cord(13,navy,.019,[.19*s,1.126,-.024],[.11*s,1.094,-.168])
  p.cord(13,silver,.006,[.137*s,1.303,.114],[.179*s,1.303,.114])
  p.cord(6,navy,.003,[.08*s,1.01,.125],[.153*s,1.09,.078])
  p.cord(6,hem,.014,[.067*s,1.416,.111],[.098*s,1.487,.082])
}

function jacket(p:Pattern){
  p.cut(6,jeans,0,[[.795,.163,.093,-.013],[.86,.191,.12,-.012],[.958,.173,.11,-.012]],10)
  p.cut(6,coat,0,[
    [.898,.19,.138],[.912,.201,.143,-.002],[.964,.211,.147,.004],
    [1.057,.195,.144,.004],[1.151,.182,.128,.004],
    [1.279,.202,.136,.006],[1.374,.223,.143,-.005],[1.433,.215,.124,-.01],
    [1.465,.17,.111,-.008],[1.491,.102,.095,-.004],
  ],12)
  p.cut(11,coat,0,[[.673,.25,.211],[.724,.249,.204,-.002],[.85,.227,.173,-.004],
    [.921,.213,.161],[.978,.209,.146,.004],[1.033,.187,.133]],12,
    ([x,y,z],j,f,r)=>[x,y,z+.031*f*(.5+.5*r)*(1-j/5)])
  p.cut(6,hem,0,[[.909,.207,.148],[.93,.211,.149]],12)
  p.cord(6,0x383944,.005,[0,.918,.151],[0,1.177,.143])
  p.cord(6,0x383944,.004,[0,1.171,.143],[0,1.437,.139])
  p.cord(6,silver,.008,[0,1.36,.143],[.006,1.409,.147])
  p.cut(6,navy,0,[[1.41,.115,.115],[1.465,.151,.119,.007],
    [1.512,.129,.124,-.004],[1.536,.103,.094,-.007]],10,
    ([x,y,z],j,f)=>[x,y-(.025+.023*(j/3))*f,z])
  p.cut(13,navy,0,[[1.035,.108,.042,-.173],[1.055,.146,.083,-.182],
    [1.314,.156,.091,-.184],[1.414,.129,.066,-.166],[1.436,.094,.04,-.164]],10)
  p.cut(13,0x464e5f,0,[[1.093,.108,.041,-.248],[1.124,.132,.061,-.254],
    [1.218,.118,.057,-.252],[1.24,.106,.037,-.25]],8)
  p.cord(13,0x948477,.006,[-.075,1.217,-.299],[.075,1.217,-.299])
  p.cord(13,0xe49d4c,.007,[.065,1.217,-.297],[.068,1.18,-.309])
}

function portrait(p:Pattern){
  p.cut(7,skin,0,[[1.434,.069,.067],[1.572,.063,.065,.012]])
  p.cut(7,skin,0,[
    [1.516,.024,.032,.074],[1.523,.043,.055,.058],[1.548,.066,.081,.041],
    [1.59,.086,.094,.032],[1.622,.092,.102,.03],
    [1.65,.093,.101,.026],[1.686,.092,.107,.026],[1.731,.084,.09,.01],[1.766,.045,.05],
  ],12)
  p.cut(7,skin,0,[[1.585,.007,.005,.123],[1.591,.015,.013,.13],
    [1.61,.012,.014,.133],[1.649,.006,.009,.12]],6)
  p.cord(7,lip,.0038,[-.021,1.56,.122],[.021,1.56,.122])
  for(const s of [-1,1]) {
    p.cut(7,skin,.088*s,[[1.577,.006,.009,.008],[1.596,.015,.018,.011],
      [1.621,.013,.023,.015],[1.633,.006,.015,.019]],6)
    p.cord(7,ink,.0045,[.024*s,1.631,.127],[.052*s,1.633,.115])
    p.cord(7,hair,.005,[.026*s,1.651,.124],[.057*s,1.649,.108])
    p.cut(14,0x1c222a,.048*s,[
      [1.608,.013,.004,.137],[1.615,.026,.006,.137],[1.641,.034,.006,.136],[1.65,.029,.005,.136],
    ],8,([x,y,z],j,f,r)=>[x,y,z-.012*s*r])
    p.cord(14,navy,.005,[.076*s,1.64,.122],[.103*s,1.636,.011])
  }
  p.cord(14,navy,.004,[-.023,1.636,.138],[.023,1.636,.138])
  p.cut(7,hair,0,[[1.606,.098,.099,.009],[1.685,.105,.129,.015],
    [1.741,.097,.119,.015],[1.774,.059,.077,.008],[1.786,.019,.029,.007]],12,
    ([x,y,z],j,f,r)=>[x,y+(j===0?.099*f+.024*r+.019*f*f:j===1?.032*f-.009*r:0),z])
  // A tied bun, a swept fringe, a shoulder-length bob and a peaked cap
  // are switched per pedestrian without changing their walk draw.
  p.cut(9,hair,0,[[1.689,.036,.036,-.081],[1.73,.065,.062,-.106],
    [1.768,.054,.056,-.101],[1.795,.019,.023,-.092]],8)
  p.cut(15,hair,0,[[1.39,.083,.063,-.064],[1.475,.124,.094,-.042],
    [1.601,.119,.114,.001],[1.725,.098,.114,.008]],10,
    ([x,y,z],j,f)=>[x,y+Math.max(f,0)**2*[.318,.223,.104,0][j],z])
  p.cut(10,hem,0,[[1.697,.11,.129,.012],[1.759,.104,.118,.018],
    [1.787,.069,.098,.01],[1.803,.021,.04,.01]],10)
  p.cut(10,0x364056,0,[[1.683,.088,.07,.129],[1.698,.091,.073,.127]],10,
    ([x,y,z])=>[x,y-.012*(x/.09)**2,z])
}

function canopy(p:Pattern){
  // Keep the shaft in the right hand when the forearm is folded forward.
  p.cord(8,navy,.017,[.233,.918,.363],[.221,1.085,.331],6)
  p.cord(8,0x717884,.008,[.229,1.057,.33],[.11,2.11,.112],6)
  p.cord(8,ink,.013,[.11,2.107,.112],[.11,2.163,.112],5)
  const start=p.joint.length
  for(let k=0;k<4;k++)for(let i=0;i<20;i++){
    const a=tau*i/20,e=i%2
    const y=[2.129,2.098,2.017,1.896][k]
    const r=[.019,.235,.408,.518][k]*(1-.038*e)
    const x=.11+Math.sin(a)*r,z=.112+Math.cos(a)*r
    p.vertex(8,coat,x,y+.013*e,z,e?1:.879)
    if(k){
      const b=start+k*20,left=b+i,right=b+(i+1)%20
      p.quilt(left,right,left-20,right-20)
    }
  }
  // A lined underside is visible from a low camera. Its ten ribs end
  // at the scallop tips. Do not make the entire body double-sided.
  const peak=p.vertex(8,navy,.11,2.089,.112)
  for(let i=0;i<10;i++){
    const a=tau*i/10,r=.518
    const end:V=[.11+r*Math.sin(a),1.896,.112+r*Math.cos(a)]
    const v=p.vertex(8,0x32364a,...end)
    p.index.push(peak,peak+1+(i+1)%10,v)
  }
}

export function tailoredWalker(){
  const p=new Pattern()
  for(const s of [-1,1])outfit(p,s)
  jacket(p)
  portrait(p)
  const shadow=p.vertex(12,0x0a1119,0,0,0)
  for(let i=0;i<12;i++){
    const a=tau*i/12
    const v=p.vertex(12,0x0a1119,.395*Math.sin(a),0,.494*Math.cos(a))
    p.index.push(shadow,v,shadow+1+(i+1)%12)
  }
  const dryCount=p.index.length
  canopy(p)
  return {geometry:p.finish(),dryCount}
}
