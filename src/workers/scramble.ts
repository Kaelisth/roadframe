import { eastCut,forkArm,forkRing,northCut } from '../map/fork'
import { forkPaving } from './forkPaving'
import { tactilePaths, zebraPaths } from '../map/square'
import shape from '../data/crossing.bin?url&inline'
import { mercatorOf, SPAWN, tileCorner, WORLD_SIZE } from '../core/geo'
import type { TileId } from '../map/types'
import { signedArea, triangulate, type Point } from './clipping'
import { carriageway,measuredApproach,stationRoad } from './meiji'
import { Sections } from './sections'
import { facet } from './facets'
import type { RoadOptions, TileBuilder } from './geometry'
import type { RoadBatch } from './markings'
import type { FurnitureSampler } from './furniture'

const origin = mercatorOf(SPAWN.lon, SPAWN.lat)
const scale = Math.cos(SPAWN.lat * Math.PI / 180)
const deck = .35
const white = 0xe3e0d6

/** The plaza, pavements and curb lips are measured MLIT transport polygons.
 * OSM still owns topology, direction, lanes and physics. The graphic paint
 * and signals are a local reconstruction, not surveyed traffic controls. */
export class Scramble {
  static forTile(id: TileId, size: number) {
    const corner = tileCorner(id)
    const ratio = size / (WORLD_SIZE / 2 ** id.z)
    const x = (origin.x - corner.x) * ratio, z = (origin.z - corner.z) * ratio
    if (x < -310 || x > size + 110 || z < -205 || z > size + 280) return
    return new Scramble(x, z, ratio / scale, size)
  }

  private constructor(readonly x: number, readonly z: number, readonly k: number, readonly span: number) {}

  private at = (x: number, z: number): Point => ({ x: this.x + x * this.k, z: this.z + z * this.k })

  road(builder: TileBuilder, points: Point[], options: RoadOptions) {
    if (options.layer || options.tunnel || options.bridge) return builder.road(points, options)
    // The two alleys flanking the west exit share surveyed storefronts
    // with the square. The default 6 m OMT strip cuts through the glass.
    // Retain the original junction nodes and move only the interior of
    // each approach, so plan, pavement and the collision index agree.
    if(options.class==='minor'){
      const aligned=[points[0]]
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i]
        const north=a.z<b.z?a:b,south=a.z<b.z?b:a
        const at=(p:Point,x:number,z:number)=>Math.abs((p.x-this.x)/this.k-x)<.85&&Math.abs((p.z-this.z)/this.k-z)<.85
        const path=at(north,-55.34,-63.27)&&at(south,-61.65,-6.01)?
          [[-57.64,-53.5],[-61.18,-21.1]]:
          at(north,-60.2,26.49)&&at(south,-59.23,41.05)?[[-60.85,36.9]]:[]
        for(const [x,z] of a===north?path:path.reverse())aligned.push(this.at(x,z))
        aligned.push(b)
      }
      points=aligned.map(p=>Math.abs((p.x-this.x)/this.k+60.2)<.85&&Math.abs((p.z-this.z)/this.k-26.49)<.85?
        this.at(-61.51,26.49):p)
    }
    // OMT labels are associated only after geometry is complete. Match
    // the two longitudinal carriageways geographically instead of by name.
    const direction=options.class==='primary'?options.oneWay??0:0
    const approach=options.class==='tertiary'
    if(direction||approach){
      // Two long clipped lines straddle the edge of the surveyed plan.
      // Insert points at the limits, retaining their collinearity and keys.
      const line=[points[0]]
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i]
        // Miyamasuzaka arrives as a 164 m line. Its midpoint is beyond
        // the survey, but the last 58 m have real kerbs and crossings.
        if(approach&&Math.abs(a.x-b.x)>2*Math.abs(a.z-b.z)){
          for(const offset of a.x<b.x?[95,245]:[245,95]){
            const x=this.x+offset*this.k
            if((a.x-x)*(b.x-x)>=0)continue
            const z=a.z+(b.z-a.z)*(x-a.x)/(b.x-a.x)
            const north=(z-this.z)/this.k
            if(north> -29&&north<12)line.push({x,z})
          }
        }else if(direction)for(const offset of a.z<b.z?[-272,178]:[178,-272]){
          const z=this.z+offset*this.k
          if((a.z-z)*(b.z-z)>=0||Math.abs(a.x-b.x)>1.18*Math.abs(a.z-b.z))continue
          const x=a.x+(b.x-a.x)*(z-a.z)/(b.z-a.z)
          if(measuredApproach((x-this.x)/this.k,offset))line.push({x,z})
        }
        line.push(b)
      }
      points=line
    }
    // End ordinary pavement at the three measured mouths. Split the
    // OSM lines *on* their original axis, retaining direction and length.
    if(approach){
      const parts=[points[0]]
      for(let i=1;i<points.length;i++){
        const a=points[i-1],b=points[i]
        for(const cut of a.x<b.x?[northCut,eastCut]:[eastCut,northCut]){
          const x=this.x+cut*this.k
          if((a.x-x)*(b.x-x)>=0)continue
          const z=a.z+(b.z-a.z)*(x-a.x)/(b.x-a.x)
          if(Math.abs((z-this.z)/this.k-(cut===northCut?-21.71:-5.29))<1.1)parts.push({x,z})
        }
        parts.push(b)
      }
      points=parts
    }
    const onFork=(a:Point,b:Point)=>approach&&forkArm(
      (a.x-this.x)/this.k,(a.z-this.z)/this.k,(b.x-this.x)/this.k,(b.z-this.z)/this.k)
    const classify = (a: Point, b: Point) => {
      const x = ((a.x + b.x) * .5 - this.x) / this.k, z = ((a.z + b.z) * .5 - this.z) / this.k
      if(options.class==='minor'&&x> -54&&x< -49&&z>48&&z<54)
        return Math.min(options.width,3.58)
      if(options.class==='minor'&&x> -63&&x< -55&&z> -62&&z<42&&Math.abs(b.z-a.z)>1.85*Math.abs(b.x-a.x))
        return Math.min(options.width,3.58)
      if(measuredApproach(x,z)){
        if(!direction||Math.abs(a.x-b.x)>1.18*Math.abs(a.z-b.z))return options.width
        const north=(Math.min(a.z,b.z)-this.z)/this.k,south=(Math.max(a.z,b.z)-this.z)/this.k
        return carriageway(north,south,(b.z-a.z)*direction>0,options.width)
      }
      if (x < -107 || x > 54 || z < -28 || z > 32) return 0
      if (x < -32 && (z < -15 || z > 4)) return 0
      if (x > 31 && (z < -5 || z > 15)) return 0
      // Dōgenzaka has a 15–16 m measured carriageway. Reserve a gutter
      // along both sides, and leave narrower connecting alleys unchanged.
      if (options.class === 'tertiary' && Math.abs(b.x-a.x) > 2 * Math.abs(b.z-a.z) &&
        z < 9 && z > -10 && !options.oneWay) return Math.max(13.4, options.width)
      return options.width
    }
    let first = 0
    for (let i = 1; i < points.length; i++) {
      const width = classify(points[i-1], points[i]),fork=onFork(points[i-1],points[i])
      if (i < points.length-1 && classify(points[i], points[i+1]) === width&&onFork(points[i],points[i+1])===fork) continue
      builder.road(points.slice(first, i+1), {
        ...options, width: width || options.width, plaza: width > 0||fork,
        fork:fork?{x:this.x,z:this.z,k:this.k}:undefined,
        startNode: first === 0 && options.startNode, endNode: i === points.length-1 && options.endNode,
      })
      first = i
    }
  }

  add(batch: RoadBatch, furniture: FurnitureSampler) {
    // Elevated railway canopy and retaining walls. Keep tree crowns and
    // tall lamp poles outside the structural envelope of the rail bridge.
    furniture.footprint([[this.at(63,-18),this.at(92,-18),this.at(99,24),this.at(65,24)]])
    stationRoad(batch,this.at,this.span)
    furniture.footprint([forkRing.map(([x,z])=>this.at(x,z))])
    forkPaving(batch,this.at,this.span)
    const coords = new Sections(shape)
    for (const type of ['asphalt', 'walk', 'lip'] as const) {
      const height = type === 'asphalt' ? deck-.019 : type === 'walk' ? deck+.15 : deck+.164
      const tint = type === 'asphalt' ? 0x626d74 : type === 'walk' ? 0xd3cfc2 : 0xbebfb9
      batch.setFinish(20, 1, type === 'asphalt' ? -1 : 2)
      for (const rings of coords.polygons()) {
        const { points, indices } = triangulate(rings)
        const vertex = (p: Point, y: number) => ({
          ...this.at(p.x, p.z), y, u: type === 'lip' ? .1 : p.x + 180, v: p.z,
        })
        for (let i = 0; i < indices.length; i += 3) {
          const tri = [points[indices[i]], points[indices[i+2]], points[indices[i+1]]]
          facet(batch, tri.map(p => vertex(p, height)), tint, this.span)
        }
        if (type === 'walk') {
          for (const [i, ring] of rings.entries()) {
            const turn = (signedArea(ring) < 0) !== (i > 0)
            for (let j = 0; j < ring.length; j++) {
              const a = ring[j], b = ring[(j+1)%ring.length]
              const side = [vertex(a, -.01), vertex(a, height), vertex(b, height), vertex(b, -.01)]
              facet(batch, turn ? side.reverse() : side, 0x9a9996, this.span)
            }
          }
        }
      }
    }

    const line = (ax: number, az: number, bx: number, bz: number, width: number,
      y = deck+.008, tint = white) => {
      const len = Math.hypot(bx-ax, bz-az)
      const dx = (az-bz)/len*width*.5, dz = (bx-ax)/len*width*.5
      const p = (x: number, z: number, u: number, v: number) => ({ ...this.at(x,z), y, u, v })
      batch.setFinish(2,1,1)
      facet(batch, [p(ax-dx,az-dz,0,0),p(ax+dx,az+dz,width,0),
        p(bx+dx,bz+dz,width,len),p(bx-dx,bz-dz,0,len)], tint, this.span)
    }

    // Five distinct zebra crossings, including the diagonal across Hachikō Square.
    function zebra(ax: number, az: number, bx: number, bz: number, width: number, lift = 0) {
      const len = Math.hypot(bx-ax, bz-az)
      const n = Math.max(3,Math.round(len/1.1)), dx = (bx-ax)/n, dz = (bz-az)/n
      const u = -width*.5*(bz-az)/len, v = width*.5*(bx-ax)/len
      for (let i=0;i<n;i++) {
        const x = ax + dx*(i+.5), z = az + dz*(i+.5)
        line(x-u,z-v,x+u,z+v,.53,deck+.008+lift)
      }
    }
    for(const [i,[ax,az,bx,bz,width]] of zebraPaths.entries()) zebra(ax,az,bx,bz,width,i===1?.001:0)
    zebra(-79.4,-11.6, -77.5,5.2, 3.8)
    line(-30.2,-12.55,-33.8,2.4,.42)
    line(43,-1.9,41.4,13.2,.42)
    line(16.4,-25.2,29.2,-20.3,.42)
    line(-74,-4.5,-56,-6.1,.2,deck+.008,0xe8a344)
    line(-56,-6.1,-32,-5.3,.2,deck+.008,0xe8a344)
    for (const s of [-1,1]) for (let i=0; i<5; i++) {
      const a = -72+i*8.3
      const z = -5.7 + s*3.47
      line(a,z,a+4,z-.08,.17)
    }
    for (const [ax,az,bx,bz] of [[-73.6,-11.89,-65,-13.28],[-65,-13.28,-55,-14.47],[-55,-14.47,-44,-14.61],[-44,-14.61,-30,-12.4],
      [-71.5,3.94,-53,1.05],[-53,1.05,-33,1.9]]) line(ax,az,bx,bz,.16)
    // Tactile warning strips and the clear walking sections share the curb survey.
    for (const [ax,az,bx,bz] of tactilePaths) {
      line(ax,az,bx,bz,.36,deck+.168,0xe7b637)
      furniture.promenade(this.at(ax,az),this.at(bx,bz),deck)
    }
    for (const [x,z,yaw] of [[-16.1,-11.85,.17],[-29.7,4.8,3.32],[31,14.2,3.18],
      [12.2,-23.15,1.37],[29.3,-10.95,-1.38],[-74.7,6.3,3.0],[-75.8,-13.9,.05]]) {
      const p = this.at(x,z)
      furniture.crossing(p.x,p.z,yaw,deck)
    }
  }
}
