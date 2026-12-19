/** The forecourt west of Shibuya station has a real paved area between
 * the arm centre lines. In this area the round island starts well *past*
 * the OSM node. These three polylines follow the PLATEAU kerbs in
 * crossing.bin and taper to the vector road widths at their open ends.
 * X/Z in ground metres from the station, asphalt on the right in X/Z. */
export type ForkFrame = {x:number;z:number;k:number}
type XY = [number,number]
const p=(x:number,z:number):XY=>[x,z]
export const northCut=-113.5, eastCut=-66.1

function end(x:number,z:number,dx:number,dz:number,r:number) {
  const a=r/Math.hypot(dx,dz)
  return [p(x-dz*a,z+dx*a),p(x+dz*a,z-dx*a)]
}
const northSlope=77.145/165.936
const eastSlope=-2.911/17.953
const [nIn,nOut]=end(northCut,-14.747+(northCut+98.527)*northSlope,1,northSlope,4)
const [sOut,sIn]=end(-110.657,9.028,88.34,-29.07,4)
const [eOut,eIn]=end(eastCut,-3.102+(eastCut+79.605)*eastSlope,1,eastSlope,6.7)

// The chart is for these three ways only. Both ends of a map section
// must follow the same arm. A new side street keeps its own pavement.
const centre=p(-87.368,-.191)
const axes=[
  [centre,p(-79.605,-3.102),p(eastCut,-3.102+(eastCut+79.605)*eastSlope)],
  [centre,p(-92.22,-8.924),p(-98.527,-14.747),p(northCut,-14.747+(northCut+98.527)*northSlope)],
  [centre,p(-110.657,9.028)],
]
export function forkArm(ax:number,az:number,bx:number,bz:number) {
  if(Math.min(ax,bx)<northCut-.01||Math.max(ax,bx)>eastCut+.01||
      Math.min(az,bz)< -23||Math.max(az,bz)>10)return false
  const close=(x:number,z:number,arm:XY[])=>arm.some(([a,b],i)=>{
    if(!i)return false
    const dx=arm[i-1][0]-a,dz=arm[i-1][1]-b
    const t=Math.min(1,Math.max(0,((x-a)*dx+(z-b)*dz)/(dx*dx+dz*dz)))
    return (x-a-t*dx)**2+(z-b-t*dz)**2<1.45**2
  })
  return axes.some(line=>close(ax,az,line)&&close(bx,bz,line))
}

export const forkEdges:XY[][]=[
  [sOut,p(-107.7,13.32),p(-106.3,13.33),p(-104.3,12.9),p(-91.6,8.7),
    p(-79.5,5.7),p(-75.2,4.91),p(-71.5,4.23),p(-68.5,2.86),eOut],
  [eIn,p(-70.5,-12.32),p(-73.6,-12.18),p(-74.7,-12),p(-78.3,-12),p(-80.2,-12.4),p(-101.2,-22.3),
    p(-104.9,-23.4),p(-109,-24.36),nOut],
  [nIn,p(-110.7,-15.88),p(-107,-12.9),p(-105.1,-11.2),p(-103.5,-8.7),
    p(-103,-6.6),p(-103.1,-4.6),p(-103.9,-2.4),p(-105.3,-.5),p(-107,1),
    p(-109.05,3.37),sIn],
]
export const forkRing=forkEdges.flat()

/** Offset mitres for continuous kerb, tactile, paint and B debug paths. */
export function forkOffset(line:XY[],amount:number){
  function side(i:number){
    const [x,z]=line[i],[a,b]=line[i+1],s=1/Math.hypot(x-a,z-b)
    return p((z-b)*s,(a-x)*s)
  }
  return line.map(([x,z],i)=>{
    const [a,b]=side(Math.max(0,i-1)),[c,d]=side(Math.min(line.length-2,i))
    const k=amount/(1+a*c+b*d)
    return p(x+k*(a+c),z+k*(b+d))
  })
}

/** Project only onto the three kerbs. The closing edges of the polygon
 * are portals to normal, finite-width streets, never collision walls. */
export function forkContact(f:ForkFrame,x:number,z:number,half:number) {
  const u=(x-f.x)/f.k,v=(z-f.z)/f.k
  let inside=false
  for(let i=0,j=forkRing.length-1;i<forkRing.length;j=i++){
    const [a,b]=forkRing[i],[c,d]=forkRing[j]
    if((b>v)!==(d>v)&&u<a+(v-b)*(c-a)/(d-b))inside=!inside
  }
  if(!inside)return
  let best=Infinity,nx=0,nz=0
  for(const line of forkEdges)for(let i=1;i<line.length;i++){
    const [a,b]=line[i-1],dx=line[i][0]-a,dz=line[i][1]-b
    const t=Math.min(1,Math.max(0,((u-a)*dx+(v-b)*dz)/(dx*dx+dz*dz)))
    const rx=a+t*dx-u,rz=b+t*dz-v,dist=rx*rx+rz*rz
    if(dist>=best)continue
    best=dist
    if(dist<1e-12){
      const inv=1/Math.hypot(dx,dz)
      nx=-dz*inv;nz=dx*inv
    }else{
      const inv=1/Math.sqrt(dist)
      nx=rx*inv;nz=rz*inv
    }
  }
  const error=Math.max(0,half-Math.sqrt(best)*f.k)
  return {x:x-nx*error,z:z-nz*error,nx,nz,error}
}
