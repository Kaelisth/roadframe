import payload from '../data/relief/structures/chalets.bin?url&inline'
import { facet,type FacetBatch } from './facets'
import { overlapsTile,type Point } from './clipping'
import type { Grade } from '../map/grade'

type V=Point&{y:number}
type House={vertices:V[];rings:number[][];roof:number;faces:number[];seed:number;base:number}
let survey:House[]|undefined

/** Explicit metre scales avoid applying a single 16 bit quantisation over
 * the valley's full height range. The lowest floor is not the street level. */
export function huts(){
  if(survey)return survey
  const raw=Uint8Array.from(atob(payload.slice(payload.indexOf(',')+1)),c=>c.charCodeAt(0))
  const data=new DataView(raw.buffer)
  let p=0
  const short=()=>{p+=2;return data.getInt16(p-2,true)}
  const houses:House[]=[]
  while(p<raw.length){
    const cx=short()/2,cz=short()/2,base=short()/16
    const count=short(),roof=short()*3,total=roof+short()*3,n=raw[p++]
    const index=()=>count<256?raw[p++]:short()
    const vertices=Array.from({length:count},()=>({x:cx+short()/64,z:cz+short()/64,y:base+short()/64}))
    const faces=Array.from({length:total},index)
    const rings=Array.from({length:n},()=>Array.from({length:short()},index))
    houses.push({vertices,faces,rings,roof,seed:Math.abs(Math.round(cx*7381+cz*2791)),base})
  }
  survey=houses
  return houses
}

function contains(ring:Point[],p:Point) {
  let hit=false
  for(let i=0,j=ring.length-1;i<ring.length;j=i++){
    const a=ring[i],b=ring[j]
    if((a.z>p.z)!==(b.z>p.z)&&p.x<a.x+(p.z-a.z)*(b.x-a.x)/(b.z-a.z))hit=!hit
  }
  return hit
}

function centre(r:Point[]) {
  let x=0,z=0
  for(const p of r){x+=p.x;z+=p.z}
  return {x:x/r.length,z:z/r.length}
}

function fittings(batch:FacetBatch,grade:Grade,span:number,ring:V[],floor:number,cap:number,seed:number) {
  const hardwood=0x553b2d
  const green=[0x253d31,0x314439,0x39383a,0x633632][seed%4]
  const storeys=Math.min(5,Math.max(1,Math.floor((cap-floor+.59)/2.87)))
  const pitch=(cap-floor)/storeys
  const at=(p:Point,y:number,u=0,v=-1)=>({...p,y,u,v})
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length]
    const length=Math.hypot(b.x-a.x,b.z-a.z)
    if(length<.12)continue
    const dx=(b.x-a.x)/length,dz=(b.z-a.z)/length
    const pos=(u:number,d:number)=>({x:a.x+u*dx+d*dz,z:a.z+u*dz-d*dx})
    function panel(x:number,y:number,w:number,h:number,d:number,tint:number,texture=-1){
      const l=pos(x-w/2,d),r=pos(x+w/2,d)
      const top=texture===-1?-1:texture+1
      facet(batch,[at(l,y-h/2,0,texture),at(l,y+h/2,0,top),at(r,y+h/2,1,top),at(r,y-h/2,1,texture)],tint,span)
    }
    function capstone(x:number,y:number,w:number,d:number,tint:number) {
      const l=pos(x-w/2,-.026),r=pos(x+w/2,-.026)
      const L=pos(x-w/2,d),R=pos(x+w/2,d)
      facet(batch,[at(l,y),at(r,y),at(R,y),at(L,y)],tint,span)
      panel(x,y-.06,w,.121,d,tint)
    }
    const lo=Math.min(a.y,b.y,grade.elevation(a.x,a.z),grade.elevation(b.x,b.z))-5
    facet(batch,[at(a,lo,0,-1029),at(a,a.y+.019,0,-1024),at(b,b.y+.019,length,-1024),at(b,lo,length,-1029)],0x786d65,span)
    if(pitch<2.16||length<1.55)continue
    const count=Math.min(25,Math.max(1,Math.floor((length+.27)/(pitch>3?2.86:2.46))))
    const stride=length/count
    const inn=storeys>=3
    const trim=inn?0xf2e7ce:0xcab99b
    for(let k=0;k<storeys;k++){
      const low=floor+k*pitch
      panel(length*.5,low+.126,length,.183,.039,inn?0xae9b81:hardwood)
      for(let j=0;j<count;j++){
        const x=(j+.5)*stride,door=!k&&count>=3&&j===(count>>1)
        const p=pos(x,.175),ground=grade.elevation(p.x,p.z)
        const h=door?Math.min(2.43,pitch*.82):Math.min(1.79,pitch*.543)
        const sill=door?Math.max(low,ground+.069):low+pitch*.273
        if(ground>sill+.22||sill+h>cap-.12)continue
        const w=Math.min(door?1.29:1.045,stride*.45)
        const cy=sill+h*.5
        panel(x,cy,w+.18,h+.171,.061,door?hardwood:trim)
        panel(x,cy,w,h,.078,door?0x4c3627:0x355061,door?-1:(seed+i+3*j+7*k)%11<3?-1536:-1792)
        panel(x,cy,w*.06,h,.09,trim)
        panel(x,cy+h*.181,w,.052,.093,trim)
        if(door){
          capstone(x,sill+h+.174,w+.652,.547,hardwood)
          capstone(x,sill+.006,w+.351,.482,0x8a8277)
          continue
        }
        capstone(x,sill+.003,w+.28,.211,trim)
        if(inn&&stride>2.29){
          for(const s of [-1,1]){
            const mid=x+s*w*.848
            panel(mid,cy,w*.436,h,.09,green)
            panel(mid,cy+h*.298,w*.39,.072,.1,hardwood)
            panel(mid,cy-h*.298,w*.39,.072,.1,hardwood)
          }
        }
      }
    }
  }
}

/** Survey roofs keep all hips, dormer cuts and chimney returns. No
 * additional material or draw. OSM remains the authoritative road deck. */
export function settlement(batch:FacetBatch,grade:Grade,span:number) {
  const ratio=grade.step/12,ox=(grade.lowX+grade.highX)*.5,oz=(grade.lowZ+grade.highZ)*.5
  const masks:Point[][]=[]
  for(const {vertices,rings,roof,faces,seed,base} of huts()){
    const pt=(v:V)=>({x:ox+v.x*ratio,z:oz+v.z*ratio,y:v.y})
    const loops=rings.map(indices=>indices.map(i=>pt(vertices[i])))
    if(!loops.some(r=>overlapsTile(r,span,3)))continue
    const v=vertices.map(pt)
    let eaves=Infinity,road=Infinity
    for(let i=0;i<roof;i++)eaves=Math.min(eaves,v[faces[i]].y)
    for(const r of loops)for(const a of r)road=Math.min(road,grade.elevation(a.x,a.z))
    const ground=Math.max(base+.346,Math.min(road+.289,base+3.24))
    const hotel=eaves-ground>7.2
    const slate=[0x676663,0x604c44,0x625956,0x565b5e][seed%4]
    const wall=hotel?0xd7c8af:[0xb5835c,0x845842,0x917058,0xaea28f][seed%4]
    for(let j=0;j<faces.length;j+=3){
      const roofPart=j<roof
      const corners=[v[faces[j]],v[faces[j+1]],v[faces[j+2]]]
      const tri=corners.map(p=>{
        const a=p.x-v[0].x,b=p.z-v[0].z
        return {...p,u:roofPart?a:a+b,v:roofPart?-640+b*.53+(p.y-eaves)*.68:
          hotel?-1:-896+p.y-ground}
      })
      facet(batch,tri,roofPart?slate:wall,span)
      if(roofPart)facet(batch,tri.reverse(),0x47382f,span)
    }
    for(const loop of loops) {
      fittings(batch,grade,span,loop,ground,eaves,seed)
      masks.push(loop)
    }
  }
  const midpoints=masks.map(centre)
  return (osm:Point[])=>{
    const p=centre(osm)
    return masks.some((r,i)=>contains(r,p)||contains(osm,midpoints[i])||
      osm.filter(a=>contains(r,a)).length>osm.length*.35)
  }
}
