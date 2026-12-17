import { calEnd,calStart,railAt,tracks,trackWidth } from '../map/california'
import type { RoadBatch } from './markings'
import { facet } from './facets'

/** The two running rails and the continuously moving cable slot follow
 * their own surveyed alignments through junctions. Conform to the terrain
 * in the same pass as markings. Leave the OSM navigable topology alone. */
export function tramway(batch:RoadBatch,site:{x:number;z:number;scale:number},span:number) {
  const {x,z,scale}=site
  batch.setFinish(13.8,4,3)
  for(const way of [0,1]){
    const path=[railAt(way,calStart),...tracks[way].filter(p=>p.x>calStart&&p.x<calEnd),railAt(way,calEnd)]
    for(let i=1;i<path.length;i++){
      const a=path[i-1],b=path[i]
      if(x+b.x*scale< -2||x+a.x*scale>span+2)continue
      const len=Math.hypot(b.x-a.x,b.z-a.z)
      const nx=(a.z-b.z)/len,nz=(b.x-a.x)/len
      const strip=(offset:number,width:number,y:number,color:number)=>{
        const edge=(p:typeof a,d:number)=>({x:x+(p.x+d*nx)*scale,z:z+(p.z+d*nz)*scale,y,u:d,v:p.x})
        facet(batch,[edge(a,offset-width*.5),edge(a,offset+width*.5),
          edge(b,offset+width*.5),edge(b,offset-width*.5)],color,span)
      }
      for(const s of [-1,1]){
        strip(s*trackWidth*.5,.198,.371,0x292933)
        strip(s*(trackWidth*.5+.029),.086,.376,0xb3b8bf)
      }
      strip(0,.243,.371,0x31323a)
      strip(0,.088,.375,0x090b0f)
      for(const s of [-1,1])strip(s*.068,.034,.378,0xb5ada4)
    }
  }
}
