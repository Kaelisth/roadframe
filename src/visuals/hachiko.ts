import {
  BoxGeometry, type BufferGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry,
  Float32BufferAttribute, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector3,
} from 'three'
import { colored, merge } from './shapes'

/** An original study of a seated Akita, cast in patinated bronze. The nose
 * points along local +Z. The OSM point, not a building centroid, locates it. */
export function hachiko() {
  const parts:BufferGeometry[]=[]
  const granite=0x7c7d77,basalt=0x514f48,stone=0x9d9b91,plate=0x4d5147
  const patina=0x516d5f,bronze=0x676b53,rubbed=0xb19556,dark=0x262d29
  function add(shape:BufferGeometry,color:number,metal=0) {
    const g=colored(shape,new Color(color))
    const mask=new Float32Array(g.getAttribute('position').count).fill(metal)
    g.setAttribute('patina',new Float32BufferAttribute(mask,1))
    parts.push(g)
  }
  function stonework(y:number,height:number,w:number,d:number,c:number) {
    add(new BoxGeometry(w,height,d).translate(0,y,0),c)
  }
  const floor=.285
  add(new CylinderGeometry(6.45,6.66,floor+.12,56).translate(0,(floor-.12)/2,0),stone)
  for(const r of [2.68,2.75,5.91,6.23]) add(new TorusGeometry(r,.037,5,56).rotateX(Math.PI*.5).translate(0,floor-.018,0),basalt)
  stonework(.361,.154,3.144,2.856,granite)
  stonework(.54,.232,2.706,2.43,basalt)
  stonework(.717,.126,1.87,1.732,granite)
  stonework(1.315,1.089,1.466,1.406,stone)
  stonework(1.882,.08,1.58,1.535,basalt)
  stonework(1.995,.162,1.728,1.667,granite)
  stonework(2.102,.071,1.448,1.372,plate)
  add(new BoxGeometry(.48,.861,.061).translate(0,1.331,.713),plate,.65)
  for(const s of [-1,1]) {
    add(new BoxGeometry(.011,.791,.022).translate(s*.208,1.331,.75),rubbed,.92)
    add(new BoxGeometry(.424,.011,.022).translate(0,1.331+s*.394,.75),rubbed,.92)
    for(const t of [-1,1]) add(new SphereGeometry(.018,6,4).translate(s*.178,1.33+t*.36,.75),rubbed,1)
  }
  // Raised, hand-scribed metal strokes. Give the plaque its own physical
  // lettering so even macro photos do not depend on a local CJK font.
  const letters=[
    [[-4,1,-4,4],[-4,4,4,4],[4,4,4,1],[-4,1,4,1],[0,5,0,0],[-4,-2,-5,-4],[-2,-1,-2,-4],[-2,-4,2,-4],[2,-4,3,-3],[0,-1,1,-2],[3,-1,5,-3]],
    [[-5,1,5,1],[0,5,-1,-1],[-1,-1,-4,-4],[0,1,2,-2],[2,-2,4,-4],[2,4,4,3]],
    [[-2,2,-3,-2],[-3,-2,-5,-4],[1,3,3,-2],[3,-2,5,-4]],
    [[-3,3,3,4],[-5,0,5,0],[0,3,0,-2],[0,-2,-2,-4]],
    [[-2,4,-5,0],[1,4,4,0],[0,1,-3,-4],[-3,-4,3,-3],[2,-1,4,-4]],
  ]
  for(const [i,glyph] of letters.entries()) for(const [x,y,X,Y] of glyph) {
    const scale=.012
    const stroke=new BoxGeometry(Math.hypot(x-X,y-Y)*scale+.009,.012,.014)
    add(stroke.rotateZ(Math.atan2(Y-y,X-x)).translate((x+X)*scale*.5,1.331+(2-i)*.143+(y+Y)*scale*.5,.748),0xf3c17c,.49)
  }
  // Cast body assembled along a sloping spine. The collar and curled tail
  // have continuous cross-sections independent of camera direction.
  const y0=2.122
  function mass(x:number,y:number,z:number,w:number,h:number,d:number,c:number,pitch=0,roll=0) {
    const g=new SphereGeometry(1,10,7)
    g.scale(w,h,d).rotateX(pitch).rotateZ(roll).translate(x,y0+y,z)
    add(g,c,1)
  }
  const curve=(r:number,p:number[][],c:number)=>{
    const path=new CatmullRomCurve3(p.map(([x,y,z])=>new Vector3(x,y0+y,z)))
    add(new TubeGeometry(path,Math.max(9,p.length*3),r,7),c,1)
  }
  mass(0,.438,-.022,.256,.533,.299,patina,.47)
  mass(0,.695,.124,.251,.317,.247,patina,.174)
  mass(0,.854,.134,.206,.284,.176,bronze,.21)
  curve(.062,[[-.16,.19,-.23],[-.21,.15,-.41],[.1,.136,-.5],[.319,.169,-.38],[.332,.22,-.202],[.256,.221,-.19]],patina)
  for(const s of [-1,1]){
    mass(.202*s,.226,-.127,.151,.232,.221,bronze,.242)
    mass(.251*s,.082,-.084,.117,.099,.248,patina)
    mass(.157*s,.43,.195,.093,.284,.089,patina,-.139,s*.06)
    mass(.161*s,.207,.263,.059,.227,.068,bronze,-.146)
    mass(.16*s,.057,.334,.086,.062,.137,bronze)
    for(let j=-1;j<=1;j++) mass(.156*s+j*.044,.042,.414,.028,.039,.073,rubbed)
    curve(.099,[[.151*s,.62,.121],[.148*s,.47,.117],[.156*s,.39,.154]],patina)
    mass(s*.112,.951,.17,.099,.116,.125,patina)
    const ear=new ConeGeometry(.093,.229,7).scale(1,1,.56).rotateX(.132).rotateZ(-s*(s>0?.63:.20))
    add(ear.translate(.139*s,y0+1.179,.159),bronze,1)
    add(new ConeGeometry(.049,.156,6).scale(1,1,.38).rotateX(-.047).rotateZ(-s*(s>0?.63:.20))
      .translate(.141*s,y0+1.154,.202),dark,1)
  }
  mass(0,1.03,.185,.212,.209,.184,bronze,-.164)
  mass(0,.993,.329,.139,.113,.177,patina,.214)
  mass(0,1.022,.442,.091,.069,.079,dark)
  mass(0,.928,.341,.113,.067,.149,bronze,.075)
  for(const s of [-1,1]) {
    mass(s*.121,1.066,.329,.026,.019,.026,dark)
    mass(s*.113,1.101,.323,.062,.021,.032,rubbed,-.13,.28*s)
    mass(s*.028,1.032,.512,.012,.009,.009,bronze)
    curve(.007,[[s*.112,.947,.345],[s*.094,.954,.432],[s*.032,.95,.463]],dark)
  }
  add(new TorusGeometry(.193,.021,6,22).rotateX(1.296).translate(0,y0+.852,.133),0x65573a,.95)
  add(new CylinderGeometry(.052,.052,.017,12).rotateX(1.46).translate(0,y0+.776,.342),rubbed,1)
  const material=new MeshStandardMaterial({roughness:.51,metalness:.1,vertexColors:true})
  material.name='Hachikō Square · bronze and granite'
  material.onBeforeCompile=shader=>{
    const varying='varying vec3 vP; flat varying float vPatina;'
    shader.vertexShader=shader.vertexShader
      .replace('#include <common>',`#include <common>
        attribute float patina;${varying}`)
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vPatina=patina; vP=position;`)
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        ${varying}
        float granular(vec3 p) {
          p=fract(floor(p)*vec3(.103,.29,.109));
          p+=dot(p,p.yzx+29.218);
          return fract((p.x+p.y)*p.z);
        }`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        float fleck=granular(vP*82.);
        diffuseColor.rgb*=.87+.26*fleck;
        if(vPatina<.5 && vP.y<.29) {
          vec2 grid=abs(fract(vP.xz*2.5+.5)-.5);
          vec2 edge=smoothstep(vec2(0.),fwidth(grid)+.016,grid);
          diffuseColor.rgb*=.69+.32*edge.x*edge.y;
        }
        if(vPatina>.5) diffuseColor.rgb*=vec3(.85,1.14,1.07)*(.95+.1*granular(vP*17.));`)
      .replace('#include <roughnessmap_fragment>','float roughnessFactor=mix(.69,.29,vPatina);')
      .replace('#include <metalnessmap_fragment>','float metalnessFactor=mix(.05,.72,vPatina);')
  }
  const mesh=new Mesh(merge(parts),material)
  mesh.name='Hachikō · station square'
  mesh.receiveShadow=true
  mesh.layers.enable(1)
  mesh.rotation.y=-2.36
  return mesh
}
