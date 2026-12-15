import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute,
  Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Shape, SphereGeometry, Vector3,
} from 'three'
import { finishMonument, tokyoDisplay } from './landmarkFinish'
import type { LandmarkSite } from '../map/landmarkFootprints'

type Finish = 'masonry' | 'metal' | 'light'
type Point3 = [number, number, number]
const tau = Math.PI * 2

/** Bake the individual stones, mullions and lights into at most three draws.
 * Construction primitives are CPU-only and never reach the renderer. */
class Model {
  private readonly batches = new Map<Finish, { p: number[]; n: number[]; c: number[]; i: number[] }>()
  private readonly ledUV: number[] = []
  private readonly cube = new BoxGeometry(1,1,1)
  private readonly palette = new Map<number, Color>()

  private append(shape: BufferGeometry, tint: number, finish: Finish, x=0, y=0, z=0, w=1, h=1, d=1, yaw=0) {
    let b = this.batches.get(finish)
    if (!b) this.batches.set(finish, b = { p: [], n: [], c: [], i: [] })
    let rgb = this.palette.get(tint)
    if (!rgb) this.palette.set(tint, rgb = new Color(tint))
    const position = shape.getAttribute('position'), normal = shape.getAttribute('normal')
    const uv = shape.getAttribute('printUV')
    const offset = b.p.length / 3, cos = Math.cos(yaw), sin = Math.sin(yaw)
    for (let j = 0; j < position.count; j++) {
      const u = position.getX(j)*w, v = position.getZ(j)*d
      const nx = normal.getX(j), nz = normal.getZ(j)
      b.p.push(x + cos*u + sin*v, y + position.getY(j)*h, z - sin*u + cos*v)
      // Only cubes use nonuniform scale; their source normals lie on the axes.
      b.n.push(nx*cos + nz*sin, normal.getY(j), -nx*sin + nz*cos)
      b.c.push(rgb.r, rgb.g, rgb.b)
      if (finish==='light') this.ledUV.push(uv ? uv.getX(j) : .934, uv ? uv.getY(j) : .135)
    }
    const idx = shape.index
    for (let j = 0; j < (idx?.count ?? position.count); j++) b.i.push(offset + (idx ? idx.getX(j) : j))
  }

  add(shape: BufferGeometry, tint: number, finish: Finish = 'masonry') {
    this.append(shape, tint, finish)
    shape.dispose()
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number, color: number, finish: Finish = 'masonry', yaw = 0) {
    this.append(this.cube, color, finish, x, y, z, w, h, d, yaw)
  }

  drum(x: number, y: number, z: number, lower: number, upper: number, h: number, sides: number, color: number, finish?: Finish, yaw = 0) {
    this.add(new CylinderGeometry(upper, lower, h, sides).rotateY(yaw).translate(x, y, z), color, finish)
  }

  rod(start: Point3, end: Point3, r: number, color: number, finish?: Finish) {
    const a = new Vector3(...start), b = new Vector3(...end), delta = b.clone().sub(a)
    const shape = new CylinderGeometry(r, r, delta.length(), 6)
    shape.applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0,1,0), delta.normalize()))
    const mid = a.lerp(b, .5)
    this.add(shape.translate(mid.x, mid.y, mid.z), color, finish)
  }

  finish(site: LandmarkSite) {
    this.cube.dispose()
    const root = new Group()
    root.name = 'Landmark · ' + site.id
    const night = { value:1 }
    const display = site.id === 'tokyo' ? tokyoDisplay() : null
    let emit: MeshBasicMaterial | undefined
    for (const [kind, b] of this.batches) {
      const geometry = new BufferGeometry()
      geometry.setAttribute('position', new Float32BufferAttribute(b.p, 3))
      geometry.setAttribute('normal', new Float32BufferAttribute(b.n, 3))
      geometry.setAttribute('color', new Float32BufferAttribute(b.c, 3))
      if (display && kind==='light') geometry.setAttribute('uv',new Float32BufferAttribute(this.ledUV,2))
      geometry.setIndex(b.i)
      geometry.rotateY(site.yaw).translate(site.east, 0, site.south)
      geometry.computeBoundingSphere()
      const material = kind === 'light' ? (emit = new MeshBasicMaterial({ vertexColors: true, map:display }))
        : new MeshStandardMaterial({ vertexColors: true, roughness: kind === 'metal' ? .35 : .78, metalness: kind === 'metal' ? .53 : .05 })
      if (material instanceof MeshStandardMaterial) finishMonument(material,site,kind==='masonry',night)
      const mesh = new Mesh(geometry, material)
      mesh.name = site.name + ' · ' + kind
      root.add(mesh)
    }
    return {
      root,
      lighting(factor: number) {
        night.value = factor
        emit?.color.setScalar(display ? .88 + 1.16 * factor : .68 + 3.5 * factor)
      },
      dispose() {
        root.removeFromParent()
        display?.dispose()
        for (const child of root.children as Mesh<BufferGeometry, MeshStandardMaterial | MeshBasicMaterial>[]) {
          child.geometry.dispose()
          child.material.dispose()
        }
        root.clear()
      },
    }
  }
}

// Arch spandrel with a semicircular soffit. Its empty lower half remains a
// genuine passage when seen end-on, obliquely, or from underneath.
function spandrel(radius: number, spring: number, top: number, depth: number) {
  const shape = new Shape()
  shape.moveTo(-radius, spring)
  shape.absarc(0, spring, radius, Math.PI, 0, true)
  shape.lineTo(radius, top)
  shape.lineTo(-radius, top)
  shape.closePath()
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 12 }).translate(0, 0, -depth / 2)
}

function voussoir(start: number, end: number, inner: number, outer: number, depth: number) {
  const shape = new Shape()
  shape.moveTo(inner*Math.cos(start), inner*Math.sin(start))
  shape.lineTo(outer*Math.cos(start), outer*Math.sin(start))
  shape.absarc(0,0,outer,start,end,false)
  shape.lineTo(inner*Math.cos(end), inner*Math.sin(end))
  shape.absarc(0,0,inner,end,start,true)
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 2 }).translate(0, 0, -depth / 2)
}

function paris(m: Model) {
  const stone = 0xcdbda3, trim = 0xe2d3b7, carved = 0xa79985, inset = 0x9c9081
  const radius = 7.45, half = 22.5, depth = 21.4, pierWidth = half - radius
  for (const side of [-1, 1]) {
    const x = side * (half + radius) / 2, small = 4.25, leg = depth / 2 - small
    for (const face of [-1, 1]) {
      const z = face * (small + leg / 2)
      m.box(x, 16.8, z, pierWidth, 33.6, leg, stone)
      m.box(x, .72, z, pierWidth + .8, 1.44, leg + .55, trim)
      m.box(x, 5.1, z, pierWidth + .2, .6, leg + .16, carved)
      // Fluted pilasters framing the sculptural relief on each avenue front.
      for (const offset of [-5.35, 5.35]) {
        m.box(x + offset, 15.65, face * 10.92, 1.25, 20.2, .72, trim)
        m.box(x + offset, 25.9, face * 10.92, 1.95, 1.1, .92, trim)
        for (const flute of [-.36, 0, .36]) m.box(x + offset + flute, 15.1, face * 11.29, .11, 16.9, .07, carved)
      }
      m.box(x, 13.9, face * 10.88, 7.9, 14.6, .52, carved)
      m.box(x, 7.25, face * 11.45, 8.6, 1.05, 1.62, trim)
      // Sculpted figure group in shallow relief: drapery, heads and spread wings.
      for (const [dx,y,s] of [[-1.95,10.8,.78], [.05,11.3,1.06], [2,10.15,.71], [-.35,16.65,.78]]) {
        const cx=x+dx, front=face*11.54
        m.drum(cx, y-.45*s, front, 1.13*s, .56*s, 3.4*s, 7, stone)
        m.add(new SphereGeometry(1,10,6).scale(.95*s,1.21*s,.55*s).rotateZ(dx*.1)
          .translate(cx,y+1.5*s,front), trim)
        m.add(new SphereGeometry(.62*s,8,6).translate(cx-.1*s, y+3.16*s, front), trim)
        // Bent elbows and projecting cloth catch the grazing facade light.
        const pose = dx < 0 ? -1 : 1
        m.rod([cx-.65*s,y+2.08*s,front],[cx-1.17*s,y+1.23*s,front+face*.3*s],.32*s,trim)
        m.rod([cx-1.17*s,y+1.23*s,front+face*.3*s],[cx-.48*s,y+1.01*s,front+face*.66*s],.28*s,trim)
        m.rod([cx+.66*s,y+2.08*s,front],[cx+1.38*s,y+(2+pose*.98)*s,front+face*.4*s],.32*s,trim)
        for (const fold of [-.56,0,.56]) {
          m.rod([cx+fold*s,y+.15*s,front+face*.46*s],
            [cx+(fold*1.55-.18)*s,y-2.0*s,front+face*.64*s],.13*s,trim)
        }
      }
      for (const wing of [-1,1]) for (let feather = 0; feather < 4; feather++) {
        m.rod([x + wing*.5,16.5 - feather*.35,face*11.38],
          [x + wing*(3.5-feather*.3),20.3-feather*.82,face*11.14], .31, trim)
      }
      m.box(x, 28.8, face * 10.83, 10.2, 3.25, .35, inset)
      for (let line = 0; line < 4; line++) m.box(x, 27.9 + line*.52, face * 11.04, 7.5-(line%2)*1.9, .12, .11, trim)
    }
    // Second, transverse arch through each of the two large piers.
    m.add(spandrel(small, 13.95, 33.6, pierWidth).rotateY(Math.PI / 2).translate(x,0,0), stone)
  }
  m.add(spandrel(radius, 21.7, 33.6, depth), stone)
  // Individually projecting voussoirs and a larger keystone on both facades.
  for (const face of [-1,1]) for (let j = 0; j < 17; j++) {
    const key = j === 8
    const block = voussoir(j*Math.PI/17 + .007,(j+1)*Math.PI/17 - .007, radius, radius + (key ? 2.1 : 1.45), key ? 1.6 : 1.0)
    m.add(block.translate(0,21.7,face * 10.86), key ? trim : (j % 3 ? stone : trim))
  }
  // Sculpted frieze, stepped entablature and open roof terrace with parapet.
  for (const [y,h,w,d,col] of [[34.0,.8,45.7,22,trim],[36.6,4.4,45.1,21.5,carved],[39.25,.9,46.4,22.5,trim],
    [40.0,.6,47.4,23.3,trim],[43.35,6.1,44,20.9,stone],[46.9,1,45.8,22.1,trim],[47.63,.46,46.3,22.8,trim]]) m.box(0,y,0,w,h,d,col)
  for (const face of [-1,1]) {
    for (let i=-10;i<=10;i++) {
      m.box(i*2,36.5,face*10.84,1.55,2.35,.37, i%3 ? stone : trim)
      m.box(i*2,38.55,face*11.23,.88,.46,.65,trim)
    }
    for (let i=-7;i<=7;i++) m.box(i*2.8,43.45,face*10.53,2.25,3.65,.32,i%2 ? 0xb7a88f : 0xc0b198)
    m.box(0,48.28,face*10.5,44.6,.87,.54,stone)
    m.box(face*22.05,48.28,0,.54,.87,20.7,stone)
  }
  m.box(0,48.36,0,12.3,.95,5.7,0xac9e87)
}

function tokyo(m: Model) {
  const steel = 0xc9b4ad, glass = 0x455b68, salmon = 0xff778d
  m.box(-7, 15, -1, 23, 30, 23, 0xa88a86)
  m.box(-7, 32, -1, 21.4,4.0,21.6,steel,'metal')
  // The adjoining podium has a perforated screen and recessed shop windows.
  for (let level=1;level<8;level++) {
    for (const face of [-1,1]) for (let bay=0;bay<6;bay++) {
      const x=-15.9+bay*3.55, y=1.89+level*3.45
      m.box(x,y,face*11.54-1,2.72,1.78,.14,level%3 ? 0x67666a : 0x837579,'metal')
      m.box(x,y-.58,face*11.68-1,2.75,.17,.23,steel,'metal')
    }
    m.box(-18.53,level*3.45,-1,.12,1.35,18.4,glass,'metal')
  }
  const x = 6.2, z = 1.4, r = 10.3
  m.drum(x, 16.7, z, r, r, 33.4, 40, glass,'metal')
  for (let i=1; i<10; i++) {
    m.drum(x,i*3.45,z,r+.13,r+.13,.38,40,steel,'metal')
    if (i<9) m.box(-7,i*3.45,10.56,22,.38,.34,steel,'metal')
  }
  for (let i=0;i<32;i++) {
    const a=i*tau/32
    m.box(x+Math.sin(a)*r,16.6,z+Math.cos(a)*r,.25,32.65,.25,steel,'metal',a)
  }
  m.drum(x,34.2,z,10.72,10.72,1.55,40,0xdbb8b0,'metal')
  m.drum(x,37.3,z,9.75,9.75,5.8,40,0x402b3e,'metal')
  for (const y of [34.85,40.12]) m.drum(x,y,z,9.98,9.98,.34,40,salmon,'light')
  // Continuous radius panels, split UVs at the fascia, and a narrow metal
  // reveal. Both printed surfaces share the existing luminous batch.
  function screen(radius: number, cy: number, height: number, start: number, arc: number, fascia: boolean) {
    const wrap = new CylinderGeometry(radius,radius,height,48,1,true,start,arc).translate(x,cy,z)
    const uv = wrap.getAttribute('uv')
    for (let j=0; j<uv.count; j++) {
      const u=uv.getX(j), v=uv.getY(j)
      uv.setXY(j,fascia ? .014+.755*u : .006+.988*u, fascia ? .006+.249*v : .284+.708*v)
    }
    wrap.setAttribute('printUV',uv)
    m.add(wrap,fascia ? 0xffffff : 0xe6dfde,'light')
  }
  screen(9.87,37.47,4.78,.12,1.54,true)
  screen(9.87,37.47,4.78,.12+Math.PI,1.54,true)
  screen(10.57,18.07,20.52,-.395,2.84,false)
  for (const angle of [-.414,2.464]) {
    m.box(x+Math.sin(angle)*10.56,18,z+Math.cos(angle)*10.56,.34,20.66,.29,steel,'metal',angle)
  }
  for (const y of [7.66,28.47,4.85]) m.drum(x,y,z,10.68,10.68,.17,48,0xff8175,'light')
  m.box(-8.39,4.22,10.92,19.8,.17,.43,0xffbe86,'light')
  // Entrance canopy and revolving shopfronts under the curved glass facade.
  m.drum(x,4.55,z,10.85,10.85,.53,40,0x948783,'metal')
  m.box(-7,1.9,10.57,20.5,3.6,.3,glass,'metal')
  for (let i=-3;i<=3;i++) m.box(-7+i*2.75,1.95,10.76,.18,3.75,.26,steel,'metal')
}

function pyramid(m: Model) {
  const white = 0xd9d8cd, quartz = 0xefe8d7, glass = 0x465760
  // A four-sided cylinder with a 45° turn gives square, street-aligned faces.
  const square = (y: number, h: number, b: number, t: number, color: number, finish?: Finish) =>
    m.drum(0,y,0,b/Math.SQRT2,t/Math.SQRT2,h,4,color,finish,Math.PI/4)
  square(.8,1.6,49,49,white)
  m.box(0,6.4,0,30,11,30,glass,'metal')
  for (const side of [-1,1]) for (const offset of [-16.5,-5.5,5.5,16.5]) {
    m.rod([offset-4,1.6,side*23],[offset+3,15,side*22],.87,white)
    m.rod([side*23,1.6,offset+4],[side*22,15,offset-3],.87,white)
  }
  const width = (y:number) => 48 - (y-14)/192 * 39.1
  square(110,192,48,8.9,white)
  // Recessed ribbon glazing narrows with each successive floor.
  for (let y=17; y<=203; y+=4.1) square(y,1.72,width(y-.86)+.13,width(y+.86)+.13,glass,'metal')
  for (const side of [-1,1]) {
    // The two elevator towers dramatically break the upper pyramid silhouette.
    m.box(side*9.4,165.5,0,5.7,56,6.3,quartz)
    m.box(side*10.3,187,0,4.0,25.4,5.1,white)
    for (let i=0;i<3;i++) m.box(side*12.34,169.7,(i-1)*1.45,.25,44,.34,0xb7b7ad)
  }
  square(228.5,45,8.93,1.34,quartz)
  for (const y of [212,220,228,236,244]) {
    const w=8.93-(y-206)/45*7.59
    square(y,.35,w+.08,w+.08,0xc3beb1)
  }
  m.drum(0,255,0,1.01,.18,8,8,white,'metal')
  m.drum(0,259.55,0,.34,.34,.9,8,0xff6650,'light')
}

function empire(m: Model) {
  const lime=0xc8b9a0, pier=0xe1d2b6, metal=0xbdb4a8, glass=0x46505a
  const tiers = [
    [0,17,119,50], [17,65,96,43], [65,89,78,38], [89,119,66,35],
    [119,248,53,33], [248,287,48,29], [287,310,38,26], [310,322,32,23], [322,333,26,19],
  ]
  for (const [bottom,top,w,d] of tiers) {
    const h=top-bottom
    m.box(0,bottom+h/2,0,w,h,d,lime)
    m.box(0,top-.55,0,w+.65,1.1,d+.65,pier)
    for (const face of [-1,1]) {
      // Stone piers and grouped recessed window bays run up both axes.
      for (let x=-(w/2-3); x<w/2-1; x+=4.05) {
        m.box(x,bottom+h/2,face*(d/2+.055),1.95,h-2.5,.15,glass,'metal')
        m.box(x-1.53,bottom+h/2,face*(d/2+.19),.68,h-1.3,.48,pier)
      }
      for (let z=-(d/2-3); z<d/2-1; z+=4.1) {
        m.box(face*(w/2+.055),bottom+h/2,z,.15,h-2.5,1.95,glass,'metal')
      }
      for (let y=bottom+4; y<top-2; y+=4.25) {
        m.box(0,y,face*(d/2+.15),w-.9,.51,.11,metal)
        m.box(face*(w/2+.15),y,0,.11,.51,d-.9,metal)
      }
    }
  }
  // Illuminated Art Deco crown, stepped observation decks and mooring mast.
  for (const [y,r,h] of [[334,13,2.3],[338,10.2,5.6],[344,8.6,6.4],[350,7.2,5.4]]) {
    m.drum(0,y,0,r,r-.55,h,12,0xffce95,'light')
    m.drum(0,y+h/2,0,r-.1,r-.1,.72,12,metal,'metal')
  }
  m.drum(0,364,0,5.8,3.15,23,12,0xeee1c8,'metal')
  m.drum(0,379,0,3.45,2.9,8.2,12,0xffe2b4,'light')
  m.drum(0,398.5,0,1.32,.98,31,10,0xb9b8b3,'metal')
  for (const y of [391,398,406,414]) m.drum(0,y,0,2.0,2.0,.63,10,metal,'metal')
  m.drum(0,428.4,0,.88,.24,28.7,8,pier,'metal')
  m.drum(0,443.3,0,.32,.27,1.15,8,0xff5342,'light')
}

export function buildLandmark(site: LandmarkSite) {
  const model = new Model()
  switch (site.id) {
    case 'paris': paris(model); break
    case 'tokyo': tokyo(model); break
    case 'san-francisco': pyramid(model); break
    case 'new-york': empire(model); break
  }
  return model.finish(site)
}
