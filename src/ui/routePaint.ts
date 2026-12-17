import type { Route } from '../game/roadGraph'
import type { Guide } from '../game/session'

export function drawRoute(g:CanvasRenderingContext2D, path:Route, scale:number, ink:string, cursor=0, size=1) {
  g.save()
  g.lineJoin=g.lineCap='round'
  g.beginPath()
  let first=true
  for (const p of path.path) {
    if (p.s<cursor-3) continue
    if (first) {
      const i=path.path.indexOf(p)
      const a=path.path[Math.max(0,i-1)]
      const f=Math.min(1,Math.max(0,(cursor-a.s)/Math.max(.001,p.s-a.s)))
      g.moveTo(a.x+(p.x-a.x)*f,a.z+(p.z-a.z)*f)
      first=false
    }
    g.lineTo(p.x,p.z)
  }
  g.strokeStyle='#082539'
  g.lineWidth=6*size/scale; g.stroke()
  g.strokeStyle=ink
  g.lineWidth=3.35*size/scale; g.stroke()
  g.restore()
}
export function drawGuidance(g:CanvasRenderingContext2D,guide:Guide,scale:number,small=false) {
  drawRoute(g,guide.route,scale,'#4ff2cb',guide.cursor,small?.87:1.1)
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
