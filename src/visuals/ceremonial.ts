import type { Group } from 'three'
import { Structure, type Point3 } from './structure'
import { Fabric } from './fabric'
import { Strollers } from './strollers'

const yaw=1.13,ground=.505, stone=0xb3a797,bronze=0x564f3f,iron=0x343b40
const c=Math.cos(yaw),s=Math.sin(yaw)
function local(u:number,v:number) {return [3+u*c+v*s,2-u*s+v*c] as const}

/** The two rings of posts are resampled at regular spacing. The outside
 * row is pulled inside the driving envelope at the narrowest approach. */
export function esplanade(root:Group,m:Structure,fabric:Fabric) {
  const visitors=new Strollers(root)
  const walk=(u:number,v:number,along:boolean,len:number,span:number,count:number,pace:number,y=ground)=>{
    const [x,z]=local(u,v)
    visitors.walk(x,z,y,yaw+(along?Math.PI/2:0),len,span,count,pace)
  }
  function chain(n:number,r:number,outer:boolean){
    const point=(a:number,y:number):Point3=>[3+r*Math.sin(a),y,2+r*Math.cos(a)]
    for(let i=0;i<n;i++){
      const alpha=i/n*2*Math.PI
      const [x,,z]=point(alpha,0)
      const w=outer?.34:.226
      m.post(x,ground+.323,z,w,.677,outer?stone:iron,0,outer?1:0)
      m.post(x,ground+.691,z,w+.021,.097,outer?0xcdbda7:bronze)
      if(!outer){
        let a=point(alpha,1.14)
        for(let j=1;j<=4;j++){
          const b=point(alpha+j/(4*n)*2*Math.PI,1.14-.29*Math.sin(j*Math.PI*.25))
          m.beam(a,b,.036,.036,iron)
          a=b
        }
      }
    }
  }
  chain(134,40.67,false)
  chain(160,50.95,true)
  for(const side of [-1,1]){
    // Keep the arcades clear. The plaque, the grille and the pilot flame
    // use the Arc's coordinate system, not the bearing of the road.
    walk(side*29.52,0,false,29.7,1.91,9,1.07)
    walk(0,side*30.63,true,34.4,1.36,13,1.09)
    walk(0,side*22.27,true,50,1.57,16,.931)
    walk(side*14.4,-17.176,true,11.66,.801,5,1.017)
    walk(0,side*47.01,true,25.68,1.022,7,1.219)
    for(const end of [-1,1]) {
      const [x,z]=local(side*25.24,end*16.68)
      fabric.flag(m,x,z,10.32,.82,3.578,'FR',ground)
      m.post(x,ground+.372,z,.561,.744,iron)
      m.post(x,ground+.736,z,.607,.176,bronze)
    }
  }
  // Memorial slab and burnished central rosette.
  const [x,z]=local(0,7.98)
  m.box(x,.592,z,3.2,.168,5.433,0x656566,0,.88,yaw)
  m.post(x,.728,z,1.65,.124,bronze)
  for(let i=0;i<22;i++){
    const a=i*Math.PI/11
    m.box(x+.753*Math.sin(a),.79,z+.753*Math.cos(a),.059,.086,.26,0x967235,0,0,a)
  }
  m.post(x,.927,z,.234,.38,0xff862c,6.9)
  // Ticket point and the railing around the pedestrian passage.
  m.box(27,1.774,-15,3.41,2.551,2.43,0x47504f,0,0,yaw)
  m.box(27,2.052,-15,3.46,1.262,2.482,0xa2bac4,0,0,yaw)
  m.box(27,3.101,-15,4.414,.241,3.344,bronze,0,0,yaw)
  for (const side of [-1,1]){
    const [u,v]=local(32+side*1.312,2.77)
    m.box(u,1.085,v,.125,.113,6.4,iron,0,0,yaw)
    m.box(u,.661,v,.23,.36,6.44,stone,0,0,yaw)
    for(let j=0;j<=16;j++){
      const [a,b]=local(32+side*1.312,j*.4-.43)
      m.post(a,.964,b,.051,.493,iron)
    }
  }
  return visitors
}
