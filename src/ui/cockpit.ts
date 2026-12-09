import type { CameraMode } from '../core/cameraRig'
import './cockpit.css'

type Context = CanvasRenderingContext2D
type Drop = { x: number; y: number; radius: number; velocity: number }
const TAU = Math.PI * 2

/** Half a sweep out and back with a short pause at the cowl. */
export function wiperAngle(seconds: number) {
  const beat = Math.min(1, (seconds % 2.6) / 1.84)
  return .16 + 1.9 * (.5 - .5 * Math.cos(TAU * beat))
}

function dropSprite() {
  const canvas = document.createElement('canvas')
  canvas.width = 30
  canvas.height = 40
  const g = canvas.getContext('2d')!
  const bead = g.createRadialGradient(9, 9, 0, 16, 21, 17)
  bead.addColorStop(0, 'rgba(218,234,249,.35)')
  bead.addColorStop(.48, 'rgba(118,150,184,.06)')
  bead.addColorStop(.83, 'rgba(16,28,44,.30)')
  bead.addColorStop(1, 'rgba(151,179,204,.05)')
  g.fillStyle = bead
  g.beginPath()
  g.moveTo(17, 2)
  g.bezierCurveTo(18, 12, 30, 23, 24, 31)
  g.bezierCurveTo(19, 40, 3, 36, 4, 26)
  g.bezierCurveTo(4, 18, 13, 10, 17, 2)
  g.fill()
  g.strokeStyle = 'rgba(235,245,255,.78)'
  g.lineWidth = 1.7
  g.beginPath()
  g.moveTo(7, 24)
  g.quadraticCurveTo(9, 19, 12, 17)
  g.stroke()
  return canvas
}

function segment(g: Context, x1: number, y1: number, x2: number, y2: number, width: number, color: string) {
  g.beginPath()
  g.moveTo(x1, y1)
  g.lineTo(x2, y2)
  g.lineWidth = width
  g.strokeStyle = color
  g.stroke()
}

function windshieldFrame(g: Context, w: number, h: number) {
  for (const flip of [false, true]) {
    g.save()
    if (flip) { g.translate(w, 0); g.scale(-1, 1) }
    const bevel = g.createLinearGradient(0, 0, w*.045, h*.01)
    bevel.addColorStop(0, '#12171f')
    bevel.addColorStop(.8, '#303844')
    bevel.addColorStop(1, '#10161e')
    g.fillStyle = bevel
    g.beginPath()
    g.moveTo(0, 0)
    g.lineTo(w*.039, 0)
    g.quadraticCurveTo(w*.011, h*.35, 0, h*.72)
    g.fill()
    g.restore()
  }
  const shade = g.createLinearGradient(0, 0, 0, h*.20)
  shade.addColorStop(0, 'rgba(30,52,65,.22)')
  shade.addColorStop(1, 'rgba(30,52,65,0)')
  g.fillStyle = shade
  g.fillRect(0, 0, w, h*.20)
}

/** Drawn in a metric-independent instrument space so the wheel stays circular on portrait screens. */
function dashboard(g: Context, w: number, h: number, wheelX: number, radius: number, kmh: number, reverse: boolean) {
  const sill = h*.848
  const dash = g.createLinearGradient(0,sill,0,h)
  dash.addColorStop(0,'#333c46')
  dash.addColorStop(.20,'#252c35')
  dash.addColorStop(.70,'#141a21')
  dash.addColorStop(1,'#0d1117')
  g.fillStyle = dash
  g.beginPath()
  g.moveTo(0,sill+h*.025)
  g.bezierCurveTo(w*.24,sill-h*.015,w*.71,sill-h*.015,w,sill+h*.025)
  g.lineTo(w,h); g.lineTo(0,h); g.closePath(); g.fill()
  // A stitched shoulder and long defrost vent keep the top of the dash low.
  g.strokeStyle = '#a88e7b'
  g.lineWidth = 1
  g.setLineDash([3,4])
  g.beginPath(); g.moveTo(0,sill+h*.051)
  g.quadraticCurveTo(w*.52,sill+h*.009,w,sill+h*.051); g.stroke()
  g.setLineDash([])
  g.lineCap = 'round'
  for (const side of [-1,1]) {
    const ventX = wheelX + side * radius * 1.54
    segment(g,ventX-radius*.31,sill+h*.020,ventX+radius*.31,sill+h*.020,3.6,'#10151c')
  }

  const cy = h + radius*.04
  g.save()
  g.translate(wheelX,cy)
  g.scale(radius, radius)
  const hood = g.createLinearGradient(0,-1.22,0,-.43)
  hood.addColorStop(0,'#515b66'); hood.addColorStop(.14,'#313b47'); hood.addColorStop(.38,'#151b24'); hood.addColorStop(1,'#0c1016')
  g.fillStyle = hood
  g.beginPath(); g.moveTo(-1.22,-.23); g.quadraticCurveTo(-1.14,-1.19,-.54,-1.20)
  g.quadraticCurveTo(0,-1.27,.54,-1.20); g.quadraticCurveTo(1.10,-1.12,1.22,-.23); g.closePath(); g.fill()
  const glass = g.createLinearGradient(0,-1.1,0,-.38)
  glass.addColorStop(0,'#131923'); glass.addColorStop(1,'#222c35')
  g.fillStyle = glass
  g.beginPath(); g.moveTo(-1.02,-.28); g.quadraticCurveTo(-.92,-1.00,-.48,-1.04)
  g.quadraticCurveTo(.06,-1.10,.48,-1.04); g.quadraticCurveTo(.95,-.98,1.02,-.28); g.fill()
  // A restrained 0–120 band and a digital readout inside the binnacle.
  for (let i = 0; i <= 23; i++) {
    const x = (i - 11.5) * .058
    const y = -.88 + x*x*.18
    segment(g,x,y,x+.014,y+.04,.018,i*120/23 <= kmh ? '#f4a16e' : '#45505a')
  }
  g.textAlign = 'center'
  g.fillStyle = '#f4f4e9'
  g.font = '600 .35px ui-monospace, Consolas, monospace'
  g.fillText(String(kmh),0,-.46)
  g.font = '500 .088px ui-monospace, Consolas, monospace'
  g.fillStyle = '#adbdc8'
  g.fillText('km/h', 0,-.32)
  g.fillStyle = '#eba273'
  g.font = '600 .13px ui-monospace, Consolas, monospace'
  g.fillText(reverse ? 'R' : 'D',.54,-.48)
  g.restore()
}

function wheel(g: Context, x: number, y: number, r: number, steering: number) {
  g.save()
  g.translate(x,y); g.rotate(steering*.86); g.scale(r,r)
  g.lineCap = 'round'
  const rim = g.createLinearGradient(-1,-1,.6,.36)
  rim.addColorStop(0,'#515963'); rim.addColorStop(.3,'#303944'); rim.addColorStop(.55,'#1d252f'); rim.addColorStop(1,'#141a22')
  g.beginPath(); g.arc(0,0,.97,0,TAU); g.strokeStyle='#090d12'; g.lineWidth=.190; g.stroke()
  g.strokeStyle=rim; g.lineWidth=.142; g.stroke()
  g.beginPath(); g.arc(0,0,.93,Math.PI*1.08,Math.PI*1.92)
  g.strokeStyle='#68717b';g.lineWidth=.008;g.setLineDash([.035,.038]);g.stroke();g.setLineDash([])
  for (const side of [-1,1]) {
    segment(g,side*.94,-.06,side*.32,.14,.14,'#151b23')
    segment(g,side*.93,-.095,side*.31,.10,.028,'#79838a')
  }
  g.fillStyle='#25303a'
  g.beginPath();g.roundRect(-.39,-.18,.78,.47,.16);g.fill()
  segment(g,-.115,-.007,.115,-.007,.019,'#b5bdc4')
  segment(g,-.058,.049,.058,.049,.014,'#e37d4b')
  segment(g,0,-1.015,0,-.916,.047,'#ef9562')
  g.restore()
}

export class CockpitOverlay {
  private readonly layer = document.createElement('div')
  private readonly glass = document.createElement('canvas')
  private readonly ctx: Context
  private readonly sprite = dropSprite()
  private readonly drops: Drop[] = []
  private readonly resize: ResizeObserver
  private mode: CameraMode = 'chase'
  private elapsed = 0
  private rainStep = 0
  private dirty = true
  private seed = 437325
  private lastGauge = ''
  private lastSteer = NaN
  private rainy = false

  constructor(private readonly world: HTMLCanvasElement) {
    this.layer.className = 'rf-view-overlay'
    this.layer.setAttribute('aria-hidden','true')
    this.layer.dataset.view = 'chase'
    this.layer.hidden = true
    this.glass.className = 'rf-windshield'
    this.layer.append(this.glass)
    world.insertAdjacentElement('afterend',this.layer)
    this.ctx = this.glass.getContext('2d')!
    this.resize = new ResizeObserver(() => { this.dirty = true })
    this.resize.observe(world)
  }

  setMode(mode: CameraMode) {
    if (this.mode === mode) return
    if (this.mode === 'cockpit') {
      this.glass.width = this.glass.height = 0
      this.drops.length = 0
      this.rainy = false
      this.rainStep = 0
    }
    this.mode = mode
    this.layer.dataset.view = mode
    this.layer.hidden = mode === 'chase'
    this.glass.hidden = mode !== 'cockpit'
    this.dirty = true
  }

  private random() {
    this.seed = (Math.imul(1664525,this.seed) + 1013904223) >>> 0
    return this.seed / 4294967296
  }

  private newDrop(initial: boolean): Drop {
    const radius = .0023 + .0054 * this.random() ** 1.6
    return { x: this.random(), y: initial ? this.random()*.87 : this.random()*.75-.1,
      radius, velocity: radius * (1 + this.random() * 1.8) }
  }

  private windshield(w: number, h: number, dt: number, speed: number) {
    if (!this.rainy) {
      this.elapsed = 0
      this.drops.length = 0
      const count = Math.min(150,Math.max(45,Math.round(w*h / 4200)))
      for (let i=0; i<count; i++) this.drops.push(this.newDrop(true))
    }
    const prev = wiperAngle(this.elapsed)
    this.elapsed += dt
    const angle = wiperAngle(this.elapsed)
    const arm = Math.min(h*.67,w*.46)
    const baseY = h*.852
    const floor = Math.min(prev,angle)-.025, ceiling = Math.max(prev,angle)+.025
    const g = this.ctx
    for (let i=0; i<this.drops.length; i++) {
      const drop = this.drops[i]
      drop.y += drop.velocity * dt / (1+Math.abs(speed)*.045)
      drop.x -= dt * Math.abs(speed) * .000022
      const x = drop.x*w, y = drop.y*h
      let swept = false
      for (const mount of [.18,.61]) {
        const dx = x-mount*w, dy = baseY-y
        const direction = Math.atan2(dy,dx), range = Math.hypot(dx,dy)
        if (direction >= floor && direction <= ceiling && range > arm*.27 && range < arm) swept = true
      }
      if (swept || drop.y > .87 || drop.x < -.01) {
        // A freshly cleared bead returns as a tiny deposit, then grows.
        if (dt > 0) {
          const newDrop = this.newDrop(false)
          newDrop.radius *= .45
          this.drops[i] = newDrop
        }
        continue
      }
      drop.radius = Math.min(.0075, drop.radius + dt*.00019)
      const size = drop.radius*Math.min(w,h)
      g.drawImage(this.sprite,x-size,y-size,2*size,2.7*size)
    }
    g.lineCap = 'round'
    for (const mount of [.18,.61]) {
      const x = w*mount, vx = Math.cos(angle)*arm, vy = -Math.sin(angle)*arm
      segment(g,x,baseY,x+vx*.52,baseY+vy*.59,Math.max(2,h*.005),'#242b33')
      segment(g,x+vx*.52,baseY+vy*.59,x+vx*.63,baseY+vy*.63,Math.max(2,h*.004),'#35404b')
      segment(g,x+vx*.27,baseY+vy*.27,x+vx,baseY+vy,Math.max(2.8,h*.0065),'#151b22')
      segment(g,x+vx*.29,baseY+vy*.29-1,x+vx*.99,baseY+vy*.99-1,1,'#55616b')
    }
  }

  update(dt: number, steering: number, speed: number, raining: boolean, driveSide: 1 | -1 = 1) {
    if (this.mode !== 'cockpit') return
    // Cap the translucent windshield's redraw rate separately from WebGL.
    // Carry sub-frame time so wiper speed stays the same at 30, 60 and 120 Hz.
    this.rainStep = raining ? this.rainStep + Math.min(.12,Math.max(0,dt)) : 0
    if (!this.dirty && raining && this.rainy && dt > 0 && this.rainStep < 1/30) return
    const kmh = Math.round(Math.abs(speed)*3.6)
    const gauge = `${kmh}/${speed<-.1}/${driveSide}`
    if (!this.dirty && gauge === this.lastGauge && steering === this.lastSteer &&
        raining === this.rainy && (!raining || dt === 0)) return
    const w = this.world.clientWidth, h = this.world.clientHeight
    if (!w || !h) return
    if (this.dirty) {
      const ratio = Math.min(window.devicePixelRatio || 1,1.5)
      this.glass.width = Math.round(w*ratio)
      this.glass.height = Math.round(h*ratio)
      this.ctx.setTransform(this.glass.width/w,0,0,this.glass.height/h,0,0)
      this.dirty = false
    }
    const g = this.ctx
    g.clearRect(0,0,w,h)
    windshieldFrame(g,w,h)
    if (raining) this.windshield(w,h,this.rainStep,speed)
    this.rainStep = 0
    this.rainy = raining
    const r = Math.min(h*.227,w*.23)
    const wheelX = w*(.5 + .035*driveSide)
    dashboard(g,w,h,wheelX,r,kmh,speed < -.1)
    wheel(g,wheelX,h-r*.12,r,steering)
    this.lastGauge = gauge
    this.lastSteer = steering
  }

  dispose() {
    this.resize.disconnect()
    this.layer.remove()
    this.drops.length = 0
    this.glass.width = this.glass.height = 0
    this.sprite.width = this.sprite.height = 0
  }
}
