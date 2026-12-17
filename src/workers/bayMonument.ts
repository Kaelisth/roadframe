import type { Point } from './clipping'
import { facet,type FacetBatch } from './facets'

type V=[number,number,number]
const signs=[-1,1]
const tau=Math.PI*2
const stone=0xe8d7ba, sandstone=0xc3ad90, silver=0xa7bfce, lead=0x556c77, cream=0xffedd2, voids=0x27343e
const brass=0xd0a263, patina=0x539996, ivory=0xefeee4

/** Each special building lives in the same clipped batch as the neighbouring
 * blocks. No meshes or materials survive independently of a street tile. */
class Workshop {
  private c:number
  private s:number
  constructor(private batch:FacetBatch,private span:number,private x:number,private z:number,yaw:number){
    this.c=Math.cos(yaw)
    this.s=Math.sin(yaw)
  }
  local([x,y,z]:V) {
    return {x:this.x+x*this.c-z*this.s,y,z:this.z+x*this.s+z*this.c}
  }
  turn(x:number,z:number,angle:number){
    const at=this.local([x,0,z])
    return new Workshop(this.batch,this.span,at.x,at.z,Math.atan2(this.s,this.c)+angle)
  }
  face(points:V[],tint:number,skin=0,us?:number[]) {
    facet(this.batch,points.map((p,i)=>({...this.local(p),u:us?.[i]??p[0],v:skin?2048+skin:-1})),tint,this.span)
  }
  loft(a:V[],b:V[],tint:number,skin=0,cap=true,meters=0){
    let u=0
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length
      const v=u+(meters||Math.hypot(a[i][0]-a[j][0],a[i][2]-a[j][2]))
      this.face([a[i],b[i],b[j],a[j]],tint,skin,[u,u,v,v])
      u=v
    }
    if(cap)this.face([...b].reverse(),tint)
  }
  box(x:number,z:number,y:number,top:number,w:number,d:number,tint:number,skin=0,tip=w,depth=d) {
    function ring(b:number,v:number,t:number):V[]{
      return [[x-b/2,t,z-v/2],[x+b/2,t,z-v/2],[x+b/2,t,z+v/2],[x-b/2,t,z+v/2]]
    }
    this.loft(ring(w,d,y),ring(tip,depth,top),tint,skin)
  }
  // Vertical circular towers and slender metal rims.
  drum(x:number,z:number,y:number,top:number,r:number,tint:number,skin=0,tip=r,n=12) {
    const ring=(h:number,size:number)=>Array.from({length:n},(_,i):V=>[x+size*Math.cos(tau*i/n),h,z+size*Math.sin(tau*i/n)])
    this.loft(ring(y,r),ring(top,tip),tint,skin)
  }
  bar(a:V,b:V,w:number,d:number,tint:number,skin=0) {
    // Rectangular strut in a vertical plane with real returns at the sides.
    const x=b[0]-a[0],y=b[1]-a[1],z=b[2]-a[2],u=Math.hypot(x,z),l=Math.hypot(u,y)
    if(l<1e-5)return
    const c=u>1e-5?x/u:1,s=u>1e-5?z/u:0
    const ring=([px,py,pz]:V)=>[[1,1],[-1,1],[-1,-1],[1,-1]].map(([i,j]):V=>[
      px+i*c*w*.5*y/l-j*s*d*.5,py-i*w*.5*u/l,pz+i*s*w*.5*y/l+j*c*d*.5])
    this.loft(ring(a),ring(b),tint,skin,false)
  }
  disc(x:number,y:number,z:number,r:number,tint:number,skin=0,n=24){
    this.face(Array.from({length:n},(_,i):V=>[x+r*Math.cos(i*tau/n),y+r*Math.sin(i*tau/n),z]),tint,skin)
  }
  arch(x:number,z:number,y:number,start:number,r:number,rise:number,t:number,tint:number,depth=.38,pointed=false){
    const at=(i:number):V=>{
      const a=(i-6)*Math.PI/12
      return [x+r*Math.sin(a),start+rise*(pointed?1-Math.pow(Math.abs(Math.sin(a)),1.55):Math.cos(a)),z]
    }
    for(let i=0;i<12;i++)this.bar(at(i),at(i+1),t,depth,tint)
    for(const s of signs)this.box(x+s*r,z,y,start+.08,t,depth,tint)
  }
}

/** A rounded-square section with an increasingly circular, louvred lantern.
 * The floor slabs continue around the corners. */
function salesforce(b:Workshop,lower:number) {
  const sides=40
  function ring(y:number,r:number) {
    const k=.79+Math.max(0,y-55)*.00069
    const bend=(v:number)=>r*Math.sign(v)*Math.abs(v)**k
    return Array.from({length:sides},(_,i):V=>[bend(Math.cos(i*tau/sides)),y,bend(Math.sin(i*tau/sides))])
  }
  const radii=[[lower,25.6],[9,25.6],[11,28.05],[46,27.9],[104,27.35],[169,26.26],
    [225,24.99],[274,23.55],[286,23.1],[294,22.65],[312,21.55],[324.7,20.9],[326.1,20.35]]
  for(let i=1;i<radii.length;i++){
    const [y,r]=radii[i-1],[h,r1]=radii[i]
    const finish=h>286?7:1
    b.loft(ring(y,r),ring(h,r1),silver,finish,i===radii.length-1,4.68)
    const floors=Math.round((h-y)/(h>286?2.8:4.6))
    for(let j=1;j<=floors;j++){
      const v=y+(h-y)*j/floors,s=r+(r1-r)*j/floors+.28
      b.loft(ring(v-.42,s),ring(v,s),ivory,h>286?8:3,false)
    }
  }
  b.box(0,0,7,8,54,54,ivory)
  for(const s of signs)for(let i=-4;i<=4;i++){
    b.drum(i*4.44,23.4*s,lower,8,.53,silver,0,.36,8)
    b.drum(23.4*s,i*4.44,lower,8,.53,silver,0,.36,8)
  }
  return b.local([0,326.5,0])
}

function fremont(b:Workshop,lower:number){
  function ring(y:number):V[]{
    const h=Math.max(0,y)*.00446
    return [[-18.25+6*h,y,-14+2*h],[18.25-7*h,y,-14+2*h],[17.25-2*h,y,14-5*h],[-17.25+4*h,y,14+h]]
  }
  const levels=[lower,17,71,124,181,224]
  for(let j=1;j<levels.length;j++){
    const a=ring(levels[j-1]),c=ring(levels[j])
    b.loft(a,c,lead,1,j===levels.length-1)
    for(let i=0;i<4;i++){
      const next=(i+1)%4
      b.bar(a[i],c[i],1.02,1.17,ivory)
      b.bar(c[i],c[next],1.2,1.44,silver)
      if(j===1)continue
      b.bar(a[i],c[next],.76,1.53,ivory)
      b.bar(a[next],c[i],.76,1.54,ivory)
    }
  }
  b.box(-2,1,224,227.4,17,13,lead)
  b.drum(-10,9,221,244,.79,ivory,3,.19)
  return b.local([-10,244.45,9])
}


/** The two shorter, return facades are the first elevations seen from
 * the waterfront road. Recessed bays, fanlights and flush bronze mullions
 * keep them legible from both car and eye level. The frame faces +z. */
function headhouse(b:Workshop,lower:number) {
  b.box(0,.13,lower,.46,43.62,.78,lead)
  for(const [y,t,w] of [[.42,.3,1.32],[7.05,.49,1.52],[11.52,.21,.89],[13.42,.26,1.26],[14.63,.22,1.72]])
    b.box(0,.15,y,y+t,43.76,w,cream)
  for(let i=-3;i<=3;i++){
    const x=i*5.98
    // Doors and individual dark reveals, backed by the vaulted market.
    b.box(x,.1,.62,7.03,4.66,.37,voids)
    b.box(x,.28,.66,6.39,4.37,.16,lead,1)
    b.disc(x,7.42,.14,2.28,voids)
    b.disc(x,7.42,.19,2.09,patina,7)
    b.box(x,.39,5.05,5.36,4.69,.41,brass)
    for(const s of signs){
      b.box(x+s*.78,.43,.59,6.36,.16,.16,lead)
      b.box(x+s*2.17,.5,.31,6.42,.19,.16,brass)
    }
    for(let j=1;j<6;j++)b.bar([x,7.51,.33],[x+Math.cos(j*tau/12)*2.21,7.5+Math.sin(j*tau/12)*2.21,.33],.09,.083,lead)
    b.arch(x,.62,.48,7.43,2.44,2.72,.49,cream,.59)
    b.box(x,.75,9.81,10.73,.42,.61,stone,0,.69,.69)
    for(const s of [-1,0,1]){
      b.box(x+s*1.52,.08,11.86,13.24,1.23,.22,lead)
      b.box(x+s*1.52,.19,11.92,13.16,1.08,.1,lead,1)
    }
  }
  for(let i=-4;i<=3;i++){
    const x=(i+.5)*5.98
    b.box(x,.35,lower,14.71,.92,1.16,stone)
    for(const y of [.4,6.86,10.96,13.76])b.box(x,.51,y,y+.37,1.36,1.15,cream)
    if(Math.abs(x)<8){
      b.box(x,1.06,3.8,5.31,.25,.69,voids)
      b.box(x,1.36,4.23,5.09,.37,.37,cream,6)
      b.box(x,1.36,5.04,5.35,.63,.63,lead,0,.16,.16)
    }
  }
  b.box(0,.95,10.85,11.31,41.96,.41,sandstone)
  // Riveted steel and copper canopy, spanning the three central bays.
  b.box(0,2.09,5.48,5.66,18.79,4.61,patina)
  b.box(0,4.35,5.31,5.64,18.96,.26,lead)
  for(let i=-3;i<=3;i++){
    const x=i*2.99
    b.bar([x,7.4,.74],[x,5.67,4.29],.097,.1,voids)
    b.box(x,2.18,5.22,5.48,.14,4.26,lead)
  }
}

function clock(b:Workshop) {
  for(const i of [-1,0,1]){
    const x=i*3.47
    b.box(x,7.17,21.86,31.47,2.13,.41,lead)
    b.box(x,7.4,22,31.42,1.69,.17,voids)
    b.arch(x,7.54,21.86,31.39,1.16,1.38,.32,cream,.34)
    for(const y of [24.9,28.43])b.box(x,7.47,y,y+.14,2.16,.3,stone)
    b.box(x,5.37,49.94,55.11,2.33,.59,voids)
    b.disc(x,54.85,5.69,1.04,voids)
    b.arch(x,5.84,49.8,54.84,1.32,1.69,.35,cream,.56)
    b.box(x,5.68,50.13,54.71,.18,.28,brass)
    b.bar([x*1.56,58.89,5.64],[x*.406,67.86,1.62],.16,.21,0x377471)
  }
  b.box(0,7.4,21.15,21.86,12.71,1.3,cream)
  const at=7.35
  b.disc(0,41.63,at,4.98,cream,0,40)
  b.disc(0,41.63,at+.08,4.56,voids,0,40)
  b.disc(0,41.63,at+.14,4.13,cream,6,40)
  for(let i=0;i<60;i++){
    const big=i%5===0,a=i*tau/60
    const hand=(r:number):V=>[Math.sin(a)*r,41.63+Math.cos(a)*r,at+.29]
    b.bar(hand(big?2.98:3.78),hand(3.99),big?.33:.088,.19,voids)
  }
  b.bar([.42,41.39,at+.41],[-2.24,43.01,at+.41],.42,.21,voids)
  b.bar([-.35,41.42,at+.54],[3.04,43.45,at+.54],.28,.14,voids)
  b.disc(0,41.63,at+.66,.48,voids)
  b.disc(0,41.63,at+.74,.19,brass)
}

/** A two hundred metre market hall, behind an open loggia. Only the
 * clock pavilion occupies the 74.7 m height recorded in the inventory. */
function ferry(b:Workshop,lower:number) {
  b.box(0,-1.5,lower,13.84,199,40,stone)
  b.box(0,-2,13.8,18.65,198,40,patina,0,190,3.1)
  b.box(0,-2,17.2,19.9,181,5.4,lead,1)
  b.box(0,-2,19.7,20.17,183,6.2,patina)
  for(const s of signs){
    b.box(0,s*20.48-1,13.2,14.16,201,6.8,cream)
    b.box(0,s*20.48-1,11.35,11.78,201,6.75,sandstone)
    for(let i=-14;i<=14;i++){
      const x=i*6.82,z=s*23.15-1
      if(s>0&&Math.abs(i)<=1)continue
      b.box(x,z-3.45*s,.38,10.52,6.6,2.81,voids,1)
      b.box(x+3.41,z-.48*s,lower,13.8,1.12,1.55,stone)
      b.box(x+3.41,z-.48*s,6.87,7.32,1.78,2.04,cream)
      b.arch(x,z,.11,7.26,2.87,3.24,.47,cream,.72)
      b.box(x,z-.26*s,10.82,13.57,6.85,.93,stone)
      b.box(x,z+.19*s,12.49,12.73,6.59,.29,lead)
    }
    b.box(s*92,0,lower,15,17,43,stone)
    b.box(s*92,0,14.8,16.1,18,44,cream)
    b.box(s*92,0,16.1,20.7,17.8,44,patina,0,9,36)
    headhouse(b.turn(s*100.5,0,-s*Math.PI/2),lower)
  }
  b.box(0,22,lower,19.1,37,12.6,stone)
  b.box(0,22,18.99,20.36,38.4,13.8,cream)
  for(const i of [-1,0,1]){
    const x=i*10.5
    b.box(x,28.33,.2,8.58,7.85,.46,voids)
    b.disc(x,8.52,28.58,3.93,voids)
    b.arch(x,28.93,.1,8.47,4.15,4.12,.68,cream,.78)
    b.box(x,28.95,14.33,15.54,8.4,.42,lead,6)
  }
  const z=16.55
  b.box(0,z,18.82,48.86,14.38,14.25,stone)
  for(const i of signs)for(const j of signs){
    b.box(i*6.72,z+j*6.72,18,50,1.8,1.91,cream)
    b.box(i*6.5,z+j*6.5,49,55,1.36,1.36,brass,0,.1,.1)
  }
  for(const y of [20,34,36,47,49])b.box(0,z,y-.53,y+.32,16,16,cream)
  b.box(0,z,49.2,57.5,10.62,10.62,sandstone)
  b.box(0,z,57.44,58.92,12,12,cream)
  b.box(0,z,58.72,67.83,11.2,11.2,patina,0,3,3)
  b.drum(0,z,67.7,70.6,1.34,brass,0,.63)
  b.drum(0,z,70.5,74.68,.36,brass,0,.094)
  for(let i=0;i<4;i++)clock(b.turn(0,z,i*Math.PI/2))
}

function close(b:Workshop,lower:number){
  const stone=0xbba98e
  b.box(3,-18,lower-5,13.2,16,104,stone)
  b.box(3,-18,13.2,15.28,16.6,105,lead,0,6,105)
  b.box(-10.5,50.4,lower-5,4.24,42,15.8,stone)
  b.box(-10.5,50.4,4.2,4.81,42.45,16.42,lead)
  b.box(0,47,lower-5,7.33,19,21.87,stone)
  b.box(0,47,7.28,8.18,19.69,22.34,lead)
  for(let i=-9;i<11;i++){
    const v=i*4.75-18
    b.box(-5.24,v,lower-5,13.57,1.3,.62,cream)
    for(let j=0;j<3;j++)b.box(-5,v+2.31,.7+j*3.92,3.46+j*3.92,.38,2.93,voids,1)
  }
  for(let i=-4;i<=4;i++){
    const u=i*4.49-10.5,h=u< -9.86?3:6.25
    b.box(u,58.42,.37,h,2.43,.36,lead,1)
    b.box(u,58.42,h,h+.2,2.93,.71,cream)
  }
}

function grace(b:Workshop,lower:number){
  const tint=0xb1a798,cream=0xd4ccbd,slate=0x52626d
  b.box(0,0,lower,22.9,19.7,85,tint)
  b.box(0,-7,22.52,30.8,20.96,72,slate,0,.94,72)
  b.box(0,-11.4,lower,21.8,35.7,17.1,tint)
  b.box(0,-11.4,21.8,29.47,36,18.1,slate,0,36,1)
  for(const side of signs){
    b.box(side*12.8,-.3,lower,12,7.6,75,tint)
    b.box(side*12.8,-.3,12,16,8.1,75,slate,0,2,75)
    for(let i=-5;i<5;i++){
      const z=i*6.43
      b.box(side*16.64,z,lower,13.79,1.5,1.45,cream)
      b.bar([side*16.54,12.9,z],[side*9.78,20.5,z],1.14,1.66,cream)
      b.box(side*16.53,z,13.57,16.8,1.39,1.31,cream,0,.16,.18)
      b.box(side*9.84,z+3.21,14.57,21.71,.24,3.39,voids,1)
    }
    const x=side*12.58
    b.box(x,35,lower,43.6,11.09,12.69,tint)
    b.box(x,35,42.84,44,11.93,13.34,cream)
    for(const a of signs){
      for(const s of signs) {
        b.box(x+5.1*a,35+6*s,lower,44.86,1.64,1.75,cream)
        b.box(x+5.1*a,35+6*s,44.84,48.45,1.22,1.24,tint,0,.05,.05)
      }
      b.box(x+1.91*a,41.38,26.7,38,2.73,.52,voids)
      b.arch(x+1.91*a,41.87,26.7,37,1.59,3.3,.35,cream,.75,true)
    }
    for(const y of [18,24,41])b.box(x,35,y,y+.71,11.65,13.34,cream)
  }
  b.box(0,41.16,lower,30,15,3,tint)
  for(const i of [-1,0,1]){
    const x=i*5.95
    b.box(x,42.83,.2,8.62,4.63,.72,0x634536)
    for(let j=0;j<3;j++)b.arch(x,43.2+.3*j,.2,7.2,2.21+.32*j,3.6+.39*j,.42,cream,.63,true)
  }
  b.disc(0,20,42.87,6.6,cream)
  b.disc(0,20,43.05,5.86,voids)
  for(let i=0;i<16;i++){
    const x=Math.sin(tau*i/16),y=Math.cos(tau*i/16)
    b.bar([0,20,43.16],[5.77*x,20+5.77*y,43.16],.34,.43,cream)
    b.disc(x*4.64,20+y*4.64,43.18,.67,i%2?lead:brass,7,8)
  }
  b.disc(0,20,43.3,1.31,patina,7)
  // The doors are roughly eight metres above the street. Carry the
  // plinth down through the sloping plaza in three flights of 12 risers.
  b.box(0,44,lower-3,.18,25,5.8,tint)
  for(let i=0;i<36;i++){
    const landing=Math.floor(i/12)
    const z=46.8+i*.396+landing*1.84, y=.16-i*.177
    const reach=i%12===11?2.24:.4
    b.box(0,z+reach*.5,lower-4,y,19+landing*.82,reach,tint)
    for(const s of signs)b.box(s*(9.45+landing*.41),z+reach*.5,lower-4,y+.43,.83,reach,cream)
    if(i%5===0)for(const s of signs)b.box(s*3.24,z,y,y+1.02,.068,.067,voids)
  }
  for(const s of signs)for(let i=0;i<3;i++){
    const z=46.8+i*6.592,y=1.2-2.124*i
    b.bar([s*3.24,y,z],[s*3.24,y-2.066,z+4.75],.093,.084,brass)
    b.bar([s*3.24,y-2.066,z+4.75],[s*3.24,y-2.066,z+6.592],.093,.084,brass)
  }
  b.box(0,42,29.94,35.58,.73,.6,cream)
  b.box(0,42,33.26,33.94,3.8,.65,cream)
}

export function bayMonument(id:number,rim:Point[],batch:FacetBatch,span:number,lower:number){
  let x=Infinity,z=Infinity,X=-Infinity,Z=-Infinity
  for(const p of rim){x=Math.min(x,p.x);X=Math.max(X,p.x);z=Math.min(z,p.z);Z=Math.max(Z,p.z)}
  const a=(x+X)*.5,c=(z+Z)*.5
  switch(id){
    case 200506:return salesforce(new Workshop(batch,span,a,c,Math.PI*.25),lower)
    case 200261:return fremont(new Workshop(batch,span,a-2,c,Math.PI*.25),lower)
    case 200585:return ferry(new Workshop(batch,span,a+3.84,c-2.62,.942),lower)
    case 1889:return grace(new Workshop(batch,span,a+5.46,c+5.91,-1.738),lower)
    case 2641:return close(new Workshop(batch,span,a,c,-1.738),lower)
  }
  throw Error('Unknown Bay monument')
}
