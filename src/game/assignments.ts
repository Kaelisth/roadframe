import { PerspectiveCamera,Vector3 } from 'three'
import { type LightingPreset,type WeatherKind } from '../visuals/atmosphere'
import { departureByName } from '../core/cities'
import { LocalFrame } from '../core/geo'
import type { PhotoLens } from '../core/photo'
import { landmarkSites } from '../map/landmarkFootprints'
import { sights } from '../map/sights'
import { monuments } from '../map/avenues'

export type Composition='portrait'|'landscape'|'wide'|'telephoto'
export type Task={
  id:string; start:string; title:string; subject:string; light:LightingPreset
  style:Composition; radius:number; x:number; y:number; z:number
}

function shot(id:string,title:string,subject:string,light:LightingPreset,style:Composition,radius:number,
    height:number,x=0,z=0,start=id):Task {
  const place=departureByName(start)!
  const chart=new LocalFrame(place.lon,place.lat)
  const item=id==='fuji'?{lat:35.3606,lon:138.7274}:id==='san-francisco'||id==='new-york'?undefined:
    [...landmarkSites,...sights].find(s=>s.id===id)
  const centre=item?chart.toLocal(item.lon,item.lat):{x:0,z:0}
  return {id,start,title,subject,light,style,radius,x:centre.x+x,y:height,z:centre.z+z}
}

// X and Z are local survey metres; Y uses each elevation field's datum.
// The Golden Gate and Brooklyn pins are on the nearer of the two towers.
export const assignments=[
  shot('tokyo','Electric Shibuya','Shibuya 109','night','portrait',184,32,-1,-9),
  shot('san-francisco','Over the crest','California Street','day','telephoto',89,54,110,-18,'nob-hill'),
  shot('new-york','Midnight ball','One Times Square','night','wide',142,94,...monuments.ball),
  shot('paris','Afterglow','Arc de Triomphe','dusk','portrait',196,27,3,2),
  shot('gate','Suspended in gold','Golden Gate south tower','dusk','wide',182,108,59,637.27),
  shot('brooklyn','Gothic skyline','Brooklyn tower','day','portrait',111,69,167.85,176.16),
  shot('eiffel','City of lights','Eiffel Tower','night','landscape',214,156),
  shot('tokyo-tower','Vermilion','Tokyo Tower','dusk','wide',193,179),
  shot('fuji','Above the lake','Mount Fuji','day','telephoto',1230,2920),
  shot('bixby','The concrete arch','Bixby Creek Bridge','dusk','landscape',238,81,178,157),
  shot('iroha','First descent','Maple bend','day','portrait',74,179,38,-22),
  shot('furka','The glacier bend','Hôtel Belvédère','day','portrait',126,47,26,39,'belvedere'),
  shot('monaco','Pole position','Harbour starting grid','day','wide',113,7.85,-6,-69),
  shot('atlantic','Into the afterglow','Storseisund Bridge','dusk','telephoto',445,28.65,-298.32,121.01),
  shot('monument','Moonlit highway','Mesa skyline','night','landscape',2270,408,-8340,6880),
] as const

export const compositions:Record<Composition,string>={
  portrait:'Frame the car in the lower half',
  landscape:'Hide the car',
  wide:'Widen the lens to 65° or more',
  telephoto:'Zoom in to 32° or less',
}

const degrees=180/Math.PI
const wrap=(r:number)=>Math.atan2(Math.sin(r),Math.cos(r))*degrees
export type Evaluation={
  task:Task; stars:number; lit:boolean; styled:boolean; framed:boolean; range:number
  x:number; y:number; pan:number; tilt:number; near:boolean; hidden:boolean; sharp:boolean
}

/** Evaluate live projection and range, not pixels or inferred content.
 * Use a separate camera so moving guide marks never change the printed view.
 * Its origin follows the named departure, independently of the floating
 * rendering origin. The subject can be well beyond the urban far plane. */
export class Viewfinder {
  private readonly camera=new PerspectiveCamera(50,1,.12,45000)
  private readonly driver=new Vector3()
  private readonly subject=new Vector3()
  private readonly delta=new Vector3()
  private readonly gaze=new Vector3()
  private chart?:LocalFrame
  private current?:Task
  inspect(id:string,lon:number,lat:number,altitude:number,light:LightingPreset,weather:WeatherKind,
      aspect:number,lens:PhotoLens):Evaluation|undefined {
    const task=assignments.find(s=>s.id===id)
    if(!task || !Number.isFinite(aspect) || aspect<=0)return
    if(this.current!==task){
      const place=departureByName(task.start)!
      this.chart=new LocalFrame(place.lon,place.lat)
      this.current=task
    }
    const {x,z}=this.chart!.toLocal(lon,lat)
    const range=Math.hypot(x,z)
    const near=range<=task.radius
    const {driver,camera,subject,delta,gaze}=this
    driver.set(x,altitude,z)
    camera.aspect=aspect
    camera.updateProjectionMatrix()
    lens.compose(camera,driver)
    subject.set(task.x,task.y,task.z)
    delta.copy(subject).sub(camera.position).normalize()
    camera.getWorldDirection(gaze)
    const pan=wrap(Math.atan2(delta.x,-delta.z)-Math.atan2(gaze.x,-gaze.z))
    const tilt=(Math.asin(delta.y)-Math.asin(gaze.y))*degrees
    const front=delta.dot(gaze)>.05
    subject.project(camera)
    driver.y+=.76
    driver.project(camera)
    const lit=task.light===light
    const hidden=weather==='fog' && Math.hypot(x-task.x,z-task.z)>145
    const sharp=lens.aperture<=50||!lens.showCar
    const framed=near && front && !hidden && sharp &&
      Math.abs(subject.x)<=.70 && subject.y<.778 && subject.y>=-.23
    const styled=task.style==='landscape'?!lens.showCar:
      task.style==='telephoto'?lens.fov<=32:
      task.style==='wide'?lens.fov>=65:
      lens.showCar && Math.abs(driver.x)<.683 && driver.y<-.015 && driver.y>-.767 && driver.z<1
    return {task,range,near,framed,lit,styled,stars:framed?1+Number(lit)+Number(styled):0,
      pan,tilt,hidden,sharp,x:front?(1+subject.x)/2:pan>=0?2:-1,y:front?(1-subject.y)/2:.5}
  }
}
