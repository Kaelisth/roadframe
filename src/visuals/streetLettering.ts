import { CanvasTexture, LinearFilter, SRGBColorSpace } from 'three'
import type { Label } from '../workers/locality'

type Theme = 'station' | 'metro' | 'street' | 'shop' | 'bus' | 'kiosk' | 'cafe'
const colors = {
  station:['#d4e6e3','#061717','#21895c'],
  metro: ['#eff9ff','#0e263e','#0088bd'], bus: ['#eef4ff','#073454','#d57125'],
  street: ['#153984','#f8ffff','#f2fbff'], cafe: ['#173c39','#fff5e2','#f2b079'],
  shop: ['#7a2432','#fff9e9','#ffd49a'], kiosk: ['#e14423','#ffffff','#ffffff'],
} as const

/** Dynamic names come only from map text. The atlas carries ink, never
 * depth or lighting. Frames, projecting signs, glazing and light bars
 * have their own geometry and cast actual shadows. */
export class StreetLettering {
  private readonly paper = document.createElement('canvas')
  private readonly g: CanvasRenderingContext2D
  private readonly keys: string[] = []
  private readonly slots = new Map<string, number>()
  readonly texture: CanvasTexture

  constructor() {
    this.paper.width = 1024
    this.paper.height = 1024
    this.g = this.paper.getContext('2d')!
    this.texture = new CanvasTexture(this.paper)
    this.texture.name = 'Street lettering · local names'
    this.texture.colorSpace = SRGBColorSpace
    this.texture.anisotropy = 4
    this.texture.magFilter = LinearFilter
  }

  begin() { this.slots.clear() }

  add(label: Label, theme: Theme, region: string) {
    const key = [theme,region,label.name,label.nameEn].join('\n')
    const previous = this.slots.get(key)
    if (previous !== undefined) return previous
    if (this.slots.size >= 16 || !label.name) return -1
    const id = this.slots.size
    this.slots.set(key,id)
    if (this.keys[id] === key) return id
    this.keys[id] = key
    const g = this.g
    g.save()
    g.translate((id%2)*512,Math.floor(id/2)*128)
    let [paper, ink, accent]: readonly string[] = colors[theme]
    const paris = region === 'paris', japan = region === 'tokyo', ny = region === 'new-york'
    if (theme === 'street' && (ny || region === 'san-francisco')) paper = ny ? '#03513c' : '#111c29'
    if (theme === 'street' && paris) { paper='#163452'; accent='#33a881' }
    if (theme === 'metro' && paris) { paper='#713020'; ink='#f9de90'; accent='#f8e1af' }
    if (theme === 'metro' && ny) { paper='#0a1116'; ink='#f9fcfc'; accent='#e77036' }
    g.fillStyle = paper
    g.fillRect(0,0,512,128)
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    const font = (size: number, weight = 700) =>
      g.font = weight+' '+size+'px "Inter Variable","Noto Sans CJK JP","Yu Gothic",sans-serif'
    if (theme === 'street') {
      g.strokeStyle = accent
      g.lineWidth = paris ? 7 : 2.6
      g.beginPath()
      g.roundRect(8,8,496,112,10)
      g.stroke()
    }
    if (theme==='station') {
      g.fillStyle=accent
      g.fillRect(0,0,14,128)
      g.fillRect(498,0,14,128)
      g.fillRect(0,116,512,12)
    }
    const badge = theme === 'metro' || theme === 'bus'
    if (badge) {
      g.fillStyle = accent
      g.beginPath()
      g.arc(64,64,43,0,2*Math.PI)
      g.fill()
      g.fillStyle = theme === 'metro' && paris ? paper : '#fff'
      font(60,800)
      g.fillText(theme==='bus'?'B':'M',64,66)
    }
    const second = label.nameEn ||
      (theme === 'metro' ? japan ? 'SUBWAY' : paris ? 'MÉTRO' : 'SUBWAY STATION'
        : theme === 'bus' ? 'BUS STOP' : '')
    const cx = badge ? 302 : 256, available = badge ? 363 : 461
    if (theme === 'shop' || theme === 'cafe') {
      g.fillStyle=accent
      g.fillRect(0,8,512,3)
      g.fillRect(0,117,512,3)
    }
    const name = label.name.split(';')[0].slice(0,28)
    font(second ? 53 : 62, theme === 'cafe' ? 600 : 750)
    g.fillStyle = ink
    g.fillText(name,cx,second ? 48 : 66,available)
    if (second) {
      font(28,600)
      g.fillText(second.slice(0,42),cx,94,available)
    }
    g.restore()
    this.texture.needsUpdate = true
    return id
  }

  dispose() {
    this.texture.dispose()
    this.paper.width = this.paper.height = 0
  }
}
