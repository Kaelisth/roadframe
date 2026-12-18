import earcut from 'earcut'
import { Sheets,random,type Point } from '../harbour/fabric'

const white=0xebe7da
const shades=[0x883b32,0xede5d0,0xa94731,0xd5a463,0xd4cfb9,0xf2e8d3,0x766456,0xa9b4b8,0xa79e91,0xe7dfcf]
const gables=[0x483e39,0x454345,0x37383d,0x675557,0x535554,0x56626b,0x854638]
type XY=[number,number]
const middle=(a:XY,b:XY):XY=>[a[0]+(b[0]-a[0])*(a[1]/(a[1]-b[1])),0]

function build(shell:Sheets,trim:Sheets,r:number[]){
  if(r.length<16||r.length>214||r.length%2||r.some(x=>!Number.isSafeInteger(x)))throw Error('Invalid coastal ring')
  const x=r[0]/32,z=r[1]/32,theta=r[2]/4096,c=Math.cos(theta),s=Math.sin(theta)
  const floor=r[3]/32,low=r[4]/32,h=r[5]/32,peak=r[6]/32,width=r[7]/32,kind=r[8],range=r[9]
  const eave=floor+h
  const pitch=2*peak/width
  if(Math.abs(x)>5800||Math.abs(z)>4400||h<1||h>24||peak<0||peak>10||width<1)throw Error('Invalid coastal building')
  const detailed=range<244,seed=(r[0]*7+r[1]*13)|0
  const pick=random(seed)
  const walls=kind===1||kind===3?pick<.68?0xa34031:0xb4603b:
    kind===4?0x9e9f96:shades[Math.floor(pick*shades.length)]
  const roof=gables[Math.floor(random(seed+11)*gables.length)]
  const edge=kind===4?0xb4b4ae:white
  function y(u:number){return eave+Math.max(0,peak-Math.abs(u)*pitch)}
  function world(a:number,b:number,h:number):Point{
    return [x+c*a-s*b,h,z+s*a+c*b]
  }
  const ring:XY[]=[]
  for(let i=10;i<r.length;i+=2)ring.push([r[i]/32,r[i+1]/32])
  const area=ring.reduce((sum,[a,b],i)=>{
    const q=ring[(i+1)%ring.length]
    return sum+a*q[1]-b*q[0]
  },0)
  if(area<0)ring.reverse()
  const maxX=Math.max(...ring.map(v=>v[0]))
  const steps=kind===2?0:Math.max(1,Math.floor(h/2.47))
  let hasDoor=false
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length]
    const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)
    if(len<.0625)continue
    const u=dx/len,v=dz/len
    const place=(d:number,w:number,t:number)=>world(a[0]+u*d+v*w,a[1]+v*d-u*w,t)
    function wall(from:number,to:number){
      const k=y(a[1]+v*from),l=y(a[1]+v*to)
      const bottom=kind===1?floor-.82:low
      shell.quad(place(from,0,bottom),place(from,0,k+.127),place(to,0,l+.127),place(to,0,bottom),
        walls,11,seed,to,h,from,bottom-floor,.47)
      if(!detailed)return
      // Exposed bargeboard with a projecting eave, soffit and shadow edge.
      trim.quad(place(from,.214,k-.107),place(from,.214,k+.127),
        place(to,.214,l+.127),place(to,.214,l-.107),edge,12,0,to,.21,from,0,.62)
      trim.quad(place(from,0,k+.13),place(from,.214,k+.13),place(to,.214,l+.13),place(to,0,l+.13),roof,13,seed,to,.214,from)
      trim.quad(place(from,0,k-.107),place(from,.214,k-.107),place(to,.214,l-.107),place(to,0,l-.107),0x6f6559)
    }
    if(peak>0&&a[1]*b[1]<0){
      const split=len*a[1]/(a[1]-b[1])
      wall(0,split);wall(split,len)
    }else wall(0,len)
    function face(left:number,right:number,bottom:number,top:number,depth:number,colour:number,mat=12,k=0) {
      trim.quad(place(left,depth,bottom),place(left,depth,top),
        place(right,depth,top),place(right,depth,bottom),colour,mat,k)
    }
    if(kind===1&&range<555){
      // Separate piles below the red plank boathouses. Cleats rise just
      // above high water, instead of filling the inlet with foundations.
      const n=Math.ceil(len/3.13)
      for(let j=0;j<n;j++){
        const d=j*len/n
        face(d-.132,d+.132,low-1,floor-.25,.047,0x524336)
        trim.quad(place(d,-.21,low-1),place(d,-.21,floor-.25),
          place(d,.071,floor-.25),place(d,.071,low-1),0x655340)
      }
    }
    if(!detailed||len<1.2)continue
    face(0,.131,floor-.54,y(a[1])-.065,.043,edge)
    face(0,len,floor-.49,floor+.044,.027,0x666565)
    const garage=(kind===1||kind===2||kind===3)&&len>2.7&&Math.abs(v)>.758
    if(garage) {
      const w=Math.min(2.5,.406*len),m=.5*len
      const t=floor+Math.min(3.15,h-.21)
      face(m-w,m+w,floor,t,.03,edge)
      for(const sign of [-1,1]){
        const p=m+.5*w*sign
        face(p-w*.474,p+w*.474,floor,t-.16,.053,kind===2?0xcbd0cd:0x5c3028,11,seed)
      }
    }else{
      const n=Math.floor(len/2.763)
      for(let j=0;j<n;j++)for(let k=0;k<steps;k++){
        const d=(j+.5)*len/n,door=!hasDoor&&k===0&&kind===0
        const base=floor+k*h/steps+(door?.03:.721),top=floor+k*h/steps+Math.min(h/steps-.18,2.106)
        if(door)hasDoor=true
        const w=door?.533:.652
        if(top-base<.7)continue
        face(d-w,d+w,base,top,.055,edge)
        const shade=door?0x593427:0x1f3746,tag=seed+11*j+19*k
        face(d-w+.077,d+w-.077,base+.073,top-.081,.073,shade,door?0:14,tag)
        if(!door){
          face(d-.03,d+.03,base,top,.086,edge)
          face(d-w,d+w,top-.49,top-.442,.091,edge)
        }
        if(range<128){
          trim.quad(place(d-w-.062,.019,base+.01),place(d-w-.062,.164,base+.01),
            place(d+w+.062,.164,base+.01),place(d+w+.062,.019,base+.01),edge)
          face(d-w-.062,d+w+.062,base-.067,base+.01,.164,edge)
        }
      }
    }
  }
  // Split triangles, not just the outline, at the fitted ridge. This
  // keeps re-entrant corners of wings, garages and porches watertight.
  const idx=earcut(ring.flat())
  const normal=(dir:number):Point=>{
    const u=pitch*dir,l=1/Math.sqrt(1+u*u)
    return [-s*u*l,l,c*u*l]
  }
  for(let j=0;j<idx.length;j+=3){
    const f=[ring[idx[j]],ring[idx[j+1]],ring[idx[j+2]]]
    for(const side of peak?[1,-1]:[0]){
      const k=shell.vertices,n=normal(side)
      for(let i=0;i<3;i++){
        const a=f[i],b=f[(i+1)%3]
        const add=([x,z]:XY)=>shell.point(world(x,z,y(z)+.127),n,roof,x,z,13,seed)
        if(a[1]*side>=0)add(a)
        if(side&&a[1]*b[1]<0)add(middle(a,b))
      }
      for(let m=k+2;m<shell.vertices;m++){
        shell.index(k);shell.index(m);shell.index(m-1)
      }
    }
  }
  if(range<258&&peak>.9&&maxX>2.8){
    const foot=maxX*.41,top=eave+peak+.816
    const box:XY[]=[[foot-.315,0],[foot+.315,0],[foot+.315,.482],[foot-.315,.482]]
    for(let i=0;i<4;i++){
      const a=box[i],b=box[(i+1)%4]
      trim.quad(world(...a,top-1.79),world(...a,top),world(...b,top),world(...b,top-1.79),0x72645c)
    }
    trim.quad(world(...box[0],top),world(...box[1],top),world(...box[2],top),world(...box[3],top),0x2e3031)
  }
}

export function cottages(data:ArrayBuffer){
  const rows=JSON.parse(new TextDecoder().decode(data)) as number[][]
  if(!Array.isArray(rows)||rows.length>2500)throw Error('Invalid coastal villages')
  const base=new Sheets(57600),detail=new Sheets(70720)
  for(const row of rows)build(base,detail,row)
  return [base.geometry(),detail.geometry()]
}
