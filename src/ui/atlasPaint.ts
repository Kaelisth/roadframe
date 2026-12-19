import { forkEdges } from '../map/fork'
import type { RoadDebug } from './roadDebug'
import { ReliefMap } from './reliefMap'
import type { Guide } from '../game/session'
import { drawGuidance } from './routePaint'
import type { LocalFrame } from '../core/geo'
import type { TileStream } from '../map/stream'
import type { TileData } from '../map/types'
import type { Traffic } from '../vehicle/traffic'
import { finishes, type Finish } from '../vehicle/coupe'
import type { LightingPreset } from '../visuals/atmosphere'

export interface Position { x: number; z: number }
export interface Driver extends Position { heading: number }
export interface ChartView extends Position { scale: number; bearing: number }
export interface MapStyle { finish: Finish; preset: LightingPreset; boundaries: boolean }

const palettes = {
  night: {
    base: '#111c2a', park: '#173d3d', water: '#103451', low: '#223245', tower: '#2b4056', stroke:'#41576d',
    curb: '#101a25', road: '#51647a', main: '#8999ad', stripe: '#ffdb9a', cars: '#dde4ff', band: '#ffe3c0',
  },
  dusk: {
    base: '#2a2431', park: '#29443e', water: '#293d56', low:'#473c4e', tower:'#5e4d5b', stroke:'#76626a',
    curb: '#221d2a', road: '#83727d', main: '#b89282', stripe: '#ffe499', cars:'#ffdec7', band:'#ffd28d',
  },
  day: {
    base: '#c4c9ca', park: '#92bca2', water: '#85b4d4', low:'#aeb7bf', tower:'#97a7b2', stroke:'#8496a4',
    curb: '#eef2ed', road: '#85909c', main: '#667685', stripe: '#fffbe0', cars:'#faffff', band:'#fff8d9',
  },
}

/** Encoded at the same clipped tile boundaries as the street meshes.
 * Directions of courtyard rings are normalized for non-zero winding. */
function pathsFor(data: TileData,chart?:Int16Array) {
  const [water,park,low,tower] = Array.from({length:4},()=>new Path2D())
  const trail=chart&&new Path2D(), apron=chart&&new Path2D()
  const p = chart ?? data.plan ?? []
  for (let i=0; i<p.length;) {
    const n = p[i++], kind = p[i++], end = i + Math.abs(n)*2
    if (end>p.length) break
    const path = kind===-1 ? water : kind===-2 ? park : kind===-3&&trail ? trail : kind===-4&&apron ? apron : kind>=40 ? tower : low
    let area = 0
    for (let j=i, k=end-2; j<end; k=j,j+=2) area += p[k]*p[j+1]-p[k+1]*p[j]
    const reverse = area*n < 0
    for (let j=i; j<end; j+=2) {
      const a = reverse ? end - 2 - (j-i) : j
      if (j===i) path.moveTo(p[a]/8,p[a+1]/8)
      else path.lineTo(p[a]/8,p[a+1]/8)
    }
    path.closePath()
    i = end
  }
  const streets = new Map<string, {width:number; layer:number; path:Path2D; kerbs?:Path2D}>()
  for (const line of data.centerlines) {
    if (line.access==='no' || line.access==='private' || line.width<=0) continue
    // The measured fork is one paved area with three open ends.
    // Drawing the former centreline ribbons on top would fill the
    // island and put a second kerb through the driver's path.
    if(line.fork){
      if(!streets.has('fork')){
        const {x,z,k}=line.fork
        const path=new Path2D(),kerbs=new Path2D()
        let first=true
        for(const edge of forkEdges)for(const [i,[a,b]] of edge.entries()){
          const u=x+a*k,v=z+b*k
          if(first)path.moveTo(u,v)
          else path.lineTo(u,v)
          first=false
          if(!i)kerbs.moveTo(u,v)
          else kerbs.lineTo(u,v)
        }
        path.closePath()
        streets.set('fork',{width:line.width,layer:line.layer,path,kerbs})
      }
      continue
    }
    const width = Math.round(line.width*4)/4
    const key = width+'/'+line.layer
    let band = streets.get(key)
    if (!band) {
      band = {width,layer:line.layer,path:new Path2D()}
      streets.set(key,band)
    }
    const p = line.points
    band.path.moveTo(p[0],p[1])
    for (let i=2; i<p.length; i+=2) band.path.lineTo(p[i],p[i+1])
  }
  const roads = [...streets.values()].sort((a,b)=>a.layer-b.layer || a.width-b.width)
  return {water, park, low, tower, roads, trail, apron, chart}
}

function vehicle(g: CanvasRenderingContext2D, x:number, z:number, angle:number, color:string, scale:number, player:boolean) {
  g.save()
  g.translate(x,z)
  g.rotate(angle)
  const size = Math.max(player ? 6.7 : 2,scale)
  g.scale(size/scale,size/scale)
  const car = (x:number,y:number,w:number,h:number,r:number,tint:string) => {
    g.beginPath()
    g.roundRect(x,y,w,h,r)
    g.fillStyle=tint
    g.fill()
  }
  car(-1.1,-2.24,2.4,4.9,.6,'#0408128c')
  car(-1,-2.28,2,4.55,.54,color)
  car(-.83,-1.34,1.66,2.83,.45,'#142939')
  if (player) {
    car(-.73,-.69,1.46,1.66,.32,color)
    car(-.95,1.88,1.9,.20,.08,'#ff2514')
    for (const x of [-.82,.38]) car(x,-2.05,.44,.22,.08,'#fdf8d7')
    g.beginPath()
    g.moveTo(0,-3.7)
    g.lineTo(.71,-2.8)
    g.lineTo(-.71,-2.8)
    g.fillStyle='#fff'
    g.fill()
  }
  g.restore()
}

/** The driving fallback and the explorable map share this projection.
 * No second tile source or GPU buffers. Payloads are the weak cache keys. */
export class AtlasPaint {
  private terrain=new ReliefMap()
  get grade(){return this.stream.grade}
  private paths = new WeakMap<Readonly<TileData>, ReturnType<typeof pathsFor>>()

  constructor(private frame: LocalFrame, private stream: TileStream, private traffic: Traffic,
    private debug?: Pick<RoadDebug,'drawPlan'>) {}

  private plate?: { image:HTMLCanvasElement; x:number; z:number; span:number; revision:number; key:string }

  get chartVersion(){return this.stream.chart.revision}

  coastalRadar(g:CanvasRenderingContext2D,x:number,z:number,extent:number) {
    if(!this.stream.atlantic)return
    this.paintBlocks(g,{x,z,scale:.4,bearing:0},{preset:'night',finish:'alpine',boundaries:false},true,extent,true)
  }

  private paintBlocks(g:CanvasRenderingContext2D, view:ChartView, style:MapStyle, overview:boolean, extent:number, radar=false) {
    const pal = palettes[overview ? 'night' : style.preset], zoom = view.scale
    const side = this.frame.tileSize(15)
    for (const data of this.stream.activeTiles()) {
      const {x,z,scale} = this.frame.tileTransform(data.id)
      if (view.x+extent<x || view.z+extent<z || view.x-extent>x+side || view.z-extent>z+side) continue
      const chart=this.stream.atlantic?this.stream.chart.get(data.id):undefined
      let tile = this.paths.get(data)
      if (!tile||tile.chart!==chart?.plan) {
        tile = pathsFor(data,chart?.plan)
        this.paths.set(data,tile)
      }
      g.save()
      g.translate(x,z)
      g.scale(scale, scale)
      const span = side / scale
      g.beginPath()
      g.rect(0,0,span+.35/zoom,span+.35/zoom)
      g.clip()
      g.lineJoin = 'round'
      g.lineCap = 'round'
      if(radar){
        g.fillStyle='#304146'
        g.fillRect(0,0,span+1/zoom,span+1/zoom)
      }
      for (const field of ['park','water','low','tower'] as const) {
        g.fillStyle = radar?(field==='water'?'#0d263b':'#68767a'):pal[field]
        if(overview && this.grade?.relief && field==='park')g.globalAlpha=.32
        g.fill(tile[field])
        g.globalAlpha=1
        if (zoom>.47 && (field==='tower' || field==='low')) {
          g.strokeStyle = pal.stroke
          g.lineWidth = .7/zoom
          g.stroke(tile[field])
        }
      }
      if(chart&&tile.apron&&tile.trail){
        g.fillStyle=overview?'#586a72':pal.stroke
        g.fill(tile.apron)
        g.fillStyle=overview?'#70e0c6':style.preset==='day'?'#148a77':'#70dfc9'
        g.fill(tile.trail)
        if(radar){
          for(const p of chart.places){
            if(p.kind!=='park')continue
            g.beginPath()
            g.arc(p.x,p.z,3.9/zoom,0,Math.PI*2)
            g.fill()
            g.lineWidth=1.25/zoom
            g.strokeStyle='#152e37'
            g.stroke()
          }
        }
      }
      if(radar){g.restore();continue}
      let i=0
      while (i<tile.roads.length) {
        const layer = tile.roads[i].layer
        let j=i+1
        while (j<tile.roads.length && tile.roads[j].layer===layer) j++
        g.globalAlpha = layer<0 ? .55 : 1
        for (const base of [true,false]) for (let k=i;k<j;k++) {
          const {path,width,kerbs} = tile.roads[k]
          if(kerbs){
            if(base){
              g.lineWidth=Math.max(1.7/zoom,1.2)
              g.strokeStyle=pal.curb
              g.stroke(kerbs)
            }else{
              g.fillStyle=pal.road
              g.fill(path)
            }
            continue
          }
          g.lineWidth = Math.max(1.15/zoom,width) + (base ? Math.max(1.7/zoom,1.2) : 0)
          g.strokeStyle = base ? pal.curb : width>9.5 ? pal.main : pal.road
          g.stroke(path)
        }
        if (zoom>1.85) {
          g.setLineDash([2.5,3.3])
          g.lineWidth = Math.max(.14,1/zoom)
          for (let k=i;k<j;k++) {
            const {path,width,kerbs} = tile.roads[k]
            if (kerbs || width<6.25) continue
            g.strokeStyle = pal.stripe
            g.stroke(path)
          }
          g.setLineDash([])
        }
        i=j
      }
      g.restore()
    }

  }

  private coastLabels(g:CanvasRenderingContext2D,view:ChartView){
    const occupied:{x:number;z:number;r:number}[]=[]
    const zoom=view.scale
    g.save()
    g.font=`600 ${Math.max(11,Math.min(14,zoom*7))}px system-ui,sans-serif`
    g.textAlign='center'
    g.lineJoin='round'
    for(const tile of this.stream.activeTiles()){
      const {x,z,scale}=this.frame.tileTransform(tile.id)
      for(const pin of this.stream.chart.get(tile.id)?.places??[]){
        const trail=pin.kind==='park',span=pin.kind==='culture'
        if(!trail && !span && zoom<.45)continue
        const title=pin.name
        const a=x+pin.x*scale,b=z+pin.z*scale
        const r=g.measureText(title).width*.5+7
        const dx=a*zoom,dz=b*zoom
        if(occupied.some(p=>Math.abs(dx-p.x)<p.r+r&&Math.abs(dz-p.z)<34))continue
        occupied.push({x:dx,z:dz,r})
        g.save()
        g.translate(a,b)
        g.rotate(-view.bearing)
        g.scale(1/zoom,1/zoom)
        g.fillStyle=span?'#b3dcff':trail?'#83f6d9':'#e2e8ef'
        g.lineWidth=3
        g.strokeStyle='#091624'
        g.beginPath()
        g.arc(0,0,3,0,Math.PI*2)
        g.stroke()
        g.fill()
        g.strokeText(title,0,-10)
        g.fillText(title,0,-10)
        g.restore()
      }
    }
    g.restore()
  }

  // Rasterise a north-up street patch just once, keeping room for the next
  // bend. Only the car and local traffic need drawing between patch changes.
  private background(g:CanvasRenderingContext2D, view:ChartView, style:MapStyle, radius:number, revision:number) {
    const {x,z} = view
    let p = this.plate
    const key = style.preset + '/' + this.chartVersion
    if (!p || p.revision!==revision || key!==p.key || p.span>radius*5 ||
        Math.max(Math.abs(p.x-x),Math.abs(p.z-z))+radius>p.span*.5-1) {
      const image = p?.image ?? document.createElement('canvas')
      const span = Math.max(140,Math.ceil(radius*2.7))
      const width = Math.min(2048,Math.max(1024,Math.ceil(span*view.scale*1.4)))
      if (image.width!==width) image.width=image.height=width
      p = this.plate = {image,span,x,z,revision,key}
      const layer = image.getContext('2d')!
      const scale = width/span
      layer.setTransform(scale,0,0,scale,width*.5-x*scale,width*.5-z*scale)
      layer.fillStyle = palettes[style.preset].base
      layer.fillRect(x-span*.5,z-span*.5,span,span)
      this.paintBlocks(layer,{x,z,bearing:0,scale},style,false,span*.5)
    }
    g.drawImage(p.image,p.x-p.span*.5,p.z-p.span*.5,p.span,p.span)
  }

  draw(canvas: HTMLCanvasElement, view: ChartView, player: Driver, style: MapStyle, overview: boolean, revision = 0, guide?:Guide) {
    const w = canvas.clientWidth, h = canvas.clientHeight
    if (!w || !h) return
    const ratio = Math.min(window.devicePixelRatio||1,2,Math.sqrt(2_500_000/(w*h)))
    if (canvas.width !== Math.round(w*ratio)) canvas.width = Math.round(w*ratio)
    if (canvas.height !== Math.round(h*ratio)) canvas.height = Math.round(h*ratio)
    const g = canvas.getContext('2d')!
    const pal = palettes[overview ? 'night' : style.preset]
    const zoom = view.scale
    g.setTransform(ratio,0,0,ratio,0,0)
    g.fillStyle = pal.base
    g.fillRect(0,0,w,h)
    g.save()
    g.translate(w*.5,h*.5)
    g.rotate(-view.bearing)
    g.scale(zoom,zoom)
    g.translate(-view.x,-view.z)
    const extent = Math.hypot(w,h)*.5/zoom
    if(overview && this.grade?.relief)this.terrain.draw(g,this.grade)
    if (overview) this.paintBlocks(g,view,style,true,extent)
    else this.background(g,view,style,extent,revision)
    if(overview&&this.stream.atlantic)this.coastLabels(g,view)
    if (guide) drawGuidance(g,guide,zoom)
    if (!overview && style.boundaries) this.debug?.drawPlan(g,zoom)
    if (overview) {
      g.lineWidth = 1/zoom
      g.strokeStyle = '#b5e4ff0c'
      const interval = zoom<.45 ? 250 : 100
      g.beginPath()
      for (let x=Math.floor((view.x-extent)/interval)*interval;x<view.x+extent;x+=interval) {
        g.moveTo(x,view.z-extent); g.lineTo(x,view.z+extent)
      }
      for (let z=Math.floor((view.z-extent)/interval)*interval;z<view.z+extent;z+=interval) {
        g.moveTo(view.x-extent,z); g.lineTo(view.x+extent,z)
      }
      g.stroke()
    } else {
      this.traffic.visitDrivers((x,z,yaw,alpha) => {
        if ((x-view.x)**2+(z-view.z)**2 > (extent+4)**2) return
        g.globalAlpha = alpha
        vehicle(g,x,z,yaw,pal.cars,zoom,false)
      })
      g.globalAlpha = 1
      if (style.preset !== 'day') {
        g.save()
        g.translate(player.x,player.z)
        g.rotate(player.heading)
        const cast = g.createLinearGradient(0,-2,0,-21)
        cast.addColorStop(0,pal.band+'85')
        cast.addColorStop(1,pal.band+'00')
        g.beginPath()
        g.moveTo(-1,-2); g.lineTo(-8,-22); g.lineTo(8,-22); g.lineTo(1,-2)
        g.fillStyle=cast
        g.fill()
        g.restore()
      }
      vehicle(g,player.x,player.z,player.heading,finishes[style.finish],zoom,true)
    }
    g.restore()
  }

  clear() {
    this.terrain.clear()
    this.paths = new WeakMap()
    if (this.plate) this.plate.image.width = this.plate.image.height = 0
    this.plate = undefined
  }
}
