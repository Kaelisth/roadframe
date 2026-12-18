import { CoastFrame,coastItinerary,coastChart,starts } from '../map/fv64'
import { bayCity,bayPoint } from '../map/bayBridge'
import { passRoads } from '../map/scenicRoads'
import highway from '../data/atlas/approach.json'
import { RoadIndex, type RoadHit } from '../map/roadIndex'
import { ROAD_TRIPS, EXCURSIONS } from '../core/cities'
import { SPAWN,WORLD_SIZE,type LocalFrame } from '../core/geo'
import { RoadGraph,type Anchor,type Point,type Route } from './roadGraph'
import curveNames from '../data/atlas/bends.json'

export const bends=curveNames.map(([label,x,z],i)=>({
  label:String(label),x:Number(x),z:Number(z),number:i+21,
}))
export interface Checkpoint extends Point {label:string}
export type Rally={
  name:string; note:string; checks:Checkpoint[]; end:Anchor; continuation?:'us163'|'furka'|'fuji'|'bay'|'atlantic'; via?:Anchor[]
}

/** Long stages exceed the resident 3×3. Project only the missing
 * public highway lines into a temporary planning index. No geometry,
 * traffic or off-screen collision tiles are admitted into the renderer. */
export function extendStage(stage:Rally|undefined,frame:LocalFrame,current:RoadIndex,roads:RoadHit[]){
  if(!stage?.continuation)return
  const farther=new RoadIndex({onCenterlines(send){
    if(stage.continuation!=='us163'){
      // Several bridge ends can share a tile. Emit one load per tile,
      // preserving the direction, genuine vertices and layer transitions.
      for(const {tile,lines} of stage.continuation==='atlantic'?coastItinerary():passRoads(frame,stage.continuation)) {
        if(!current.hasTile(tile))send({type:'load',tile,source:'archive',lines})
      }
    }else for(const [x,y,direction,width,...points] of highway) {
      const tile={x,y,z:15}
      if(current.hasTile(tile))continue
      send({type:'load',tile,source:'archive',lines:[{
        id:'US163',roadClass:'primary',points:Float32Array.from(points,v=>v*.01),width:width*.01,
        layer:0,oneWay:direction===1?1:direction===-1?-1:0,brunnel:'',name:'US 163',access:'unspecified',
      }]})
    }
    return ()=>{}
  }},frame)
  for(const hit of farther.segments())roads.push(hit)
  farther.dispose()
}

function coastRoute(frame:LocalFrame,driver:Point):Rally|undefined {
  const origin=coastChart(frame)
  if(Math.abs(driver.x-origin.x)>3700||Math.abs(driver.z-origin.z)>1790)return
  const axis=new CoastFrame(frame)
  const here=axis.near(driver.x,driver.z)
  if(!here||here.distance>10)return
  const near=(s:number)=>Math.abs(s-here.s)<57
  const east=near(starts.vevang.s),west=near(starts.karvag.s)
  if(!east&&!west&&!near(starts.atlantic.s))return
  // The western half is also available separately from the default
  // bridge approach. The other two departures run the whole road.
  const gates:[number,string][]=[
    [470,'Hågå'],[995,'Klipabrua'],[1610,'Skerries'],[2340,'Skarvøyvågen'],
    [3020,'Hulvågbrua'],[3192,'Myrbærholmbrua'],[3690,'Storseisundbrua'],
    [4212,'Eldhusøya'],[4816,'Sea spray'],[5441,'Geitøybrua'],
    [6047,'Causeway'],[6475,'Storlauvøybrua'],[6931,'Averøy'],[7368,'Litllauvøybrua'],[7767,'Kårvåg'],
  ]
  function point(s:number,label=''){
    const {x,z}=axis.position(s)
    return {x,z,label}
  }
  const checks=east?gates:gates.reverse().filter(([s])=>west||s<here.s)
  return {
    name:east?'Seven bridges east':west?'Seven bridges west':'The Atlantic crest',
    note:east?'Cross seven bridges from Vevang to Kårvåg.':
      west?'Follow the Atlantic Road west across the skerries.':'Climb Storseisund Bridge and descend to Vevang.',
    continuation:'atlantic',checks:checks.map(([s,label])=>point(s,label)),end:point(east?8182:38),
  }
}

function bayRoute(frame:LocalFrame,driver:Point):Rally|undefined {
  const a=frame.toLocal(bayCity.lon,bayCity.lat)
  if(Math.abs(driver.x-a.x)>7040||Math.abs(driver.z-a.z)>3800)return
  const k=frame.tileSize(0)/(WORLD_SIZE*Math.cos(bayCity.lat*Math.PI/180))
  function point(u:number,label='',east=false){
    const p=bayPoint(u,east?'east':'west')
    return {x:a.x+k*p.x,z:a.z+k*p.z,label}
  }
  const near=(p:Point)=>Math.hypot(p.x-driver.x,p.z-driver.z)<41
  const whole=near(point(6120))
  const reverse=near(point(-215,'',true))
  if(!whole&&!reverse&&!near(point(2660)))return
  const west:[number,string][]=[
    [2428,'East pier'],[2040,'Bay lights'],[1722,'Channel'],[1343,'Central anchorage'],
    [963,'City view'],[630,'The truss'],[257,'West anchorage'],[0,'Rincon Hill'],
  ]
  const east:[number,string][]=[
    [3005,'Double tunnel'],[3390,'Yerba Buena'],[3730,'East span'],[3894,'White tower'],
    [4460,'The sweep'],[5070,'The viaduct'],[5640,'Tide flats'],[5910,'Oakland'],
  ]
  const labels=reverse?[...west.reverse(),...east]:whole?[...east.reverse(),...west]:west
  return {
    name:reverse?'To Oakland':whole?'Into San Francisco':'Twin suspensions',
    note:reverse?'Drive the lower deck to the island and emerge on the skyway.':
      whole?'Take the skyway, tunnel and west span to the waterfront.':'Cross both suspension spans above the bay.',
    continuation:'bay',checks:labels.map(([u,label])=>point(u,label,reverse)),end:point(reverse?6160:-395,'',reverse),
  }
}

/** The two starts share an archive, and even cross on screen at
 * Shibuya Station. Chainage comes from the routed, level-aware graph. */
function shibuyaRoute(frame:LocalFrame,driver:Point):Rally|undefined {
  const a=frame.toLocal(SPAWN.lon,SPAWN.lat)
  if(Math.abs(driver.x-a.x)>410||Math.abs(driver.z-a.z)>200)return
  const k=frame.tileSize(0)/(WORLD_SIZE*Math.cos(SPAWN.lat*Math.PI/180))
  const pt=(x:number,z:number,label='')=>({x:a.x+x*k,z:a.z+z*k,label})
  const near=(p:Point)=>Math.hypot(p.x-driver.x,p.z-driver.z)<9
  if(near(pt(362,151.08)))return {
    name:'Shibuya Express',note:'Take the upper deck west over Shibuya Station and climb past Dōgenzaka.',
    checks:[
      pt(210,176.54,'Station viaduct'),pt(88,227.59,'Rail crossing'),pt(-38,278.88,'Sakuragaoka'),
      pt(-172,332.26,'Westbound'),pt(-305,378.74,'Dōgenzaka'),pt(-433,411.94,'The split'),
      pt(-521,470.19,'West curve'),pt(-609,589.81,'Nanpeidai'),
    ],end:{...pt(-743,666.81),layer:3},
  }
  if(near(pt(178.485,-84)))return {
    name:'Meiji-dōri South',note:'Follow Meiji-dōri through the station district toward Ebisu.',
    checks:[
      pt(189.25,0,'Miyamasuzaka'),pt(212.87,62,'East plaza'),pt(252.96,158,'Under Route 3'),
      pt(340.51,248,'Shibuya Stream'),pt(444.12,348,'Riverside'),pt(564.08,471,'Higashi'),
      pt(688.8,610,'South sweep'),pt(771.24,740,'Narrow bend'),pt(818.67,968,'Ebisu approach'),
    ],end:pt(916.35,1087),
  }
}

/** Use the same chart scale as the road archive. Return small control
 * points to the route worker, never a second, unconditional racing line. */
export function stageAt(frame:LocalFrame,driver:Point) {
  if(!frame?.toLocal)return
  const bay=shibuyaRoute(frame,driver)??coastRoute(frame,driver)??bayRoute(frame,driver)
  if(bay)return bay
  for(const city of [...ROAD_TRIPS,...EXCURSIONS]) {
    const a=frame.toLocal(city.lon,city.lat)
    if(Math.hypot(a.x-driver.x,a.z-driver.z)>(city.id==='furka'?3150:1200))continue
    const k=frame.tileSize(0)/(WORLD_SIZE*Math.cos(city.lat*Math.PI/180))
    const pt=(x:number,z:number,label='')=>({x:a.x+x*k,z:a.z+z*k,label})
    const near=(p:Point,r:number)=>Math.hypot(p.x-driver.x,p.z-driver.z)<r
    if(city.id==='furka'){
      const valley=near(pt(-2063,1567),65)
      const inn=near(pt(-54,-90),19)
      if(!valley&&!inn&&!near(a,50))continue
      const ascent=[
        pt(-2260,1795,'Gletsch'),pt(-1698,1664,'The switchbacks'),pt(-1100,1402,'Route 19'),
        pt(-522,1113,'River valley'),pt(40,708,'Moraine'),pt(575,552,'Old stone'),
        pt(150,400,'The traverse'),pt(469,395,'Upper balcony'),pt(-143,18,'The notch'),
        pt(127,178,'Glacier view'),pt(-26,-30,'Hôtel Belvédère'),
      ]
      const ridge=[
        pt(149,95,'Gallery'),pt(301,140,'The hairpin'),pt(248,76,'Icefields'),
        pt(559,110,'Granite ridge'),pt(999,200,'Above the clouds'),
        pt(1423,390,'Valais'),pt(1887,485,'Furka summit'),
      ]
      return {
        name:valley?'The full ascent':'To the high pass',
        note:valley?'Climb from Gletsch to the summit past Hôtel Belvédère.':'Follow Route 19 to the crest of the Furka Pass.',
        continuation:'furka',checks:valley?[...ascent,...ridge]:inn?ridge:[pt(-15,-54,'The glacier bend'),...ridge],
        end:pt(2089,330),
      } satisfies Rally
    }
    if(city.id==='fuji'&&near(pt(417.52,1054.1),51))return {
      name:'The eastern basin',note:'Circle the inlet from the pier and return across Kawaguchi Bridge.',
      continuation:'fuji',
      via:[{...pt(807,296),layer:0},{...pt(-34,47),layer:1},pt(-512,849)],
      checks:[pt(528,966,'Ropeway'),pt(604,722,'Hillside'),pt(790,393,'Lake road'),
        pt(710,-17,'The inlet'),pt(325,26,'Ryokan row'),pt(107,-130,'North shore'),
        pt(-13,18,'Fuji view'),pt(-353,491,'South bank'),pt(-512,849,'Garden turn'),
        pt(-119,985,'Town centre'),pt(193,1014,'The promenade')],
      end:pt(417.52,1054.1),
    } satisfies Rally
    if(city.id==='brooklyn'&&near(pt(471,141),32)){
      const at=(u:number,label='')=>pt(235.34+.3881*u,-419.72+.9216*u,label)
      return {
        name:'Blue steel',note:'Take the upper deck across the East River and descend into Chinatown.',
        checks:[at(420,'The approach'),at(223,'Brooklyn tower'),at(0,'Midspan'),
          at(-223,'Manhattan tower'),at(-510,'Canal Street')],end:at(-735),
      } satisfies Rally
    }
    if(near(a,52)&&city.heading){
      const onAxis=(d:number,label='')=>pt(d*Math.sin(city.heading!),-d*Math.cos(city.heading!),label)
      // Mid-span starts on the OSM motorways may be miles from a junction.
      // Give those long unbroken links an explicit skyline-to-skyline run.
      if(city.id==='monument')return {
        name:'Valley of stone',note:'Take US 163 south. Follow the mesa skyline into the climbing bends.',
        continuation:'us163',
        checks:[pt(-459,386,'Scenic turnout'),pt(-966,812,'Valley floor'),pt(-1624,1361,'Southbound'),
          pt(-2466,2066,'Red earth'),pt(-3090,2498,'The rise'),pt(-3372,2924,'Sandstone')],
        end:pt(-3564,3193),
      } satisfies Rally
      if(city.id==='gate')return {
        name:'Golden Gate crossing',note:'Follow the northbound deck past the south tower.',
        checks:[onAxis(274,'South tower'),onAxis(615,'The strait'),onAxis(910,'Midspan')],end:onAxis(1190),
      } satisfies Rally
      if(city.id==='brooklyn')return {
        name:'East River crossing',note:'Pass both stone towers towards Manhattan.',
        checks:[onAxis(148,'Brooklyn tower'),onAxis(390,'Midspan'),onAxis(633,'Manhattan tower')],end:onAxis(706),
      } satisfies Rally
      if(city.id==='fuji')return {
        name:'Lake crossing',note:'Follow the southbound causeway towards Mount Fuji.',
        checks:[onAxis(165,'Open water'),onAxis(384,'South shore'),onAxis(710,'Lakeside')],end:onAxis(962),
      } satisfies Rally
    }
    if(city.id==='iroha'&&near(a,58)){
      return {
        name:'Iroha descent',note:'Run all 28 bends in order. Brake before the hairpins.',
        checks:bends.map(b=>pt(b.x,b.z,b.number+' · '+b.label)),end:pt(921,113),
      } satisfies Rally
    }
    if(city.id!=='bixby')continue
    if(near(pt(241.4,-852.7),62)){
      return {
        name:'Two bridges',note:'Cross Rocky Creek and Bixby Creek before the southern climb.',
        checks:[pt(137,-726,'Rocky Creek Bridge'),pt(-11,-456,'Highway 1'),pt(-35,-14,'Coast road'),
          pt(178,157,'Bixby Creek Bridge')],end:pt(261,459),
      } satisfies Rally
    }
    if(near(a,59)){
      return {
        name:'Cabrillo sprint',note:'Cross the arch and climb the southbound coast road.',
        checks:[pt(178,157,'Bixby Creek Bridge'),pt(280,529,'Clifftop'),pt(384,805,'Mile 59')],
        end:pt(334,1350),
      } satisfies Rally
    }
  }
}

/** Require every real-world control in route order, and project it onto
 * the connected asphalt. If a necessary tile hasn't arrived or the map
 * has changed, a normal local course is offered instead. */
/** Circuits are routed in order using sparse anchors, each lying *on*
 * a road rather than an intersection. Start the next search at exactly the
 * previous cut, respecting the direction and elevation of its last link. */
export function through(graph:RoadGraph,roads:readonly RoadHit[],via:Anchor[],end:Point):Route|undefined {
  const route:Route={path:[],length:0}
  for(const point of [...via,end]){
    const path=route.path
    const tail=path.at(-1),penultimate=path.at(-2)
    if(tail && penultimate)graph=new RoadGraph(roads,tail,Math.atan2(tail.x-penultimate.x,penultimate.z-tail.z),tail.key)
    const leg=graph.to(point,8)
    if(!leg || leg.path.length<2)return
    if(tail && Math.hypot(tail.x-leg.path[0].x,tail.z-leg.path[0].z)>.05)return
    for(let i=tail?1:0;i<leg.path.length;i++){
      const p=leg.path[i]
      path.push({...p,s:route.length+p.s})
    }
    route.length+=leg.length
  }
  return route
}

export function rallyRoute(graph:RoadGraph,stage:Rally,roads:readonly RoadHit[]=[]):Route|undefined {
  const route=stage.via?through(graph,roads,stage.via,stage.end):graph.to(stage.end,42)
  if(!route)return
  const controls:{s:number;label:string}[]=[]
  let last=0
  for(const target of stage.checks) {
    let at=0,best=18**2
    for(let i=1;i<route.path.length;i++) {
      const a=route.path[i-1],b=route.path[i]
      if(b.s<last+20)continue
      const u=target.x-a.x,v=target.z-a.z,dx=b.x-a.x,dz=b.z-a.z
      const t=Math.max(0,Math.min(1,(dx*u+dz*v)/Math.max(.0001,dx*dx+dz*dz)))
      const d=(u-dx*t)**2+(v-dz*t)**2
      const s=a.s+t*(b.s-a.s)
      if(d<best && s>last+18) {at=s;best=d}
    }
    if(!at||at>route.length-18)return
    controls.push({s:at,label:target.label})
    last=at
  }
  return {...route,controls}
}
