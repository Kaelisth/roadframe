import type { VehicleModel } from './garage'
import type { Finish } from './coupe'

export const wraps = ['factory','plain','club','spectrum','ribbons'] as const
export const rims = ['stock','mesh','blade','fan'] as const
export const alloys = ['original','brushed','bronze','obsidian','ivory'] as const
export type Wrap=typeof wraps[number]
export type Rim=typeof rims[number]
export type Alloy=typeof alloys[number]
export const alloyColor:Record<Alloy,number>={
  original:0,brushed:0xa5afb9,bronze:0xbd8045,obsidian:0x333945,ivory:0xe0decf,
}
export interface Decoration {
  wrap: Wrap
  rim: Rim
  alloy: Alloy
}
export type Build=Decoration & { model:VehicleModel; finish:Finish }
export const original:Decoration={wrap:'factory',rim:'stock',alloy:'original'}
const storageKey='roadframe.garage.v1.'
export function selection(model:VehicleModel,storage?:Pick<Storage,'getItem'>):Decoration {
  try{
    const saved=JSON.parse((storage??localStorage).getItem(storageKey+model)??'{}')
    return {
      wrap:wraps.includes(saved.wrap)?saved.wrap:original.wrap,
      rim:rims.includes(saved.rim)?saved.rim:original.rim,
      alloy:alloys.includes(saved.alloy)?saved.alloy:original.alloy,
    }
  }catch{return {...original}}
}
export function keepSelection(build:Build,storage?:Pick<Storage,'setItem'>){
  const {model,wrap,rim,alloy}=build
  try{(storage??localStorage).setItem(storageKey+model,JSON.stringify({wrap,rim,alloy}))}
  catch{/* Private tabs can still drive the selected build. */}
}
