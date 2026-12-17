import { CanvasTexture, Vector4 } from 'three'

// An artistic maintenance history inside the measured plaza. The RGB
// channels hold compacted aggregate, dirt/tar and replacement asphalt.
// No vehicle trails are painted into this immutable surface.
export const covers=[
  [-61.81,-3.59],[-48.36,-11.25],[-42.67,-3.95],[-28.31,-6.76],
  [-14.25,.83],[-2.84,-1.49],[15.46,1.2],[14.03,-11.54],
  [7.61,12.04],[27.46,6.32],[38.63,9.3],[51.5,3.39],
] as const

// Local x/z along the lip (interior of the measured asphalt on the left).
export const gutters=[
  [-66.4,3.3,-52.6,1.6],[-46.5,1.7,-33.9,2.5],[-33.9,2.5,-17.2,6.1],
  [35.2,13,54,14.5],[54,-1.2,36.1,-2.5],[27.8,-13.9,30.7,-25.9],
  [19.3,-43,14.3,-21.9],[-12.8,-11.1,-26.9,-12.5],[-26.9,-12.5,-42.9,-15],
  [-54.9,-14.9,-65.2,-13.6],[-65.2,-13.6,-74.7,-12],
] as const
const west=-88,north=-36,width=144,depth=72
export function wearWindow(x:number,z:number,scale:number,out=new Vector4()) {
  return out.set(x+scale*west,z+scale*north,1/(scale*width),1/(scale*depth))
}

export function crossingWear() {
  const canvas=document.createElement('canvas')
  canvas.width=1536
  canvas.height=768
  const ctx=canvas.getContext('2d')!
  ctx.fillStyle='#000'
  ctx.fillRect(0,0,canvas.width,canvas.height)
  ctx.scale(canvas.width/width,canvas.height/depth)
  ctx.translate(-west,-north)
  let seed=0x1b32a483
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  ctx.globalCompositeOperation='lighter'
  ctx.lineJoin=ctx.lineCap='round'
  const stroke=(color:string,size:number,alpha:number)=>{
    ctx.lineWidth=size
    ctx.strokeStyle=color
    ctx.globalAlpha=alpha
    ctx.stroke()
  }
  // Cubics share real approach tangents. Offset each tread along the
  // curve's normal so curved paths never merge at a change of heading.
  function traffic(offset:number,strength:number,...p:number[]) {
    const tread=.752+random()*.064
    for(const side of [-1,1]){
      ctx.beginPath()
      for(let i=0;i<=64;i++){
        const t=i/64,k=1-t
        const at=(n:number)=>p[n]*k*k*k+3*k*k*t*p[n+2]+3*k*t*t*p[n+4]+t*t*t*p[n+6]
        const slope=(n:number)=>k*k*(p[n+2]-p[n])+2*k*t*(p[n+4]-p[n+2])+t*t*(p[n+6]-p[n+4])
        const dx=slope(0),dz=slope(1)
        const f=(offset+side*tread+.022*(random()-.5))/Math.hypot(dx,dz)
        const x=at(0)-dz*f,z=at(1)+dx*f
        if(!i)ctx.moveTo(x,z)
        else ctx.lineTo(x,z)
      }
      for(let j=0;j<9;j++)stroke('#f00',.22+j*.146,strength*(.142-j*.011))
    }
  }
  for(const lane of [-5.13,-1.69,1.67,5.12]) {
    traffic(lane,.76,-93,-2.3,-40,-12,1,3,64,7.44)
    traffic(lane,.68,32,-50,22,-5,6,3,-3,44)
  }
  traffic(1.53,.64,-91,-2.7,-7,-20,-16,10,-16,47)
  traffic(-4.66,.55,-93,-2.9,16,-12,14,24,31,-50)
  traffic(1.76,.64,70,7.87,12,4,20,5,29,-44)
  traffic(1.23,.58,67,11,16,4,19,-3,3,41)
  traffic(2.4,.38,-47,-7.2,-4,1,-6,-6,-18,-46)
  for(const [x,z,X,Z] of gutters) {
    ctx.beginPath()
    ctx.moveTo(x,z)
    ctx.lineTo(X,Z)
    for(let j=0;j<8;j++)stroke('#0f0',.29+.25*j,.123-j*.012)
  }
  // Saw-cut utility trenches, sealed joints and tar claws.
  for(const [x,z,w,d,yaw] of [
    [-53.41,-5,1.17,13.2,.094],[-40.8,-3.84,6.84,1.15,.08],[-14.03,.79,1.42,8.74,.133],
    [-2.21,-1.45,7.2,1.36,.11],[12.38,-2.76,1.61,12.12,.338],
    [25.73,6.04,9.71,1.45,.084],[43.56,7.25,1.65,11.39,.086],[5.11,13.65,6.78,1.81,.41],
  ]) {
    ctx.save()
    ctx.translate(x,z)
    ctx.rotate(yaw)
    ctx.fillStyle='#00f'
    ctx.globalAlpha=.36+.51*random()
    ctx.fillRect(-w/2,-d/2,w,d)
    ctx.beginPath()
    ctx.rect(-w/2,-d/2,w,d)
    stroke('#0f0',.067,.5)
    stroke('#0f0',.31,.085)
    ctx.restore()
  }
  for(let i=0;i<46;i++) {
    let x=-76+127*random(),z=-15+31*random()
    const a=Math.PI*random()
    ctx.beginPath()
    ctx.moveTo(x,z)
    for(let j=0,n=9+25*random();j<n;j++){
      const k=a+1.65*(random()-.5),r=random()*.31
      x+=r*Math.cos(k)
      z+=r*Math.sin(k)
      ctx.lineTo(x,z)
    }
    stroke('#0f0',.04,.6)
    stroke('#0f0',.146,.09)
  }
  for(const [x,z] of covers){
    ctx.beginPath()
    ctx.arc(x,z,.386,0,Math.PI*2)
    stroke('#0f0',.12,.83)
    stroke('#00f',.36,.47)
    stroke('#0f0',.53,.18)
  }
  const map=new CanvasTexture(canvas)
  map.name='Shibuya · crossings, wheel polish and utility cuts'
  map.flipY=false
  map.anisotropy=4
  return map
}
