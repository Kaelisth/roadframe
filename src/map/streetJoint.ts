/** Depth of a skew T-junction throat, in ground metres. A stop line
 * can end on the kerb instead of at the receiving street's centre.
 * Extend only as far as the trailing edge needs to enter the pavement.
 * The leading edge must remain inside the opposite kerb. Negative means
 * there is no connection. Zero means no extra asphalt is needed. */
export function throat(
  x:number,z:number,dx:number,dz:number,width:number,
  ax:number,az:number,tx:number,tz:number,length:number,receiverWidth:number,
){
  const u=(x-ax)*tx+(z-az)*tz
  if(u<-.01||u>length+.01)return -1
  const side=(z-az)*tx-(x-ax)*tz
  const slope=dz*tx-dx*tz,sine=Math.abs(slope)
  const distance=Math.abs(side),half=receiverWidth*.5
  if(sine<.29||side*slope>=0||distance>half+.015)return -1
  const cosine=dx*tx+dz*tz
  const run=distance/sine
  const offset=width*.5*Math.abs(cosine)
  if(offset>=half+distance)return -1
  const reach=Math.min(run,Math.max(0,(distance+offset-half+.045)/sine),12)
  // The receiving strip is finite. Two near-miss dead ends aren't a T.
  if(u+cosine*reach<-.01||u+cosine*reach>length+.01)return -1
  return reach
}

/** Squared distance between finite sections. Checking just the facade
 * endpoints misses a lane crossing the middle of a shop or railing. */
export function sectionGap(ax:number,az:number,bx:number,bz:number,cx:number,cz:number,dx:number,dz:number){
  const ux=bx-ax,uz=bz-az,vx=dx-cx,vz=dz-cz
  const den=ux*vz-uz*vx
  if(den!==0){
    const ex=cx-ax,ez=cz-az
    const s=(ex*vz-ez*vx)/den,r=(ex*uz-ez*ux)/den
    if(s>=0&&s<=1&&r>=0&&r<=1)return 0
  }
  return Math.min(
    pointGap(ax-cx,az-cz,vx,vz),pointGap(bx-cx,bz-cz,vx,vz),
    pointGap(cx-ax,cz-az,ux,uz),pointGap(dx-ax,dz-az,ux,uz))
}

function pointGap(x:number,z:number,ux:number,uz:number){
  const t=Math.max(0,Math.min(1,(x*ux+z*uz)/(ux*ux+uz*uz||1)))
  return (x-ux*t)**2+(z-uz*t)**2
}
