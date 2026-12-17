import { CylinderGeometry, SphereGeometry, TorusGeometry } from 'three'
import type { Panels, Point } from './panels'

const carbon=0x141b20, black=0x080b0e, aluminium=0xcad3d6, white=0xffffff, satin=0x686e72
const pi=Math.PI
const step=(x:number)=>{ const t=Math.min(1,Math.max(0,x));return t*t*(3-2*t) }
const bell=(d:number,s:number)=>Math.exp(-(d*d)/(s*s))
const width=(z:number)=>.885+.124*bell(z-1.31,.72)+.106*bell(z+1.33,.74)-
  .159*step((-z-1.71)/.5)-.126*step((z-1.74)/.47)
const sill=(z:number)=>{
  const d=Math.min(Math.abs(z+1.34),Math.abs(z-1.33))
  return d<.412?.363+Math.sqrt(.412**2-d*d):.162+.201*step((.47-d)/.058)
}
function crown(z:number,u:number) {
  const h=.824+.033*bell(z-1.1,1.08)-.187*step((-z-1.47)/.74)-.095*step((z-1.56)/.65)
  const crest=bell(z+1.33,.63)+1.18*bell(z-1.29,.71)
  return h-.055*u*u+.156*crest*bell(Math.abs(u)-.765,.268)
}
const swept=(z:number,u:number)=>z+.154*(step((-z-1.82)/.39)-step((z-1.88)/.33))*u*u
function deck(z:number,u:number):Point { return [u*width(z),crown(z,u),swept(z,u)] }
function flank(z:number,s:number,t:number):Point {
  const fade=.13*(1-bell(z,.84))
  const a=crown(z,.95)
  const x=width(z)*(.95+.061*Math.sin(pi*t)-t*t*(.062+fade))-.037*bell(z,.56)*Math.sin(pi*t)
  return [x*s,a+(sill(z)-a)*t,swept(z,.95)]
}
function end(u:number,t:number,s:number,depth=0):Point {
  const z=s*2.21,[half]=flank(z,1,t)
  const y=(1-t)*crown(z,.95*u)+t*sill(z)
  return [u*half,y,swept(z,.95*u)+depth*s]
}

/** Short overhangs, generous wheel arches, an open two-seat tub and the
 * paired headrest fairings define this model independently of the coupe. */
export function spyder(paint:Panels,glass:Panels,trim:Panels,metal:Panels,head:Panels,rear:Panels) {
  const stations=[-2.21,-2.18,-2.13,-2.04,-1.953,-1.864,-.85,-.76,-.684,-.61,-.495,
    -.34,-.12,.1,.33,.48,.63,.712,.79,.84,.858,1.89,1.96,2.05,2.131,2.187,2.21]
  for(const axle of [-1.34,1.33]) {
    stations.push(axle-.475,axle-.44,axle+.44,axle+.475)
    for (let i=0;i<=26;i++) stations.push(axle-.411999*Math.cos(pi*i/26))
  }
  stations.sort((a,b)=>a-b)
  const n=stations.length-1
  const zAt=(t:number)=>stations[Math.round(n*t)]
  paint.grid(n,34,(t,v)=>{
    const z=zAt(t),u=(2*v-1)*.95
    const p=deck(z,u)
    const cut=step((z+.77)/.15)*step((.818-z)/.168)*step((.81-Math.abs(u))/.117)
    p[1]-=cut*.47
    return p
  })
  trim.box(0,.18,0,1.52,.077,3.94,black)
  for(const s of [-1,1]) {
    paint.grid(n,13,(u,t)=>flank(zAt(u),s,t),white,s<0)
    trim.grid(n,1,(u,v)=>{
      const [x,y,z]=flank(zAt(u),s,1)
      return [x-v*s*.139,y-.041*v,z]
    },black)
    for (const axle of [-1.34,1.33]) {
      paint.line(Array.from({length:29},(_,i)=>{
        const a=i*pi/28,z=axle-.416*Math.cos(a)
        return [s*(width(z)*.873+.116*Math.sin(a)),.367+.418*Math.sin(a),z]
      }),.016)
    }
    const chromeLine=(zs:number[],at:number)=>zs.map(z=>{
      const [x,y,d]=flank(z,s,at)
      return [x+s*.004,y,d] as Point
    })
    metal.line(chromeLine([-1.92,-1.61,-1.28,-1.07,-.76,-.27,.29,.74,1.02,1.32,1.64,1.96],.08),.005,aluminium)
    const seam=(z:number,t:number):Point=>{const p=flank(z,s,t);p[0]+=.004*s;return p}
    trim.line([seam(-.591,.02),seam(-.624,.32),seam(-.598,.66),seam(-.486,.823),
      seam(-.276,.857),seam(.1,.868),seam(.384,.814),seam(.566,.655),seam(.608,.36),seam(.575,.01)],.0038,black)
    metal.bar(seam(.313,.217),seam(.464,.218),.022,.025,aluminium)
    for (let j=0;j<4;j++) {
      const z=-.766+j*.052
      trim.bar(seam(z,.256),seam(z-.051,.539),.023,.026,black)
    }
    trim.box(s*.802,.172,0,.134,.071,1.88,carbon,.021)
    metal.line([[s*.886,.187,-.838],[s*.871,.18,-.2],[s*.884,.18,.33],[s*.919,.202,.835]],.009,satin)
    metal.line([[s*.797,.796,-.473],[s*.938,.902,-.506],[s*1.005,.94,-.53]],.018,aluminium)
    metal.add(new SphereGeometry(1,18,10).scale(.103,.068,.121).translate(s*.999,.949,-.55),aluminium)
    trim.add(new SphereGeometry(1,16,9).scale(.095,.055,.026).translate(s*.999,.949,-.477),0x37414c)
    // Streamlined headrest fairing and the dark extraction gills between them.
    paint.grid(21,15,(u,v)=>{
      const z=.742+u*1.292
      const x=.382*s+Math.cos(v*pi)*.238*(1-u*.328)
      const lift=(1-u)**1.15*(.236+.012*Math.cos(pi*u))
      return [x,crown(z,x/width(z))-.014+Math.sin(pi*v)*lift,z]
    })
    trim.grid(8,8,(u,v)=>{
      const a=u*pi
      return [s*.382+Math.cos(a)*.235,.851+Math.sin(a)*.217*v,.744+v*.004]
    },carbon)
    for (const edge of [-1,1]) {
      const path=Array.from({length:13},(_,i):Point=>{
        const z=.873+i*.079,x=s*.382+edge*.236*(1-(z-.742)*.26)
        return [x,crown(z,x/width(z))+.004,z]
      })
      trim.line(path,.003,0x281f1e)
    }
  }
  for(let j=0;j<10;j++) {
    const z=1.058+j*.059,y=crown(z,0)+.005
    trim.box(0,y,z,.241,.019,.031,black)
    metal.box(0,y+.012,z+.012,.237,.009,.011,satin)
  }
  // Compound windscreen with a fine metal surround.
  const screen=(u:number,v:number):Point=>[u*(.803-.121*v),.797+.436*v-.071*u*u,-.84+.23*u*u+.334*v]
  glass.grid(24,9,(u,v)=>screen(2*u-1,v),0xbac9d5)
  for(const v of [0,1]) {
    const p=Array.from({length:26},(_,i)=>screen(i/12.5-1,v))
    trim.line(p,.023,black)
    metal.line(p.map(([x,y,z])=>[x,y+.011,z-.012]),.011,aluminium)
  }
  for(const s of [-1,1]) {
    trim.line([screen(s,0),screen(s,.49),screen(s,1)],.024,black)
    metal.line([screen(s,0),screen(s,.46),screen(s,1)].map(([x,y,z])=>[x+.015*s,y,z]),.013,aluminium)
    trim.bar(screen(s*.77,.041),screen(s*.23,.134),.013,.027,carbon)
    paint.grid(28,9,(u,v)=>end(2*u-1,v,s),white,s===1)
    const chrome=Array.from({length:20},(_,i)=>end(i/9.5-1,.772,s,.022))
    trim.line(chrome,.047,carbon)
    metal.line(chrome.map(([x,y,z])=>[x,y+.003,z+.042*s]),.019,aluminium)
    trim.line(Array.from({length:19},(_,i)=>end(i/9-1,.934,s,.041)),.024,carbon)
  }
  // Projector headlights, two separate red halo lenses, a louvered grille.
  for(const s of [-1,1]) {
    const x=s*.579,y=.634,z=-2.068
    trim.add(new SphereGeometry(1,24,12).scale(.164,.153,.164).translate(x,y,z),carbon)
    metal.add(new TorusGeometry(.142,.015,7,28).rotateY(-s*.16).translate(x,y,z-.073),aluminium)
    head.add(new TorusGeometry(.115,.014,6,30).rotateY(-s*.16).translate(x,y,z-.122),white)
    head.add(new SphereGeometry(1,18,10).scale(.077,.072,.063).translate(x,y,z-.135),0xb7e5ff)
    const X=s*.563,Z=swept(2.21,.73)+.031,Y=.565
    trim.add(new CylinderGeometry(.139,.146,.106,32).rotateX(pi/2).rotateY(.21*s).translate(X,Y,Z-.018),black)
    metal.add(new TorusGeometry(.139,.007,6,36).rotateY(.21*s).translate(X,Y,Z+.037),aluminium)
    rear.add(new TorusGeometry(.105,.02,8,32).rotateY(.21*s).translate(X,Y,Z+.041),white)
    trim.add(new CylinderGeometry(.08,.085,.036,24).rotateX(pi/2).rotateY(.21*s).translate(X,Y,Z+.023),0x55141a)
    for(const radius of [.083,.066]) metal.add(new CylinderGeometry(radius,radius,.115,20)
      .rotateX(pi/2).translate(s*.509,.254,2.194+(radius<.08?.008:0)),radius<.08?black:aluminium)
    const crease=Array.from({length:21},(_,i):Point=>{
      const p=deck(-2.13+i*.061,s*(.43+.101*i/20));p[1]+=.003;return p
    })
    trim.line(crease,.004,0x241914)
  }
  trim.box(0,.425,-2.214,.821,.235,.077,carbon,.037)
  for(let j=-9;j<=9;j++) metal.bar([j*.041,.32,-2.254],[j*.041,.528,-2.254],.012,.012,satin)
  metal.line([[-.341,.557,-2.252],[0,.58,-2.26],[.341,.557,-2.252]],.012,aluminium)
  trim.box(0,.51,2.209,.543,.183,.045,black,.022)
  metal.box(0,.516,2.236,.471,.124,.013,0xdfe3df,.006)
  for(const s of [-1,0,1]) {
    trim.bar([s*.043-.012,.487,2.245],[s*.043+.018,.548,2.245],.022,.009,black)
    metal.bar([s*.043-.011,.669,2.216],[s*.043+.012,.709,2.216],.017,.015,aluminium)
  }
  rear.line([[-.172,.797,2.013],[0,.803,2.032],[.172,.797,2.013]],.009)
}
