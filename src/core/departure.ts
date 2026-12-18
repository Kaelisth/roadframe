import { DEPARTURES,departureByName } from './cities'
import { finishes, type Finish } from '../vehicle/coupe'
import { models } from '../vehicle/garage'
import type { SourceMode } from '../map/types'
import type { Quality } from '../visuals/quality'
import type { LightingPreset, WeatherKind } from '../visuals/atmosphere'

/** Named, non-sensitive preferences only. A launch URL can never enable
 * FM, audio, location access, live weather or the optional imagery API. */
export function departure(search:string) {
  const q=new URLSearchParams(search)
  const pick=<T extends string>(key:string,values:readonly T[]):T=>
    values.find(v=>v===q.get(key))??values[0]
  const city=departureByName(q.get('city'))??DEPARTURES[0]
  const preset=pick<LightingPreset>('time',['night','dusk','day'])
  const weather=pick<WeatherKind>('weather',['clear','rain','fog'])
  const mode=pick<SourceMode>('source',['auto','atlas','mock'])
  const quality=pick<Quality>('quality',['high','fast'])
  const wet=q.get('wet')==='1' || q.get('wet')!=='0' && (weather==='rain' ||
    (!q.has('weather') && preset==='night'))
  return {city,preset,weather,mode,quality,wet,timer:q.get('timer')==='1',model:pick('car',models),
    finish:pick('paint',Object.keys(finishes) as Finish[])}
}
