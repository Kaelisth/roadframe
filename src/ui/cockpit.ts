import type { CameraMode } from '../core/cameraRig'
import { armRatio, bezel, swingAt } from '../core/wipers'
import { Cabin } from './interior'
import {engineNote,gearText,type TachReading} from '../vehicle/gearbox'
import type { LightingPreset } from '../visuals/atmosphere'
import './cockpit.css'

type Context = CanvasRenderingContext2D
type Drop = { x: number; y: number; radius: number; velocity: number }
const TAU = Math.PI * 2

/** Half a sweep out and back with a short pause at the cowl. */
export function wiperAngle(seconds: number) {
  const beat = Math.min(1, (seconds % 2.6) / 1.84)
  return .16 + 1.9 * (.5 - .5 * Math.cos(TAU * beat))
}

/** Reuse a single bead sprite. The dark rim stays legible against daylight,
 * and the inverted sky glint reads over dark road and street lights. */
function dropSprite() {
  const canvas = document.createElement('canvas')
  canvas.width = 48
  canvas.height = 64
  const g = canvas.getContext('2d')!
  g.beginPath()
  g.moveTo(24, 5)
  g.bezierCurveTo(37, 10, 47, 35, 40, 49)
  g.bezierCurveTo(34, 62, 11, 61, 6, 45)
  g.bezierCurveTo(2, 31, 15, 4, 24, 5)
  g.closePath()
  const bead = g.createLinearGradient(22, 8, 26, 57)
  bead.addColorStop(0, 'rgba(140,184,223,.22)')
  bead.addColorStop(.37, 'rgba(2,11,24,.42)')
  bead.addColorStop(.55, 'rgba(51,69,78,.10)')
  bead.addColorStop(.78, 'rgba(184,211,239,.34)')
  bead.addColorStop(1, 'rgba(226,240,255,.8)')
  g.fillStyle = bead
  g.fill()
  g.lineWidth = 2.5
  g.strokeStyle = 'rgba(7,15,31,.39)'
  g.stroke()
  g.beginPath()
  g.moveTo(11, 31)
  g.quadraticCurveTo(13, 18, 21, 16)
  g.lineWidth = 4
  g.lineCap = 'round'
  g.strokeStyle = 'rgba(245,251,255,.94)'
  g.stroke()
  g.beginPath()
  g.arc(33, 45, 3, 0, TAU)
  g.fillStyle = '#fff5e1'
  g.fill()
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

export class CockpitOverlay {
  private readonly layer = document.createElement('div')
  private readonly glass = document.createElement('canvas')
  private readonly ctx: Context
  private readonly sprite = dropSprite()
  private readonly cabin = new Cabin()
  private gear = 0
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
  private modeled = false
  private visor=false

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
      this.cabin.dispose()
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
    const radius = .0029 + .0068 * this.random() ** 2
    return { x: this.random(), y: initial ? this.random()*.87 : this.random()*.75-.1,
      radius, velocity: radius * (1 + this.random() * 1.8) }
  }

  private windshield(w: number, h: number, dt: number, speed: number, wipe: number) {
    if (!this.rainy) {
      this.elapsed = 0
      this.drops.length = 0
      const count = Math.min(230,Math.max(75,Math.round(w*h / 3600)))
      for (let i=0; i<count; i++) this.drops.push(this.newDrop(true))
    }
    const mounts=this.visor?[]:this.modeled?[.142,.58]:[.18,.61]
    const prev = this.modeled?swingAt(wipe-dt):wiperAngle(this.elapsed)
    this.elapsed += dt
    const angle = this.modeled?swingAt(wipe):wiperAngle(this.elapsed)
    const arm = this.modeled?h*armRatio(w/h):Math.min(h*.67,w*(w<h ? .78 : .46))
    const baseY = this.modeled?h*.696:h - Math.min(h*.241,w*.354)*(w<h ? 1.19 : .95)
    const floor = Math.min(prev,angle)-.025, ceiling = Math.max(prev,angle)+.025
    const g = this.ctx
    for (let i=0; i<this.drops.length; i++) {
      const drop = this.drops[i]
      drop.y += drop.velocity * dt / (1+Math.abs(speed)*.045)
      drop.x -= dt * Math.abs(speed) * .000022
      if(this.visor){
        drop.y-=dt*speed*speed*drop.radius*.014
        drop.x+=dt*speed*.01*(drop.x-.5)
      }
      const x = drop.x*w, y = drop.y*h
      let swept = false
      for (const mount of mounts) {
        const dx = x-mount*w, dy = baseY-y
        const direction = Math.atan2(dy,dx), range = Math.hypot(dx,dy)
        if (direction >= floor && direction <= ceiling && range > arm*(this.modeled?.232:.27) && range < arm) swept = true
      }
      if (swept || drop.y > .87 || drop.x < -.01 || this.visor&&(drop.x>1.01||drop.y<-.11)) {
        // A freshly cleared bead returns as a tiny deposit, then grows.
        if (dt > 0) {
          const newDrop = this.newDrop(false)
          newDrop.radius *= .56
          if(this.visor)newDrop.y=this.random()*.74
          this.drops[i] = newDrop
        }
        continue
      }
      drop.radius = Math.min(.0098, drop.radius + dt*.00034)
      const size = drop.radius*Math.max(460,Math.min(w,h,920))
      const stretch = 1 + Math.min(.65, drop.velocity*22)
      g.drawImage(this.sprite,x-size,y-size*stretch,2*size,2*size*stretch)
    }
    if(this.modeled)return
    g.lineCap = 'round'
    for (const mount of mounts) {
      const x = w*mount, vx = Math.cos(angle)*arm, vy = -Math.sin(angle)*arm
      segment(g,x,baseY,x+vx*.52,baseY+vy*.59,Math.max(2,h*.005),'#242b33')
      segment(g,x+vx*.52,baseY+vy*.59,x+vx*.63,baseY+vy*.63,Math.max(2,h*.004),'#35404b')
      segment(g,x+vx*.27,baseY+vy*.27,x+vx,baseY+vy,Math.max(2.8,h*.0065),'#151b22')
      segment(g,x+vx*.29,baseY+vy*.29-1,x+vx*.99,baseY+vy*.99-1,1,'#55616b')
    }
  }

  update(dt: number, steering: number, speed: number, raining: boolean, driveSide: 1 | -1 = 1, throttle = 0, preset: LightingPreset = 'night', modeled=false, wipe=0, tach?:TachReading,visor=false) {
    if (this.mode !== 'cockpit') return
    if(modeled!==this.modeled || visor!==this.visor) {
      this.visor=visor
      this.rainy=false
      this.modeled=modeled
      this.dirty=true
      this.cabin.dispose()
    }
    // Cap the translucent windshield's redraw rate separately from WebGL.
    // Carry sub-frame time so wiper speed stays the same at 30, 60 and 120 Hz.
    this.rainStep = raining ? this.rainStep + Math.min(.12,Math.max(0,dt)) : 0
    if (!this.dirty && raining && this.rainy && dt > 0 && this.rainStep < 1/30) return
    const kmh = Math.round(Math.abs(speed)*3.6)
    const note = tach??engineNote(speed,throttle,this.gear)
    this.gear = note.gear
    const label=gearText(speed,throttle,note)
    const gauge = `${kmh}/${label}/${Math.round(note.rpm/25)}/${driveSide}/${preset}`
    if (!this.dirty && (modeled || (gauge === this.lastGauge && steering === this.lastSteer)) &&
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
    if(!visor)windshieldFrame(g,w,h)
    if (raining) {
      g.save()
      if(driveSide>0){g.translate(w,0);g.scale(-1,1)}
      if(modeled){
        g.beginPath()
        g.rect(0,0,w,h*.687)
        // Project the mirrored bezel onto the fallback Canvas when High
        // is selected but the post-processing pass is bypassed.
        const {visible,x,y,width}=bezel(w/h,window.innerHeight<470)
        if(visible&&!visor){
          const span=width*h*.5
          const cx=w*.5+x*h,cy=h*(.5-y*.5)
          g.rect(cx-span*.58,cy-span*.193,span*1.16,span*.399)
          g.rect(cx-span*.114,0,span*.228,Math.max(0,cy-span*.193))
        }
        g.clip('evenodd')
      }
      this.windshield(w,h,this.rainStep,speed,wipe)
      g.restore()
    }
    this.rainStep = 0
    this.rainy = raining
    if(!modeled)this.cabin.draw(g,w,h,driveSide,preset,steering,kmh,label,note.rpm)
    this.lastGauge = gauge
    this.lastSteer = steering
  }

  dispose() {
    this.resize.disconnect()
    this.cabin.dispose()
    this.layer.remove()
    this.drops.length = 0
    this.glass.width = this.glass.height = 0
    this.sprite.width = this.sprite.height = 0
  }
}
