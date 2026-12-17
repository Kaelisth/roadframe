import town from '../data/paris.bin?url&inline'
import surface from '../data/etoile.bin?url&inline'
import { Sections } from './sections'
import { measured,type Model } from './shibuya'
import { signedArea,triangulate,overlapsTile } from './clipping'
import { facet } from './facets'
import type { RoadBatch } from './markings'
import { WORLD_SIZE, mercatorOf, tileCorner } from '../core/geo'
import type { TileId } from '../map/types'
import type { Point } from './clipping'
import type { RoadOptions, TileBuilder } from './geometry'

export const parisPin={lon:2.2950,lat:48.8738}
const origin=mercatorOf(parisPin.lon,parisPin.lat)
const latScale=Math.cos(parisPin.lat*Math.PI/180)
const mainRadius=246
export const arcCentre={x:3,z:2}
// Bearings from east, clockwise. Widths leave a small shoulder inside
// the municipal cross sections, measured outside junction flares.
const radial=[
  [-2.696,25.6],[-2.167,12.6],[-1.704,11.8],[-1.124,19.7],
  [-.554,11.7],[-.095,18.8],[.463,25.2],[.988,12.8],[1.449,11.8],
  [2.013,11.7],[2.584,12.2],[3.074,14.65],
].map(([a,w])=>({x:Math.cos(a),z:Math.sin(a),w}))

let volumes:Model[]|undefined
export function readTownhouses(){
  const models:Model[]=[],input=new Sections(town)
  while(!input.done) {
    const top=input.read()*.1,polygons=input.polygons(),slate=input.polygons()
    const p=polygons[0][0][0]
    models.push({phase:Math.abs(Math.round(61*p.x+77*p.z))&4095,levels:[{top,polygons,slate}]})
  }
  return models
}

export class Etoile {
  static forTile(id:TileId,span:number){
    const corner=tileCorner(id),r=span*2**id.z/WORLD_SIZE
    const x=(origin.x-corner.x)*r,z=(origin.z-corner.z)*r,scale=r/latScale
    const margin=460*scale
    if(x<-margin||x>span+margin||z<-margin||z>span+margin)return
    return new Etoile(x,z,scale,span)
  }
  private constructor(readonly x:number,readonly z:number,readonly scale:number,readonly span:number){}
  point=(p:Point)=>({x:this.x+p.x*this.scale,z:this.z+p.z*this.scale})
  relative(p:Point) {
    return {x:(p.x-this.x)/this.scale-arcCentre.x,z:(p.z-this.z)/this.scale-arcCentre.z}
  }
  survey(id:TileId,builder:TileBuilder) {
    return measured(id,this.span,builder,this.x,this.z,this.scale,460*this.scale,volumes??=readTownhouses())
  }

  add(batch:RoadBatch) {
    const input=new Sections(surface)
    const circle=Array.from({length:124},(_,i)=>{
      const a=i/124*2*Math.PI
      return {x:arcCentre.x+51.76*Math.sin(a),z:arcCentre.z+51.76*Math.cos(a)}
    })
    const apronKeys=['street','walk','lip','zebra','island'] as const
    for (const kind of apronKeys) {
      const walk=kind==='walk'||kind==='island',lip=kind==='lip',zebra=kind==='zebra'
      const y=walk?.505:lip?.517:zebra?.368:.335
      const tint=walk?0xd6c9ba:lip?0xa6a69e:zebra?0xebe7de:0x646d72
      batch.setFinish(20,kind==='island'?-2:1,walk||lip?2:zebra?1:-1)
      for(const rings of kind==='island'?[[circle]]:input.polygons()){
        if(!overlapsTile(rings[0].map(this.point),this.span,0))continue
        const {points,indices}=triangulate(rings)
        const a=points[0],b=points[1]
        let longest=0,dx=b.x-a.x,dz=b.z-a.z
        if(zebra)for(let i=0;i<rings[0].length;i++){
          const a=rings[0][i],b=rings[0][(i+1)%rings[0].length]
          const n=Math.hypot(b.x-a.x,b.z-a.z)
          if(n>longest){longest=n;dx=(b.x-a.x)/n;dz=(b.z-a.z)/n}
        }
        const vertex=(p:Point,y:number)=>{
          const u=zebra?p.x*dx+p.z*dz:lip?.13:p.x+346
          return {...this.point(p),u,v:p.z,y}
        }
        const vertices=points.map(p=>vertex(p,y))
        if(zebra)batch.setFinish(20,0,1)
        for(let i=0;i<indices.length;i+=3) {
          facet(batch,[vertices[indices[i]],vertices[indices[i+2]],vertices[indices[i+1]]],tint,this.span)
        }
        if(!walk) continue
        for (const [i,ring] of rings.entries()){
          const reverse=(signedArea(ring)<0)!==(i>0)
          for(let j=0;j<ring.length;j++) {
            const a=ring[j],b=ring[(j+1)%ring.length]
            const strip=[vertex(a,-.04),vertex(a,y),vertex(b,y),vertex(b,-.04)]
            facet(batch,reverse?strip.reverse():strip,0x989693,this.span)
          }
        }
      }
    }
  }
  /** Split at the survey boundary, not at every OSM vertex. Keep
   * direction, true ends, ramps and cross-tile connectivity intact. */
  road(builder:TileBuilder,points:Point[],options:RoadOptions){
    if(options.layer||options.bridge||options.tunnel)return builder.road(points,options)
    const chain:Point[]=[points[0]]
    const widths:number[]=[]
    for(let i=1;i<points.length;i++){
      const a=this.relative(points[i-1]),b=this.relative(points[i])
      const dx=b.x-a.x,dz=b.z-a.z,d2=dx*dx+dz*dz
      if(d2<1e-8) continue
      const dot=a.x*dx+a.z*dz
      const det=dot*dot-d2*(a.x*a.x+a.z*a.z-mainRadius**2)
      const cuts=det<=0?[]:[(-dot-Math.sqrt(det))/d2,(-dot+Math.sqrt(det))/d2].filter(t=>t>1e-5&&t<.99999)
      let prev=0
      for(const t of [...cuts,1]){
        const x=a.x+dx*(prev+t)*.5,z=a.z+dz*(prev+t)*.5
        const radius=Math.hypot(x,z),along=Math.abs(dx*x+dz*z)/Math.sqrt(d2)
        const ring=radius>64&&radius<73&&along<12
        let width=0
        if(radius<=mainRadius) {
          width=options.width
          if(ring)width=27.2
          else if(along>radius*.96 && options.class!=='service') {
            const approach=radial.find(l=>x*l.x+z*l.z>radius*.986 && Math.abs(l.z*x-l.x*z)<12.5)
            if(approach) width=approach.w
          }
        }
        chain.push(t===1?points[i]:this.point({x:a.x+dx*t+arcCentre.x,z:a.z+dz*t+arcCentre.z}))
        widths.push(width)
        prev=t
      }
    }
    let start=0
    for(let i=0;i<widths.length;i++){
      if(widths[i+1]===widths[i]) continue
      const width=widths[i]
      builder.road(chain.slice(start,i+2),{...options,width:width||options.width,plaza:!!width,
        cobbles:width===27.2,startNode:start===0&&options.startNode,endNode:i===widths.length-1&&options.endNode})
      start=i+1
    }
  }
}
