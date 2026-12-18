import type { AtlasPaint } from './atlasPaint'
import type { Guide } from '../game/session'
import { drawGuidance } from './routePaint'
import {engineNote,gearText,type TachReading} from '../vehicle/gearbox'
import type { LocalFrame } from '../core/geo'
import type { RoadIndex } from '../map/roadIndex'
import { landmarkSites } from '../map/landmarkFootprints'

const TAU = 2 * Math.PI
const polar = (angle: number, radius: number) => {
  const a = angle * Math.PI / 180
  return [120 + Math.sin(a) * radius, 120 - Math.cos(a) * radius].map(v => v.toFixed(2)).join(' ')
}
function dialPath(from: number, to: number, r: number) {
  return `M${polar(from, r)}A${r} ${r} 0 ${Number(to - from > 180)} 1 ${polar(to, r)}`
}

/** Scale is in crankshaft RPM, shared with the engine synth even while muted. */
function tickMarks(end:number){
  return Array.from({length:end*10+1}, (_, i) => {
    const mark = -126 + 25.2*i/end, major = i % 10 === 0, half = i % 5 === 0
    const [x,y] = polar(mark, 78).split(' ')
    const color = i >= (end-1)*10 ? '#ff6240' : major ? '#fff' : '#c7d3df'
    return `<path d="M${polar(mark, major ? 91 : half ? 95 : 98)}L${polar(mark,103)}" stroke="${color}" stroke-width="${major ? 2.5 : half ? 1.7 : 1}"/>
      ${major ? `<text x="${x}" y="${y}" fill="${color}">${i/10}</text>` : ''}`
  }).join('')
}
export function tachometer() {
  return `<section class="rf-speed" aria-label="Instrument cluster">
    <svg class="rf-dial" viewBox="0 0 240 240" fill="none" aria-hidden="true">
      <path d="${dialPath(-126,126,110)}" stroke="#e2edff" stroke-opacity=".26" stroke-width="4"/>
      <path class="rf-redline" d="${dialPath(90,126,110)}" stroke="#ff5336" stroke-width="4"/>
      <path class="rf-tach-bar" d="${dialPath(-126,126,110)}" pathLength="7000" stroke="#ff7034" stroke-width="5" stroke-dasharray="7000" stroke-dashoffset="6190"/>
      <g class="rf-redial" text-anchor="middle" dominant-baseline="central">${tickMarks(7)}</g>
      <g class="rf-revs"><path d="M116 6L120 31L124 6Z" fill="#ff642c"/><path d="M117 6L120 14L123 6Z" fill="#fff"/></g>
    </svg>
    <div class="rf-rpm-unit" aria-hidden="true">RPM × 1000</div>
    <div class="rf-speed-figure"><b data-field="speed">0</b><span>km/h</span></div>
    <b class="rf-gear" data-field="gear" aria-label="Gear">N</b>
  </section>`
}

export const mapMarkup = `<div class="rf-radar">
  <canvas width="420" height="420" aria-label="Roads near your car, facing the direction of travel"></canvas>
  <svg viewBox="0 0 200 200" class="rf-radar-overlay" aria-hidden="true">
    <defs><radialGradient id="halo"><stop stop-color="#fc6926" stop-opacity=".46"/><stop offset="1" stop-color="#ff702e" stop-opacity="0"/></radialGradient></defs>
    <circle cx="100" cy="100" r="98" stroke="#edf3ff" stroke-opacity=".65" stroke-width="1.25" fill="none"/>
    <circle cx="100" cy="100" r="25" fill="url(#halo)"/>
    <path fill="#ff6425" stroke="#fff" stroke-width="1.75" stroke-linejoin="round" d="M100 87L109 109L100 105L91 109Z"/>
  </svg>
</div>`

const roadStyles = [
  { color: '#566579', width: 1.75 }, { color: '#7d8c9e', width: 2.75 },
  { color: '#c3cdd7', width: 4.1 }, { color: '#e9eff6', width: 5.25 },
]

/** Map queries are bounded in metres. Rotation, scrolling and zoom reuse the
 * cached, batch-stroked centerlines as long as the radar stays in the window. */
class Radar {
  private readonly g: CanvasRenderingContext2D
  private paths: Path2D[] = []
  private monuments: {x: number, z: number}[] = []
  private revision = -1
  private chart = -1
  private shore?:HTMLCanvasElement
  private cx = 0
  private cz = 0
  private x = Infinity
  private z = Infinity
  private angle = Infinity
  private pin?: {x:number; z:number}
  private route?:Guide['route']
  private last = -Infinity
  private zoom = .40
  constructor(canvas: HTMLCanvasElement, private index: RoadIndex, private frame: LocalFrame, private paint:AtlasPaint) {
    // A small, repeatedly stroked instrument is cheaper to rasterise
    // locally than to put every dashed join on the WebGL command queue.
    // Use the same backing for the cached chart and the visible dial.
    this.g = canvas.getContext('2d',{willReadFrequently:true})!
  }
  private rebuild(x: number, z: number) {
    this.paths = roadStyles.map(() => new Path2D())
    for (const road of this.index.query(x,z,435)) {
      const size = road.width > 13 ? 3 : road.width > 7.5 ? 2 : road.width > 4.8 ? 1 : 0
      const path = this.paths[size]
      path.moveTo(road.ax,road.az)
      path.lineTo(road.bx,road.bz)
    }
    this.monuments = landmarkSites.map(site => this.frame.toLocal(site.lon,site.lat))
    // The nautical chart is often thousands of points. Keep a north-up
    // patch under the dial while the car turns. At .26x the 93px radar
    // has a 358 m radius. Leave another 45 m for its rebuild interval.
    if(this.paint.grade?.coast){
      if(!this.shore){
        this.shore=document.createElement('canvas')
        this.shore.width=this.shore.height=836
      }
      const g=this.shore.getContext('2d',{willReadFrequently:true})!
      g.setTransform(1,0,0,1,418-x,418-z)
      g.clearRect(x-418,z-418,836,836)
      this.paint.coastalRadar(g,x,z,418)
    }else if(this.shore){
      this.shore.width=this.shore.height=0
      this.shore=undefined
    }
    this.cx = x
    this.cz = z
    this.revision = this.index.revision
  }

  draw(now: number, x: number, z: number, heading: number, speed: number, pin?: {x:number; z:number},guide?:Guide) {
    const marked = this.route!==guide?.route || this.pin?.x !== pin?.x || this.pin?.z !== pin?.z
    this.route=guide?.route
    this.pin = pin
    const changed = this.chart!==this.paint.chartVersion || this.index.revision !== this.revision || Math.hypot(x-this.cx,z-this.cz) > 45
    const zoom = .4 - Math.min(1,Math.abs(speed)*.03)*.14
    if (!changed && !marked && now-this.last < 48) return
    if (!changed && !marked && Math.hypot(x-this.x,z-this.z) < .14 && Math.abs(this.angle-heading) < .001 &&
        Math.abs(this.zoom-zoom) < .001) return
    this.chart=this.paint.chartVersion
    if (changed) this.rebuild(x,z)
    this.x=x; this.z=z; this.angle=heading
    this.zoom += (zoom-this.zoom) * Math.min(1,(now-this.last)*.003)
    this.last = now
    const g = this.g
    const px = g.canvas.width/200
    g.setTransform(px,0,0,px,100*px,100*px)
    g.clearRect(-100,-100,200,200)
    g.save()
    g.beginPath()
    g.arc(0,0,93,0,TAU)
    g.clip()
    g.rotate(-heading)
    g.save()
    g.scale(this.zoom,this.zoom)
    g.translate(-x,-z)
    if(this.shore)g.drawImage(this.shore,this.cx-418,this.cz-418)
    g.lineJoin = g.lineCap = 'round'
    for (let i=0; i<this.paths.length; i++) {
      const style = roadStyles[i]
      g.lineWidth = style.width/this.zoom
      g.strokeStyle = style.color
      g.stroke(this.paths[i])
    }
    if (guide) drawGuidance(g,guide,this.zoom,{x,z})
    g.restore()
    for (const site of this.monuments) {
      const dx = (site.x - x)*this.zoom, dz = (site.z - z)*this.zoom
      if (dx*dx+dz*dz > 87*87 || dx*dx+dz*dz < 14*14) continue
      g.save()
      g.translate(dx, dz)
      g.rotate(Math.PI/4)
      g.fillStyle = '#203245'
      g.strokeStyle = '#83eee7'
      g.lineWidth = 1.7
      g.fillRect(-4.5,-4.5,9,9)
      g.strokeRect(-4.5,-4.5,9,9)
      g.fillStyle = g.strokeStyle
      g.fillRect(-1.5,-1.5,3,3)
      g.restore()
    }
    if (pin) {
      const dx=(pin.x-x)*this.zoom, dz=(pin.z-z)*this.zoom
      const length=Math.max(.001,Math.hypot(dx,dz))
      const s=Math.min(1,79/length)
      g.strokeStyle='#ffe4bf'
      g.setLineDash([3,4])
      g.lineWidth=1.8
      g.beginPath();g.moveTo(0,0);g.lineTo(dx*s,dz*s);g.stroke()
      g.setLineDash([])
      g.beginPath()
      g.arc(dx*s,dz*s,6,0,TAU)
      g.fillStyle='#ff7536'
      g.fill()
      g.stroke()
    }
    g.restore()
    const nx = -Math.sin(heading)*87, ny = -Math.cos(heading)*87
    g.beginPath()
    g.arc(nx,ny,9,0,TAU)
    g.fillStyle = '#f0f5ff'
    g.fill()
    g.fillStyle = '#161f2a'
    g.textAlign = 'center'
    g.font = 'bold 11px Arial'
    g.fillText('N',nx,ny+4)
  }
  dispose() {
    this.paths.length = this.monuments.length = 0
    if(this.shore)this.shore.width=this.shore.height=0
    this.shore=undefined
    this.g.canvas.width = this.g.canvas.height = 0
  }
}

export function bindInstruments(root: HTMLElement, index: RoadIndex, frame: LocalFrame, paint:AtlasPaint) {
  const radar = new Radar(root.querySelector('.rf-radar canvas')!, index, frame, paint)
  const needle = root.querySelector<SVGGElement>('.rf-revs')!
  const bar = root.querySelector<SVGPathElement>('.rf-tach-bar')!
  const speedo = root.querySelector<HTMLElement>('[data-field=speed]')!
  const gear = root.querySelector<HTMLElement>('[data-field=gear]')!
  let lastGear=0,lastRPM=0,dial=7
  const update = (time: number, x: number, z: number, heading: number, speed: number, throttle: number, pin?: {x:number; z:number},guide?:Guide,tach?:TachReading) => {
    radar.draw(time,x,z,heading,speed,pin,guide)
    const note = tach??engineNote(speed,throttle,lastGear)
    lastGear = note.gear
    const label=gearText(speed,throttle,note)
    gear.classList.toggle('rf-manual',!!tach?.manual)
    gear.classList.toggle('rf-upshift',!!tach?.light)
    if (gear.textContent !== label) gear.textContent = label
    const digits = String(Math.round(Math.abs(speed)*3.6))
    if (digits !== speedo.textContent) speedo.textContent = digits
    const end=(tach?.line??0)>8000?10:7
    if(dial!==end){
      dial=end
      root.querySelector('.rf-redial')!.innerHTML=tickMarks(dial)
      root.querySelector('.rf-redline')!.setAttribute('d',dialPath(126-252/dial,126,110))
    }
    const rpm = Math.round(note.rpm*7/end)
    if (lastRPM === rpm) return
    lastRPM = rpm
    needle.style.transform = `rotate(${-126 + rpm*.036}deg)`
    bar.style.strokeDashoffset = String(7000-rpm)
  }
  return { update, dispose: () => radar.dispose() }
}
