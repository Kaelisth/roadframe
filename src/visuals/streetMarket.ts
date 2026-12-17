import type { Fabric } from './fabric'
import type { Point3, Structure } from './structure'

/** Portable fixture coordinates. Local +Z faces the customer. */
export function stall(m:Structure,x:number,z:number,base:number,yaw:number) {
  const c=Math.cos(yaw),s=Math.sin(yaw)
  const at=(u:number,y:number,d:number):Point3=>[x+c*u+s*d,base+y,z-s*u+c*d]
  const box=(u:number,y:number,d:number,w:number,h:number,length:number,color:number,glow=0)=>{
    m.box(...at(u,y,d),w,h,length,color,glow,0,yaw)
  }
  const post=(u:number,y:number,d:number,r:number,h:number,color:number,glow=0)=>{
    m.post(...at(u,y,d),r,h,color,glow)
  }
  return {box,post,at}
}

const steel=0xa9b1b8,blue=0x164694,yellow=0xffbc31,stove=0x3a4047,ivory=0xfff1d0
export function snackCart(m:Structure,x:number,z:number,base:number,yaw:number) {
  const {box,post,at}=stall(m,x,z,base,yaw)
  // Stainless body on two thick wheels with a smaller support foot.
  box(0,.624,0,2.24,.783,1.087,steel)
  box(0,.886,0,2.27,.158,1.119,yellow)
  box(0,1.021,0,2.392,.113,1.21,stove)
  box(-.167,.594,.548,1.3,.314,.076,0xb62725)
  for(let j=-3;j<=3;j++)box(j*.163-.167,.601,.598,.1,.216,.033,ivory,.08)
  for(const d of [-1,1]){
    for(const [r,l,color] of [[.614,.151,0x1d2630],[.384,.172,steel],[.157,.21,stove]])
      m.rod(at(.535,.314,d*.54),at(.535,.314,d*(.54+l)),r,color)
    post(-.869,.174,d*.366,.096,.329,stove)
    post(.99,1.567,d*.475,.051,1.102,steel)
    post(-.99,1.578,d*.475,.051,1.102,steel)
  }
  // Grill, buns and dressings.
  box(.371,1.116,.078,1.07,.128,.729,steel)
  for(let i=0;i<6;i++){
    const d=-.066+i*.169
    m.rod(at(d,1.232,-.18),at(d,1.232,.281),.133,0xe09b47)
    m.rod(at(d,1.272,-.19),at(d,1.272,.322),.083,0x9c3f2b)
  }
  for(let i=0;i<3;i++) {
    const color=[yellow,0xb10f18,ivory][i]
    post(-.79+i*.17,1.267,.422,.142,.382,color)
    post(-.79+i*.17,1.51,.422,.049,.123,color)
  }
  box(0,2.13,0,2.456,.23,1.311,steel)
  box(0,2.073,.583,2.32,.146,.245,0xffdfa1,1.42)
  box(0,2.122,.662,2.177,.188,.061,blue,.42)
  // Two cloth halves with a sewn edge, striped valance and ridge.
  for(const d of [-1,1])for(let j=-4;j<=4;j++){
    const u=j*.324
    const color=(j+d)%2?blue:yellow
    const a=at(u,2.787,0),b=at(u,2.37,d*1.035)
    m.beam(a,b,.328,.056,color,.133)
    box(u,2.261,d*1.021,.321,.239,.041,color,.19)
    if(j===-4 || j===4)m.rod(at(u*.69,2,d*.47),b,.035,stove)
  }
  box(0,2.81,0,2.932,.081,.145,yellow)
}

export function bistro(m:Structure,x:number,z:number,base:number,yaw:number,red=0xc53031,shade?:Fabric) {
  const {box,post,at}=stall(m,x,z,base,yaw)
  post(0,.386,0,.091,.767,stove)
  post(0,.794,0,.937,.078,red)
  box(0,.043,0,.75,.066,.103,stove)
  box(0,.043,0,.12,.067,.744,stove)
  post(.193,.947,.14,.091,.23,ivory)
  for (const s of [-1,1]) {
    box(.0,.48,s*.917,.555,.073,.492,red)
    for(const u of [-.213,.213]){
      m.rod(at(u,.046,.676*s),at(u,.95,1.167*s),.047,red)
      m.rod(at(u,.048,1.178*s),at(u,.522,.673*s),.047,stove)
    }
    for(let j=0;j<3;j++)box(0,.729+j*.094,s*(1.07+.049*j),.498,.066,.051,red)
  }
  if(!shade)return
  post(0,1.638,0,.076,2.249,ivory)
  shade.parasol(m,x,z,base,yaw,red)
}
