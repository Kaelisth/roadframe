import { garage } from '../vehicle/garage'
import type { HudState } from './hud'

function coordinate(n:number,plus:string,minus:string) {
  return Math.abs(n).toFixed(5)+'° '+(n>=0?plus:minus)
}

/** Always credit the map and applicable providers, even on an unbranded
 * photograph. An optional margin caption is drawn only on the local print. */
export function letterPrint(canvas:HTMLCanvasElement,state:HudState,caption:boolean,
    t:(key:string)=>string,logo:HTMLImageElement) {
  const ctx=canvas.getContext('2d',{alpha:false})!
  const w=canvas.width,h=canvas.height
  const edge=Math.round(Math.min(w,h)*.041)
  const k=Math.max(10,Math.min(18,Math.min(w,h)*.014))
  const place=t(state.city.district)
  const type=garage[state.model].name
  const nordic=state.city.id==='atlantic'&&state.mode!=='mock'
  const credits=nordic?[
    '© Kartverket · CC BY 4.0   ·   Statens vegvesen · NVDB · NLOD 1.0',
    'Overture · © OpenStreetMap contributors · Microsoft ML Buildings · ODbL',
    'Contains modified Copernicus Sentinel data 2025',
  ]:['© OpenStreetMap contributors · ODbL','OpenMapTiles · OpenFreeMap']
  if ((state.city.id==='tokyo'||state.city.id==='rainbow'||state.city.id==='shibaura') && state.mode!=='mock')
    credits.push('MLIT PLATEAU · CC BY 4.0','国土地理院 · 標高タイル・全国最新写真加工')
  if (state.city.id==='fuji'||state.city.id==='gate') credits.push('Mapzen · USGS')
  if (state.city.id==='new-york'||state.city.id==='brooklyn') credits.push('NYC Open Data · NYC OTI · NYC Parks')
  if (state.city.id==='brooklyn') credits.push('USGS 3DEP · USDA NAIP')
  if (state.city.id==='paris'||state.city.id==='eiffel') credits.push('© Ville de Paris · ODbL')
  if (state.city.id==='san-francisco') credits.push('Mapzen · USGS 3DEP · USDA NAIP','DataSF · SF Public Works · PDDL')
  if(state.city.id==='bixby')credits.push('USGS 3DEP · USDA NAIP','Contains modified Copernicus Sentinel data 2025')
  if(state.city.id==='furka')credits.push('© swisstopo')
  if(state.city.id==='monument')credits.push('USGS 3DEP · USDA NAIP')
  if(state.city.id==='fuji')credits.push('国土地理院 · 標高タイル・全国最新写真加工','Contains modified Copernicus Sentinel data 2025')
  if(state.city.id==='iroha')credits.push('国土地理院 · 標高タイル加工','Contains modified Copernicus Sentinel data 2024')
  const hybrid=state.google.status==='ready'
  const gradient=ctx.createLinearGradient(0,h,0,h-Math.max(k*(hybrid?10:5),caption?edge*4.8:0))
  gradient.addColorStop(0,caption||hybrid?'rgba(4,11,21,.77)':'rgba(4,11,21,.54)')
  gradient.addColorStop(1,'rgba(4,11,21,0)')
  ctx.fillStyle=gradient
  ctx.fillRect(0,0,w,h)
  ctx.save()
  ctx.font='500 '+k+'px Inter, sans-serif'
  ctx.textAlign='right'
  ctx.fillStyle='white'
  const lines:string[]=[]
  for(const credit of credits){
    const last=lines.length-1
    if(last<0||ctx.measureText(lines[last]+'   ·   '+credit).width>w-2*k)lines.push(credit)
    else lines[last]+='   ·   '+credit
  }
  lines.forEach((line,i)=>ctx.fillText(line,w-k,h-k*(1+1.25*(lines.length-i-1)),w-k*2))
  let baseline=h-k*(2.6+1.25*(lines.length-1))
  if (hybrid) {
    // These attributions are current at the exact frame of exposure.
    if(!logo.complete || !logo.naturalWidth) throw new Error('Waiting for imagery credits')
    const wide=k*8.8,high=wide*logo.naturalHeight/logo.naturalWidth
    ctx.drawImage(logo,k,baseline-high,wide,high)
    const lineWidth=w-wide-k*4
    const rows:string[]=[]
    let row=''
    for (const label of state.google.attribution.split(/,\s*/)) {
      const next=row?row+', '+label:label
      if (row && ctx.measureText(next).width>lineWidth) { rows.push(row);row=label }
      else row=next
    }
    rows.push(row)
    for (const text of rows.reverse()) {
      ctx.fillText(text,w-k,baseline,lineWidth)
      baseline-=k*1.32
    }
    baseline-=high
  }
  if (caption) {
    const size=Math.min(w*.053,h*.052)
    ctx.textAlign='left'
    ctx.font='italic 800 '+size*.455+'px Barlow, sans-serif'
    ctx.fillStyle='#ff833f'
    ctx.fillText('ROADFRAME',edge,baseline-size*1.83)
    ctx.font='800 '+size+'px Inter, sans-serif'
    ctx.fillStyle='#ffffff'
    ctx.fillText(place,edge,baseline-size*.62,w-2*edge)
    ctx.font='600 '+size*.314+'px Inter, sans-serif'
    const details=[type,coordinate(state.latitude,'N','S'),coordinate(state.longitude,'E','W')]
    ctx.fillText(details.join('    /    '),edge,baseline,w-2*edge)
  }
  ctx.restore()
}

export function encodePrint(photo:HTMLCanvasElement) {
  return new Promise<Blob>((resolve,reject)=>{
    photo.toBlob(data=>{
      photo.width=photo.height=1
      if(data) resolve(data)
      else reject(new Error('Could not encode photo'))
    },'image/png')
  })
}
