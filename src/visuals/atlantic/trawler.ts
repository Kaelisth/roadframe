import { CylinderGeometry,TorusGeometry,type Group } from 'three'
import { type Point,Panels } from '../../vehicle/panels'
import { brass,cream,honey,ink,lacquer,oxblood,pane,plank,scarlet } from '../lacquer'
import { fishingBoat } from '../../map/fishingGrounds'
import type { Lighting } from './skerries'

const orange=0xef5725
const steel=0x7f959d
const trim=0xdedbd1
const blue=0x123358
const sides=[-1,1]
const lens=0xd7e9da

/** Twenty-three metre coastal trawler. Variable sheer and flare along
 * the hull, glazed wheelhouse, gantry, trawl drum and net floats share
 * a single set of surface channels. No animation textures or sprites. */
function trawler() {
  const b=new Panels()
  const point=(x:number,z:number):Point=>[x,3.27,z]
  const light=(x:number,y:number,z:number,r:number,h:number,col:number,taper=1)=>{
    b.add(new CylinderGeometry(r*taper,r,h,10).translate(x,y,z),col)
  }
  function sideAt(side:number,u:number,v:number):Point{
    const bow=Math.max(0,(.381-u)/.381),aft=Math.max(0,(u-.716)/.284)
    const y=-1.71+(4.834+.91*bow**2+.11*aft**2)*v
    const width=3.418*(1-.991*bow**1.592-.135*aft**2)
    return [width*side*(.833+.219*v-.053*v*v),y,22.34*u-11.-.783*bow*v]
  }
  const profile=[0,.281,.416,.841,.914,.97,1]
  for(const side of sides){
    for(let j=1;j<profile.length;j++)b.grid(48,2,(u,v)=>
      sideAt(side,u,profile[j-1]+(profile[j]-profile[j-1])*v),[oxblood,scarlet,blue,cream,blue,ink][j-1],side>0)
    for(let i=0;i<21;i++){
      const u=i/21,v=(i+1)/21
      const a=sideAt(side,u,1),c=sideAt(side,v,1)
      const line=(p:Point,h:number):Point=>[p[0],p[1]+h,p[2]]
      b.bar(a,line(a,.834),.063,.075,trim)
      for(const h of [.4,.83])b.bar(line(a,h),line(c,h),.065,.059,h>.5?cream:steel)
    }
    for(const z of [-2.5,1.85,7.68]){
      const p=[side*3.363,2.15,z] as Point
      b.add(new TorusGeometry(.399,.138,5,16).rotateY(Math.PI*.5).translate(...p),ink)
      b.bar([p[0],2.58,z],[3.38*side,3.71,z+.14],.04,.053,plank)
    }
  }
  b.grid(43,3,(u,v)=>{
    const a=sideAt(1,u,1)
    return [a[0]*(v*2-1),a[1],a[2]]
  },steel)
  b.grid(3,6,(u,v)=>{
    const a=sideAt(1,1,v)
    return [a[0]*(u*2-1),a[1],a[2]]
  },blue)

  b.box(0,4.035,-2.72,5.47,1.968,6.61,cream,.111)
  b.box(0,5.082,-2.72,5.85,.218,7.087,orange,.068)
  b.box(0,6.071,-2.71,4.91,1.867,4.71,cream,.107)
  b.box(0,7.103,-2.72,5.47,.38,5.163,trim,.09)
  b.box(0,7.297,-2.72,5.46,.116,5.095,orange)
  for(const s of sides){
    for(const step of [-1,0,1]){
      b.box(2.463*s,6.337,-2.62+step*1.39,.073,1.099,1.213,pane,.026)
      b.box(2.74*s,4.24,-3.41+step*1.66,.07,.751,1.086,pane)
    }
    b.bar([s*2.86,5.19,-5.61],[s*2.86,5.19,.22],.096,.096,blue)
    b.box(s*2.51,7.45,-2.13,.452,.232,.721,blue)
    b.box(s*2.738,7.518,-2.13,.118,.11,.37,honey)
    for(let i=0;i<5;i++){
      b.box((i-2)*.91,6.37,-2.71+s*2.361,.784,1.06,.061,pane)
    }
    for(let j=0;j<5;j++){
      const x=s*(1.04+.32*j)
      b.bar([x,8.5,-1.37],[s*2.76,3.147,1.07],.038,.036,steel)
    }
    b.bar(point(s*2.788,4.31),[s*2.814,9.243,6.47],.281,.29,orange)
    b.bar(point(s*2.829,8.86),[s*2.814,9.243,6.47],.254,.261,orange)
    b.bar([s*2.814,9.243,6.47],[s*3.438,11.31,8.807],.167,.18,orange)
    b.bar([s*3.438,11.31,8.807],[s*2.047,3.954,10.81],.051,.054,ink)
    b.box(s*2.51,9.61,6.44,.61,.463,.45,steel)
    b.box(s*2.51,9.665,6.681,.446,.313,.121,honey)
    for(let k=0;k<5;k++)light(s*2.365,3.61,1.08+k*.424,.179,.71,k===3?cream:orange,.7)
  }

  b.bar([-2.94,9.23,6.47],[2.94,9.23,6.47],.41,.39,orange)
  b.bar([-3.46,11.31,8.807],[3.46,11.31,8.807],.233,.247,orange)
  for(const x of [-1.341,1.341]){
    b.add(new CylinderGeometry(.937,.937,2.328,19).rotateZ(1.5708).translate(x,4.212,6.13),0x436357)
    for(const sign of sides)b.add(new CylinderGeometry(1.079,1.079,.104,19).rotateZ(1.5708).translate(x+sign*1.16,4.212,6.13),ink)
  }
  light(0,9.534,-1.373,.143,6.115,cream,.624)
  light(0,12.662,-1.373,.198,.217,honey)
  b.box(0,11.74,-1.373,3.263,.128,.164,steel)
  b.box(0,8.121,-2.99,2.029,.172,.158,lens)
  b.box(0,7.723,-2.99,.239,.817,.244,steel)
  b.box(.841,8.191,-.79,.7,2.37,.716,orange)
  b.box(.841,9.39,-.79,.704,.231,.717,ink)
  light(0,3.94,-8.657,.153,1.61,brass)
  light(0,4.702,-8.657,.319,.227,brass)
  b.box(0,7.264,-5.243,1.502,.084,.118,honey)
  return b
}

export function cutter(root:Group,light:Lighting){
  const boat=lacquer(root,trawler(),'Hustadvika · Atlantic seiner')
  const mesh=boat.mesh
  mesh.material.name='Atlantic · painted steel and bridge glass'
  mesh.castShadow=false
  const u=light.uniforms
  return {
    advance(t:number){
      const p=fishingBoat(t)
      const weather=u.storm.value===1?1.914:1
      const theta=p.x*.156+p.z*.224-1.634*t
      const swell=.211*Math.sin(theta)+.068*Math.sin(t*1.46)
      const trim=.023*Math.sin(theta+.236)+.012*Math.cos(t*1.632)
      mesh.position.set(p.x,swell*weather,p.z)
      mesh.rotation.set(trim*weather,-p.heading,weather*(.046*Math.sin(t*.791)+.017*Math.sin(theta)),'YXZ')
      boat.light(u.night.value+.514*u.dusk.value)
      u.vessel.value.set(p.x,p.z,Math.sin(p.heading),-Math.cos(p.heading))
    },
    dispose:boat.dispose,
  }
}
