import { forkEdges, forkOffset, forkRing } from '../map/fork'
import { triangulate, type Point } from './clipping'
import { facet } from './facets'
import type { RoadBatch } from './markings'

type XY=[number,number]
const length=([x,z]:XY,[u,v]:XY)=>Math.hypot(x-u,z-v)

/** Dōgenzaka and Bunkamura-dori, in the same chart as the Hachikō
 * transport survey. The curb goes round the peninsula in one sweep.
 * No end cap, planter, procedural shoulder or post inside the turn. */
export function forkPaving(batch:RoadBatch,at:(x:number,z:number)=>Point,span:number){
  const mesh=triangulate([forkRing.map(([x,z])=>at(x,z))])
  batch.setFinish(8,2,-1)
  const asphalt=mesh.points.map(p=>({...p,u:p.x,v:p.z,y:.34}))
  for(let i=0;i<mesh.indices.length;i+=3){
    const [a,b,c]=mesh.indices.slice(i,i+3)
    facet(batch,[asphalt[a],asphalt[c],asphalt[b]],0x626d74,span)
  }

  function sweep(line:XY[],lo:number,hi:number,base:number,top:number,colour:number,kind:number) {
    const inner=forkOffset(line,lo),outer=forkOffset(line,hi)
    const vertex=([x,z]:XY,y:number,u:number,v:number)=>({...at(x,z),y,u:8+u,v})
    batch.setFinish(8,2,kind)
    let v=0
    for(let i=1;i<line.length;i++){
      const next=v+length(line[i-1],line[i])
      facet(batch,[vertex(inner[i-1],base,lo,v),vertex(outer[i-1],top,hi,v),
        vertex(outer[i],top,hi,next),vertex(inner[i],base,lo,next)],colour,span)
      v=next
    }
  }
  const paint=(a:XY,b:XY,width:number,colour=0xe2e0d4)=>
    sweep([a,b],-width/2,width/2,.361,.361,colour,1)
  // At the eastern portal the original survey continues. Stop the
  // raised lip exactly on that walk, before the inner driving shoulder
  // tapers down to the nominal lane width.
  for(const line of [forkEdges[0].slice(0,-2),forkEdges[1].slice(2),forkEdges[2]]){
    sweep(line,0,.038,.306,.516,0xb5b5af,2)
    sweep(line,.038,.31,.516,.521,0xd4d4ca,2)
    sweep(line,.31,2.51,.518,.518,0xd2cfc4,2)
    sweep(line,2.51,2.51,.518,.02,0xa8a79e,2)
    sweep(line,-.35,-.23,.359,.359,0xdad9cf,1)
  }
  // A crossing at either western mouth. Keep the centres and the
  // width of the two exits independent, even when the map flips a way.
  const [south,north,island]=forkEdges
  for(const [a,b] of [[island.at(-1)!,south[0]],[north.at(-1)!,island[0]]]){
    const d=length(a,b),dx=(b[0]-a[0])/d,dz=(b[1]-a[1])/d
    const v=(u:number,k:number):XY=>[a[0]+u*dx+k*dz,a[1]+u*dz-k*dx]
    for(let i=0;i<9;i++){
      const x=d/2+(i-4)*.813
      paint(v(x,.81),v(x,3.78),.408)
    }
  }

  // Short, tapering lane guides follow the two exits. Advance by true
  // arc length so the marks do not stretch around the tighter bend.
  function guide(a:XY,b:XY,c:XY,d:XY){
    let metres=0,prev=a,phase=.22
    const cubic=(t:number,u=1-t):XY=>[0,1].map(i=>
      u**3*a[i]+3*u*u*t*b[i]+3*u*t*t*c[i]+t**3*d[i]) as XY
    for(let i=1;i<=80;i++){
      const q=cubic(i/80),seg=length(prev,q)
      if(metres+seg>=phase){
        const t=(i-1+(phase-metres)/seg)/80
        const speed=length(cubic(t),cubic(t+.001))*1000
        paint(cubic(t),cubic(Math.min(1,t+.817/speed)),.137)
        phase+=2.25
      }
      prev=q;metres+=seg
    }
  }
  guide([-81.23,-3.08],[-91.08,.07],[-96.56,3.91],[-105.56,7.05])
  guide([-81.65,-4.58],[-91.8,-5.41],[-92.18,-12.42],[-108.65,-19.42])
}
