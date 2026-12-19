import { gate, gateCrown, gateMedian, gateStretch, marinGround, type MarinProfile } from '../map/marin'
import { type Structure, type Point3, signs } from './structure'

const red=0xb93e21,edge=0xd24d2b,inside=0x712824,base=0x8c847d
const sin=Math.sin(gate.yaw),cos=Math.cos(gate.yaw)

/** Bridge station t increases towards Fort Point. Anchor the approach
 * spans on the same crown and bends as the driveable US 101 ribbons.
 * All members join the bridge's two existing instance batches. */
export function gateApproaches(m:Structure,data:MarinProfile) {
  const y=(t:number)=>gateCrown(data,t)
  const pt=(t:number,r:number,h:number):Point3=>[gateMedian(t)+r*gateStretch(t),y(t)+h,t]
  const ground=(r:number,t:number)=>marinGround(data,cos*r+sin*t,-sin*r+cos*t)
  // The two carriageways fan apart on the approaches. Keep the inside of
  // the shoulder open to the full lane width up to the landings.
  const flare=(t:number)=>Math.max(0,Math.min(2.6,(-1298-t)*.032),Math.min(2.7,(t-1218)*.046))
  for(const [start,end] of [[-1395,-999],[999,1281]]){
    const count=Math.ceil((end-start)/6)
    for(let i=0;i<count;i++){
      const a=start+(end-start)*i/count,b=start+(end-start)*(i+1)/count,t=(a+b)/2
      const w=gateStretch(t)
      m.chord(pt(a,0,-.65),pt(b,0,-.65),(27.2+2*flare(t))*w,1.66,inside)
      m.chord(pt(a,0,.24),pt(b,0,.24),(19.2+2*flare(t))*w,.13,0x585a5b)
      // End the small median barrier before the carriageways spread.
      if(a>=-1298&&b<=1218)m.chord(pt(a,0,.68),pt(b,0,.68),.26*w,.6,0xb6b2a6)
      for(const s of signs) {
        const at=(z:number,r:number,h:number)=>pt(z,s*(r+flare(z)),h)
        const chord=(r:number,h:number,width:number,depth:number,color:number,glow=0)=>
          m.chord(at(a,r,h),at(b,r,h),width*w,depth,color,glow)
        chord(11.47,.47,4.49,.18,0xaca498)
        chord(9.37,.77,.41,.61,red,.15)
        chord(9.37,1.14,.31,.16,edge,.29)
        chord(9.37,1.39,.23,.14,red,.3)
        chord(13.38,1.68,.14,.14,red,.27)
        chord(13.38,1.14,.1,.08,red,.16)
        chord(13.41,-.91,.48,1.61,red,.16)
        chord(12.82,-4.45,.68,.73,red,.15)
        for(const u of [a,t]){
          m.box(...at(u,13.38,1.11),.15,1.16,.14,red)
          m.box(...at(u,9.37,1.17),.15,.61,.14,inside)
        }
        m.box(...at(a,9.16,.828),.1,.12,.37,0xffc17d,.52)
        m.beam(at(a,12.82,-1),at(t,12.82,-4.45),.34,.35,red,.17)
        m.beam(at(t,12.82,-4.45),at(b,12.82,-1),.34,.35,red,.17)
      }
    }
  }

  // Open web approach towers. Seat each column separately on the slopes
  // of the Marin headlands, even when its neighbour is over open water.
  for(const t of [-1370,-1324,-1260,-1196,-1132,-1068,-1004,1004,1118,1175,1235,1260]){
    const lo=Math.max(...signs.map(s=>ground(pt(t,s*10,0)[0],t)))
    if(y(t)-lo<8)continue
    for(const s of signs){
      const [x,top]=pt(t,s*10,-1)
      const g=ground(x,t)
      m.box(x,g,t,6.8,4,8,base,0,1)
      m.box(x,g+1.96,t,7.4,.58,8.6,0x9a9083)
      for(const u of [-1,1]){
        m.box(x,(top+g)*.5,t+u*1.48,1.84,top-g,1.66,red,.22)
        m.box(x+s*.91,(top+g)*.5,t+u*1.48,.2,top-g,1.89,edge,.31)
      }
    }
    const n=Math.max(1,Math.round((y(t)-lo-5)/10))
    for(let i=0;i<n;i++){
      const a=lo+2+i*(y(t)-lo-6)/n,b=lo+2+(i+1)*(y(t)-lo-6)/n
      const span=10*gateStretch(t),x=gateMedian(t)
      m.box(x,b,t,2*span+2,1.08,3.85,red,.24)
      for(const s of signs)m.beam([x+s*span,a,t],[x-s*span,b,t],.74,.64,red,.16)
    }
  }

  // The arch spans Fort Point instead of a line of piers through the fort.
  for(const s of signs){
    const rib=(i:number,d:number):Point3=>{
      const u=i/20
      return pt(1004+114*u,s*10,-9.4-26*(2*u-1)**2+d)
    }
    for(let i=0;i<20;i++){
      m.beam(rib(i,0),rib(i+1,0),1.48,1.16,red,.25)
      m.beam(rib(i,3.4),rib(i+1,3.4),1.31,1.02,red,.25)
      m.beam(rib(i,i%2?0:3.4),rib(i+1,i%2?3.4:0),.53,.48,edge,.25)
      if(i%2===0){
        const point=rib(i,0)
        m.beam(point,pt(point[2],s*10,-1),.9,.9,red,.2)
        m.beam(point,pt(point[2],0,point[1]-y(point[2])),.5,.65,inside)
      }
    }
  }
}
