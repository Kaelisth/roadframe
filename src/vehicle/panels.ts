import {
  BoxGeometry, BufferGeometry, CatmullRomCurve3, Color, Float32BufferAttribute,
  Quaternion, TubeGeometry, Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

export type Point = [number, number, number]
type Patch = (u: number, v: number) => Point
const white=0xffffff

/** One indexed mesh per finish. Parametric panels share their interior normals,
 * while seams, rolled edges and trim retain independently shaded surfaces. */
export class Panels {
  private readonly positions: number[] = []
  private readonly normals: number[] = []
  private readonly colors: number[] = []
  private readonly indices: number[] = []
  private readonly tint = new Color()

  add(g: BufferGeometry, tint = white) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal'), base = this.positions.length/3
    this.tint.setHex(tint)
    for (let i = 0; i < p.count; i++) {
      this.positions.push(p.getX(i),p.getY(i),p.getZ(i))
      this.normals.push(n.getX(i),n.getY(i),n.getZ(i))
      this.colors.push(this.tint.r,this.tint.g,this.tint.b)
    }
    if (g.index) {
      for (let i = 0; i < g.index.count; i++) this.indices.push(base + g.index.getX(i))
    } else {
      for (let i = 0; i < p.count; i++) this.indices.push(base + i)
    }
    g.dispose()
  }

  grid(width: number, height: number, sample: Patch, tint = white, reverse = false) {
    const positions: number[] = [], indices: number[] = []
    for (let j = 0; j <= height; j++) {
      for (let i = 0; i <= width; i++) {
        positions.push(...sample(i/width,j/height))
        if (!i || !j) continue
        const c = j * (width+1) + i, a = c - width - 2
        if (reverse) indices.push(a,c-1,a+1, a+1,c-1,c)
        else indices.push(a,a+1,c-1, a+1,c,c-1)
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position',new Float32BufferAttribute(positions,3))
    g.setIndex(indices)
    g.computeVertexNormals()
    // At a fan pole two adjacent samples can collapse to one point.
    // The far mesh welds duplicate positions and may make even that
    // unused corner visible. Never pass a zero normal to normalize().
    const n=g.getAttribute('normal')
    const valid=(i:number)=>n.getX(i)**2+n.getY(i)**2+n.getZ(i)**2>.25
    for(let i=0;i<n.count;i++)if(!valid(i)){
      let j=i
      for(let d=1;d<n.count;d++){
        if(i>=d&&valid(i-d)){j=i-d;break}
        if(i+d<n.count&&valid(i+d)){j=i+d;break}
      }
      if(j!==i)n.setXYZ(i,n.getX(j),n.getY(j),n.getZ(j))
      else n.setXYZ(i,0,1,0)
    }
    this.add(g,tint)
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, tint: number, radius = 0) {
    const g = radius ? new RoundedBoxGeometry(w,h,d,1,radius) : new BoxGeometry(w,h,d)
    this.add(g.translate(x,y,z),tint)
  }

  line(points: Point[], radius: number, tint = white, sides = 5) {
    const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p)))
    this.add(new TubeGeometry(curve, Math.max(2,points.length*2),radius,sides),tint)
  }

  bar(a: Point, b: Point, height: number, depth: number, tint: number) {
    const start = new Vector3(...a), end = new Vector3(...b)
    const direction = end.clone().sub(start)
    const g = new BoxGeometry(direction.length(),height,depth)
    const mid = start.lerp(end,.5)
    g.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(1,0,0),direction.normalize()))
    this.add(g.translate(mid.x,mid.y,mid.z),tint)
  }

  // Optional contiguous panel regions. These are expanded to a byte
  // per vertex only when the components are joined for drawing.
  private marks?:[number,number][]
  mark(id:number) {
    this.marks??=[]
    this.marks.push([this.positions.length/3,id])
  }

  get indexCount(){ return this.indices.length }

  finish() {
    const g = new BufferGeometry()
    g.setAttribute('position',new Float32BufferAttribute(this.positions,3))
    g.setAttribute('normal',new Float32BufferAttribute(this.normals,3))
    g.setAttribute('color',new Float32BufferAttribute(this.colors,3))
    g.setIndex(this.indices)
    if(this.marks)g.userData.marks=this.marks
    g.computeBoundingSphere()
    return g
  }
}
