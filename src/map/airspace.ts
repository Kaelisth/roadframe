import type { LocalFrame } from '../core/geo'
import type { Grade } from './grade'
import type { TileData } from './types'
import { landmarkSites } from './landmarkFootprints'
import { elevated } from './eastRiver'
import { sights } from './sights'

const step=2.5,half=130,n=half*2+1
export interface Eye {x:number;y:number;z:number}

/** A conservative 2.5 m roof chart for a single flight. Work entirely in
 * metres relative to the parked car. No scene traversal, texture readback,
 * or references to a tile after its cells leave the stream. */
export class Airspace {
  private readonly raster=new Int16Array(n*n)
  readonly range:number
  readonly origin:Eye
  constructor(anchor:Eye,frame:LocalFrame,tiles:Iterable<Readonly<TileData>>,private grade?:Grade){
    this.origin={x:anchor.x,y:anchor.y,z:anchor.z}
    this.range=Math.min(312,.79*frame.tileSize(15))
    const intersections:number[]=[]
    for(const tile of tiles){
      const p=tile.plan
      if(!p)continue
      const transform=frame.tileTransform(tile.id)
      // The expressway, its overhead frames and the toll canopy are
      // open underneath. They do not belong to the building roof raster.
      // Preserve clear air above them even when launching on Route 246.
      if(grade?.valley)for(const line of tile.centerlines??[]){
        const axis=line.crossing
        if(!axis?.shuto)continue
        const points=line.points
        for(let j=2;j<points.length;j+=2){
          const u=.5*(points[j]+points[j-2]),v=.5*(points[j+1]+points[j-1])
          const dx=points[j]-points[j-2],dz=points[j+1]-points[j-1]
          const h=Math.ceil(elevated(axis,u,v)+(axis.shuto==='main'?11:8))
          this.protect(transform.x+u*transform.scale-anchor.x,transform.z+v*transform.scale-anchor.z,
            h,Math.hypot(dx,dz)*transform.scale+1.2,line.width+2,Math.atan2(-dz,dx))
        }
      }
      const pitch=transform.scale/(8*step)
      const x=half+(transform.x-anchor.x)/step,z=half+(transform.z-anchor.z)/step
      const size=frame.tileSize(tile.id.z)/step
      if(x>=n||z>=n||x+size<0||z+size<0)continue
      for(let j=0;j<p.length;){
        const count=p[j++],h=p[j++],end=j+Math.abs(count)*2
        if(end>p.length)break
        // A courtyard narrower than the rotors is not a landing site.
        // Negative counts are holes, negative categories are surfaces.
        if(count>=3 && h>0)this.fill(p,j,end,x,z,pitch,h,intersections)
        j=end
      }
    }
    for(const site of landmarkSites){
      const loc=frame.toLocal(site.lon,site.lat)
      const h={tokyo:62,'san-francisco':263,'new-york':444,paris:50}[site.id]
      this.protect(loc.x-anchor.x+site.east,loc.z-anchor.z+site.south,h,site.width,site.depth,site.yaw)
    }
    // Freestanding bridge towers do not occur in the street atlas.
    for(const site of sights){
      const loc=frame.toLocal(site.lon,site.lat)
      const h={'tokyo-tower':333,eiffel:330,gate:232,brooklyn:86,fuji:0}[site.id]
      for(const [offset,w,d] of site.footprints)this.protect(
        loc.x-anchor.x+offset*Math.sin(site.yaw),loc.z-anchor.z+offset*Math.cos(site.yaw),h,w,d,site.yaw)
    }
  }

  private fill(p:Int16Array,start:number,end:number,x:number,z:number,scale:number,h:number,edges:number[]){
    let left=n,right=0,low=n,high=0
    for(let j=start;j<end;j+=2){
      const a=x+p[j]*scale,b=z+p[j+1]*scale
      left=Math.min(left,a);right=Math.max(right,a)
      low=Math.min(low,b);high=Math.max(high,b)
    }
    if(right<0||left>=n||high<0||low>=n)return
    for(let row=Math.max(0,Math.ceil(low));row<n && row<high;row++){
      edges.length=0
      for(let j=start,k=end-2;j<end;k=j,j+=2){
        const a=z+scale*p[k+1],b=z+scale*p[j+1]
        if((a>row)===(b>row))continue
        edges.push(x+scale*(p[k]+(p[j]-p[k])*(row-a)/(b-a)))
      }
      edges.sort((a,b)=>a-b)
      for(let k=0;k+1<edges.length;k+=2){
        const last=Math.min(n-1,Math.ceil(edges[k+1]))
        for(let col=Math.max(0,Math.floor(edges[k]));col<=last;col++){
          const i=row*n+col
          this.raster[i]=Math.max(this.raster[i],h)
        }
      }
    }
  }

  private protect(x:number,z:number,h:number,w:number,d:number,yaw:number){
    const radius=.5*Math.hypot(w,d)
    if(Math.hypot(x,z)>this.range+radius+10)return
    const u=Math.cos(yaw),v=Math.sin(yaw)
    for(let row=Math.max(0,half+Math.floor((z-radius)/step));row<n&&row<=half+(z+radius)/step;row++)
      for(let col=Math.max(0,half+Math.floor((x-radius)/step));col<n&&col<=half+(x+radius)/step;col++){
        const a=(col-half)*step-x,b=(row-half)*step-z
        if(Math.abs(u*a-v*b)>.5*w+1||Math.abs(v*a+u*b)>.5*d+1)continue
        const i=row*n+col
        this.raster[i]=Math.max(this.raster[i],h)
      }
  }

  /** Highest obstacle, expressed as rise above launch. Pad thin roofs by a
   * grid cell. The camera controller handles braking and vertical clearance. */
  floor(x:number,z:number){
    const a=this.origin
    const ground=(this.grade?.ground(a.x+x,a.z+z)??0)-a.y
    const ix=half+Math.round(x/step),iz=half+Math.round(z/step)
    const cell=iz*n+ix
    let h=0
    if(ix>0&&ix<n-1&&iz>0&&iz<n-1)for(let j=cell-n;j<=cell+n;j+=n){
      h=Math.max(h,this.raster[j-1],this.raster[j],this.raster[j+1])
    }
    return ground+h
  }
}
