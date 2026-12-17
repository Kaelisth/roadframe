import { CylinderGeometry, PlaneGeometry } from 'three'
import { datum, roadReading, routeBook } from '../../game/roadbook'
import type { Guide } from '../../game/session'
import type { Grade } from '../../map/grade'
import { merge } from '../shapes'
import { type Trim, black, slate, steel } from './trim'

export interface Onboard {
  guide?:Guide
  grade?:Grade
  heading:number
  x:number
  z:number
}

const north=['N','NE','E','SE','S','SW','W','NW']
const arrow={straight:'GO',left:'L',right:'R',return:'U',arrive:'END',stop:'STOP'}
export function tripReading({guide:g,grade,heading,x,z}:Onboard) {
  const bearing=(Math.round(heading*180/Math.PI)%360+360)%360
  const compass=String(bearing).padStart(3,'0')+'°'
  const profile=g&&!g.lost&&routeBook(g.route,grade)
  const next=profile?roadReading(profile,g!.cursor).next:undefined
  const altitude=grade?.relief?Math.round(grade.elevation(x,z)+datum[grade.relief.id]):undefined
  const slope=grade?Math.round(100*grade.rise(x,z,Math.sin(heading),-Math.cos(heading),6)):undefined
  let tag=north[Math.round(bearing/45)%8],distance=compass
  if(g){
    const metres=next?Math.max(0,next.entry-g.cursor):Infinity
    const bend=next && metres<230 && g.direction!=='return' && g.direction!=='stop'
    tag=g.lost?'OFF':bend?(next.side==='left'?'L':'R')+(next.rating||'HP'):arrow[g.direction]
    const n=bend?metres:g.distance
    distance=n>999?(n/1000).toFixed(1)+' km':Math.max(0,Math.round(n))+' m'
  }
  if(slope!==undefined)return [tag,distance,altitude!==undefined?'ALT':'GRADE',
    altitude!==undefined?altitude+' m':(slope>0?'+':'')+slope+'%']
  return [tag,distance,g?'HDG':'UNIT',g?compass:'R4.19']
}

const bodyX=.528,y=-.267,z=-.672
const amber=0xffba52,mint=0x74f6dc
/** The two LCDs occupy adjacent rectangles in a single atlas. Map to
 * texel centres along the shared edge to avoid a one-pixel glow seam. */
export function displayPlanes(main:PlaneGeometry,side:1|-1) {
  const auxiliary=new PlaneGeometry(.318,.103).translate(-side*bodyX,y+.384,z+.8)
  for(const [panel,start,h] of [[main,0,288],[auxiliary,288,188]] as const) {
    const uv=panel.getAttribute('uv')
    for(let i=0;i<4;i++)uv.setY(i,1-(start+.5+(1-uv.getY(i))*(h-1))/476)
  }
  return merge([main,auxiliary])
}

export function showTrip(g:CanvasRenderingContext2D,items:string[]) {
  g.save()
  g.translate(0,288)
  g.fillStyle='#041219';g.fillRect(0,0,576,188)
  g.fillStyle='#1a393f';g.fillRect(337,10,3,168)
  const label=(text:string,x:number,y:number,colour:string,size:number,width:number)=>{
    g.font=`bold ${size}px 'Barlow',sans-serif`
    g.textAlign='center'
    g.fillStyle=colour
    g.fillText(text,x,y,width)
  }
  label(items[0],160,95,'#89fce3',108,290)
  label(items[1],160,169,'#e5f4fa',68,300)
  label(items[2],457,59,'#93b8c1',38,216)
  label(items[3],457,139,'#ffc556',67,214)
  g.restore()
}

export function rallyConsole(t:Trim,side:1|-1) {
  const x=-bodyX*side,m=t.metal,h=t.hide
  h.box(x,y-.051,z-.072,.375,.188,.132,black,.016)
  t.inlay.box(x,y,z-.011,.371,.136,.016,0x233038,.006)
  h.box(x,y,z-.009,.329,.113,.013,0x02070d,.006)
  h.box(x,y+.068,z+.009,.383,.009,.081,slate,.004)
  for(const sign of [-1,1]){
    m.box(x+.178*sign,y-.004,z+.005,.014,.142,.029,slate)
    for(const dy of [-.051,.051]){
      m.add(new CylinderGeometry(.005,.005,.004,6).rotateX(1.57)
        .translate(x+.177*sign,y+dy,z+.021),steel)
    }
    // A-pillar roll hoop with a rubber sleeve and safety markings.
    const a=sign*(sign===side?.623:1.177)
    const rail=(k:number):[number,number,number]=>[a+sign*.337*k,-.37+.852*k,-1.091+.462*k]
    h.line([rail(0),rail(.49),rail(.88)],.028,0xca311d,8)
    h.line([rail(.064),rail(.21),rail(.44)],.032,black,8)
    for(const k of [.071,.097,.406,.434]){
      m.line([rail(k),rail(k+.009)],.033,steel,8)
    }
  }
  // Recessed toggle switch bank and headlamp cut-out.
  for(let i=-3;i<=3;i++){
    const xx=x+i*.045
    m.box(xx,y-.103,z-.003,.03,.043,.016,slate)
    m.bar([xx,y-.1,z+.003],[xx,y-.104+(i%2?.014:-.008),z+.047],.009,.008,steel)
    t.silk.box(xx,y-.079,z+.004,.018,.004,.004,i===-3?amber:i<2?mint:0x7e8c90)
    if(i===-3)h.box(xx,y-.093,z+.043,.026,.028,.029,0xd43111,.005)
  }
}
