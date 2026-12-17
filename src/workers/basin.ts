import { mercatorOf, tileCorner, WORLD_SIZE } from '../core/geo'
import type { TileId } from '../map/types'
import { clipFace, clipLine, signedArea, type Point } from './clipping'

interface Surface {
  indices:number[]
  vertex(p:Point,y:number,tint:number,shade?:number,nx?:number,ny?:number,nz?:number):number
  face(points:Point[],y:number,tint:number,span:number):void
}
const sites=[
  [37.8199,-122.4786,60,2180], // Golden Gate
  [40.7061,-73.9969,34,1630], // East River
  [48.8590,2.292,7,1290],    // Seine
  [35.5118,138.764,9,2200],  // Kawaguchiko
].map(([lat,lon,drop,range])=>({...mercatorOf(lon,lat),range,drop}))

/** Road simulation lives in a locally level tangent plane. In the featured
 * crossings we lower the river/bay relative to it, rather than moving one
 * bridge out of alignment with the road physics and the approach roads. */
export function dropAt(id:TileId,span:number) {
  const corner=tileCorner(id), scale=span/(WORLD_SIZE / 2**id.z)
  return sites.find(p=>Math.hypot((p.x-corner.x)*scale-span*.5,(p.z-corner.z)*scale-span*.5)<p.range)?.drop||0
}

type Side={x0:number;x1:number;start:number;end:number;green:boolean;winding:number}
const xAt=(a:Side,z:number)=>a.x0+(a.x1-a.x0)*(z-a.start)/(a.end-a.start)

/** Planar subdivision of the inverse water polygons. Scan between successive
 * boundary Z events; each interval has linear edges. Unlike triangulating a
 * polygon with a touching hole this works when the sea fills an entire tile,
 * and it preserves islands and shorelines crossing any corner. */
export class Basin {
  private rings:Point[][]=[]
  private parks:Point[][]=[]
  constructor(private size:number, readonly drop:number) {}
  get active() { return this.rings.length>0 }
  green(rings:Point[][]) {
    for (const r of rings) {
      const clipped=clipFace(r,this.size)
      if (clipped.length>2) this.parks.push(clipped)
    }
  }
  add(rings:Point[][],surface:Surface) {
    for (const ring of rings) {
      const path=clipFace(ring,this.size)
      if (path.length<3) continue
      this.rings.push(path)
      for (let i=0;i<ring.length;i++) {
        const edge=clipLine(ring[i],ring[(i+1)%ring.length],this.size)
        if (!edge) continue
        const [a,b]=edge
        if ([0,this.size].some(v=>Math.abs(a.x-v)+Math.abs(b.x-v)<.005 || Math.abs(a.z-v)+Math.abs(b.z-v)<.005)) continue
        const dx=b.x-a.x,dz=b.z-a.z, length=Math.hypot(dx,dz)
        if (length<.002) continue
        const nx=dz/length,nz=-dx/length
        // Outward face from an OMT clockwise water ring looks into the water.
        const k=surface.vertex(a,-this.drop-.35,0x555f64,.47,-nx,0,-nz)
        surface.vertex(b,-this.drop-.35,0x555f64,.47,-nx,0,-nz)
        surface.vertex(b,-.053,0xb4b1a6,1,-nx,0,-nz)
        surface.vertex(a,-.053,0xb4b1a6,1,-nx,0,-nz)
        surface.indices.push(k,k+1,k+2,k,k+2,k+3)
      }
    }
  }
  land(surface:Surface) {
    if (!this.active && !this.parks.length) return
    const events=new Set<number>([0,this.size]), sides:Side[]=[]
    for (const rings of [this.rings,this.parks]) for (const ring of rings) {
      if (Math.abs(signedArea(ring))<.0001) continue
      for (let i=0;i<ring.length;i++) {
        let a=ring[i], b=ring[(i+1)%ring.length]
        events.add(a.z)
        if (a.z===b.z) continue
        const winding=a.z>b.z?1:-1
        if (b.z<a.z) [a,b]=[b,a]
        sides.push({start:a.z,end:b.z,x0:a.x,x1:b.x,green:rings===this.parks,winding})
      }
    }
    sides.sort((a,b)=>a.start-b.start)
    const levels=[...events].sort((a,b)=>a-b)
    type Patch={left?:Side;right?:Side;from:number;to:number;green:boolean}
    const patches=new Map<Side|undefined,Patch>()
    const send=({left,right,from:a,to:b,green}:Patch)=>{
      const l0=left?xAt(left,a):0, l1=left?xAt(left,b):0
      const r0=right?xAt(right,a):this.size, r1=right?xAt(right,b):this.size
      if (r0+r1-l0-l1<.00001) return
      surface.face([{x:l0,z:a},{x:r0,z:a},{x:r1,z:b},{x:l1,z:b}],
        green?.025:-.065,green?0x9fb59b:0x9d9c96,this.size)
    }
    let active:Side[]=[],cursor=0
    for (let i=1;i<levels.length;i++) {
      const a=levels[i-1],b=levels[i],mid=(a+b)*.5
      if (b-a<.000001) continue
      while (cursor<sides.length && sides[cursor].start<mid) active.push(sides[cursor++])
      active=active.filter(side=>side.end>mid)
      const split=[a,b]
      // OMT landcover and hydrography are independent polygon sets. Split
      // strips at their intersections so water always wins, even on islands.
      active.sort((l,r)=>xAt(l,a)-xAt(r,a))
      for (let j=1;j<active.length;j++) for (let k=0;k<j;k++) {
        const l=active[k],r=active[j], end=xAt(l,b)-xAt(r,b)
        if (end<=0) continue
        const start=xAt(r,a)-xAt(l,a)
        if (start>0) split.push(a+(b-a)*start/(start+end))
      }
      split.sort((l,r)=>l-r)
      for (let k=1;k<split.length;k++) {
        const start=split[k-1],end=split[k],z=(start+end)*.5
        if (end-start<1e-7) continue
        active.sort((l,r)=>xAt(l,z)-xAt(r,z))
        let water=0, park=0, left:Side|undefined
        for (let j=0;j<=active.length;j++) {
          const right=active[j]
          if (!water && (park||this.active)) {
            const prev=patches.get(left)
            if (prev && prev.right===right && prev.to===start && prev.green===!!park) prev.to=end
            else {
              if (prev) send(prev)
              patches.set(left,{left,right,from:start,to:end,green:!!park})
            }
          }
          if (!right) break
          if (right.green) park+=right.winding
          else water+=right.winding
          left=right
        }
      }
    }
    for (const patch of patches.values()) send(patch)
    this.rings=[]
    this.parks=[]
  }
}
