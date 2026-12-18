import { opponents } from '../game/race'
import type { Route } from '../game/roadGraph'
import type { Guide } from '../game/session'

interface Dial { x:number;z:number }
/** The winding segments on two sides of a bend can both enter the
 * instrument. Reject offscreen pairs, without connecting the two ends
 * across the gap. Never stroke the remaining 8–90 km outside a 200 px
 * dial or trace identical copies of a circuit lap over one another. */
export function drawRoute(g:CanvasRenderingContext2D, path:Route, scale:number, ink:string, cursor=0, size=1, dial?:Dial) {
  g.save()
  g.lineJoin=g.lineCap='round'
  g.beginPath()
  const points=path.path,r=102/scale
  const until=path.lap?cursor+path.lap.length:Infinity
  let lo=1,hi=points.length
  while(lo<hi){
    const mid=(lo+hi)>>>1
    if(points[mid].s<cursor)lo=mid+1
    else hi=mid
  }
  let open=false
  for(let i=lo;i<points.length;i++){
    const a=points[i-1],p=points[i]
    if(a.s>=until)break
    if(dial&&(Math.min(a.x,p.x)>dial.x+r || Math.max(a.x,p.x)<dial.x-r ||
      Math.min(a.z,p.z)>dial.z+r || Math.max(a.z,p.z)<dial.z-r)){
      open=false
      continue
    }
    if(!open){
      const f=Math.min(1,Math.max(0,(cursor-a.s)/Math.max(.001,p.s-a.s)))
      g.moveTo(a.x+(p.x-a.x)*f,a.z+(p.z-a.z)*f)
      open=true
    }
    g.lineTo(p.x,p.z)
  }
  g.strokeStyle='#082539'
  g.lineWidth=6*size/scale; g.stroke()
  g.strokeStyle=ink
  g.lineWidth=3.35*size/scale; g.stroke()
  g.restore()
}
export function drawGuidance(g:CanvasRenderingContext2D,guide:Guide,scale:number,dial?:Dial) {
  const small=!!dial
  drawRoute(g,guide.route,scale,'#4ff2cb',guide.cursor,small?.87:1.1,dial)
  if(guide.pack)for(const c of guide.pack){
    if(c.finish!==undefined)continue
    g.save()
    g.translate(c.x,c.z);g.rotate(c.heading)
    g.scale((small?.76:1)/scale,(small?.76:1)/scale)
    g.lineJoin='round'
    g.beginPath()
    g.moveTo(0,-6.7);g.lineTo(4.1,4.5);g.lineTo(-4.1,4.5);g.closePath()
    g.lineWidth=1.9;g.strokeStyle='#091528';g.stroke()
    g.fillStyle=opponents[c.id].tint;g.fill()
    g.restore()
  }
  if(guide.rival) {
    const p=guide.rival
    g.save()
    g.translate(p.x,p.z);g.rotate(p.heading)
    g.scale((small?.72:1)/scale,(small?.72:1)/scale)
    g.beginPath()
    g.moveTo(0,-7);g.lineTo(5,5);g.lineTo(0,3);g.lineTo(-5,5);g.closePath()
    g.lineJoin='round';g.lineWidth=2.2
    g.strokeStyle='#0b2139';g.stroke();g.fillStyle=p.gold?'#ffd363':'#77e4ff';g.fill()
    g.restore()
  }
  const goal=guide.goal
  g.save()
  g.translate(goal.x,goal.z)
  g.rotate(Math.PI*.25)
  g.scale(1/scale,1/scale)
  const a=small ? 4 : 6
  g.fillStyle='#ff7b35';g.strokeStyle='#fff';g.lineWidth=1.6
  g.fillRect(-a,-a,a*2,a*2);g.strokeRect(-a,-a,a*2,a*2)
  g.restore()
}
