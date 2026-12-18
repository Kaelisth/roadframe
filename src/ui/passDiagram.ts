import { passTime } from '../game/passBands'
import type { PassRound } from '../game/expressTraffic'

/** A route map cannot explain a non-contact overtake. Before departure
 * show the switch from one side to the other. At review, chart the actual
 * lane trace against the same ninety-second time axis as the scorer. */
export function passDiagram(canvas:HTMLCanvasElement,heat?:PassRound){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!(w&&h))return
  const pixel=Math.min(devicePixelRatio||1,2)
  canvas.width=Math.round(w*pixel)
  canvas.height=Math.round(h*pixel)
  const c=canvas.getContext('2d')!
  c.setTransform(pixel,0,0,pixel,0,0)
  const band=c.createLinearGradient(0,0,w,h)
  band.addColorStop(0,'#0b1829');band.addColorStop(.68,'#10273a');band.addColorStop(1,'#0a1423')
  c.fillStyle=band
  c.fillRect(0,0,w,h)
  c.fillStyle='#99cbdd2b'
  for(let i=6;i<w;i+=14)for(let j=4;j<h;j+=14)c.fillRect(i,j,1.13,1.13)
  const trace=!!heat?.elapsed
  const angle=-Math.min(.436,.548*h/w)
  const unit=Math.min(w/432,h/286)
  const length=w*.894/Math.cos(angle),at=(t:number)=>length*(t-.5)
  const line=(x:number,y:number,a:number,b:number,color:string,wide:number)=>{
    c.beginPath();c.moveTo(x,y);c.lineTo(a,b)
    c.lineWidth=wide;c.strokeStyle=color;c.stroke()
  }
  const block=(x:number,y:number,w:number,h:number,fill:string,r=0)=>{
    c.fillStyle=fill
    c.beginPath();c.roundRect(x-w*.5,y-h*.5,w,h,r);c.fill()
  }
  const car=(u:number,v:number,mine=false)=>{
    c.save()
    c.translate(at(u),v)
    c.scale(unit,unit)
    c.shadowColor='#020718ce';c.shadowBlur=10*unit;c.shadowOffsetY=4
    block(0,0,51,23,'#102035',6)
    c.shadowBlur=0;c.shadowOffsetY=0
    const color=mine?'#fc7434':'#d6e1e7'
    block(0,0,49,22,color,6)
    block(-1,0,31,19,'#1d3047',5)
    block(-2,0,14,17,color,3)
    for(const sign of [-1,1]){
      block(6,sign*11.7,4.3,2.3,color,.8)
      block(-23.8,sign*6,2.7,6,'#ff4033',1)
      block(22.4,sign*6,2.45,6,'#effdff',1)
    }
    c.restore()
  }
  const tag=(u:number,v:number,value:string,signal=true)=>{
    c.save()
    c.translate(at(u),v)
    c.rotate(-angle)
    c.font='bold '+Math.min(14,Math.max(10,13*unit))+'px Inter, sans-serif'
    c.textBaseline='middle';c.textAlign='center'
    const width=c.measureText(value).width
    block(0,0,width+12,20,'#102030e8',6)
    c.fillStyle=signal?'#94ffe6':'#ff916a'
    c.fillText(value,0,0)
    c.restore()
  }
  c.save()
  c.translate(w*.5,h*.5)
  c.rotate(angle)
  const offset=26*unit
  block(0,0,3*w,offset*5.4,'#081321')
  block(0,0,3*w,offset*5.18,'#2c4155')
  block(0,0,3*w,offset*4.53,'#192a3d')
  for(const k of [-1,1]){
    const v=k*offset*2.14
    line(-w,v,w,v,'#aebed3b5',1.5)
    c.setLineDash([3,17])
    line(-w,v*1.135,w,v*1.135,'#ffd894c4',2)
    c.setLineDash([])
  }
  c.setLineDash([10*unit,16*unit])
  line(-w,0,w,0,'#e4eefc77',1.45)
  c.setLineDash([])
  c.beginPath()
  if(trace){
    for(let i=0;i<=Math.floor(heat.elapsed*4);i++){
      const x=at(i/(passTime*4)),z=heat.line[i]*offset*1.834
      if(i===0)c.moveTo(x,z)
      else c.lineTo(x,z)
    }
  }else{
    c.moveTo(at(.059),-offset)
    c.bezierCurveTo(at(.17),-offset,at(.206),offset,at(.318),offset)
    c.bezierCurveTo(at(.535),offset,at(.492),-offset,at(.707),-offset)
    c.lineTo(at(.913),-offset)
  }
  c.lineJoin='round';c.lineCap='round';c.strokeStyle='#54fbd935'
  c.lineWidth=trace?7:12*unit;c.stroke()
  c.strokeStyle='#72f6d5';c.lineWidth=trace?2.2:3;c.stroke()
  if(trace){
    for(let tick=0;tick<=passTime;tick+=15){
      const x=at(tick/passTime)
      line(x,-offset*2.086,x,offset*2.07,'#cefff632',.85)
      c.save()
      c.translate(x,offset*2.913)
      c.rotate(-angle)
      c.font='600 10px Inter, sans-serif'
      c.fillStyle='#b6c8d7';c.textAlign='center'
      c.fillText(tick+'s',0,0)
      c.restore()
    }
    let last=-99
    for(const event of heat.events){
      const {t,side,points}=event
      const u=t/passTime,x=at(u),v=Math.max(-1,Math.min(1,side/2.52))*offset*1.834
      block(x,v,8,8,'#041726',4)
      block(x,v,5.5,5.5,points?'#89ffdc':'#ff7036',3)
      if((t-last)*length/passTime<56||u>.96)continue
      tag(u,-offset*3.01,points?'+'+points:'×',!!points)
      last=t
    }
  }else{
    car(.343,-offset)
    car(.729,offset)
    car(.062,-offset,true)
    tag(.342,-offset*3.27,'+100')
    tag(.733,-offset*3.27,'+155')
    for(const sign of [-1,1])line(at(.915)-8*unit,-offset+sign*6*unit,at(.918),-offset,'#80fadd',3)
  }
  c.restore()
}
