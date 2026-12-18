import { BoxGeometry, CylinderGeometry, SphereGeometry } from 'three'
import { Panels, type Point } from './panels'
import { interior } from './interior'
import { aerokit } from './aero'
import { forged } from './forged'
import type { Rim } from './options'
import {singleSeater,turbine} from './singleSeater'
import {rally,gravelWheel} from './rally'
import { spyder } from './spyder'
import { scimitar, veloce } from './veloce'
import { heritage,periodRim } from './heritage'
import type { VehicleModel } from './garage'

type Section = readonly (readonly number[])[]
export const AXLES = [-1.34, 1.33] as const
export const WHEEL_RADIUS = .365
export const tailStrip = { width: 1.64, y: .773, z: 2.21 } as const
const TAU = 2 * Math.PI
const white = 0xffffff
const black = 0x090c10
const carbon = 0x1c2229
const alloy = 0x9aabb4

function interpolate(a: number, b: number, t: number) { return a + (b-a)*t }
function ease(t: number) { return t <= 0 ? 0 : t >= 1 ? 1 : t*t*(3-2*t) }

/** Spaced section samples with continuous first derivative. */
function loft(rows: Section, z: number, col: number) {
  let i = 0
  while (i < rows.length-2 && rows[i+1][0] < z) i++
  const a = rows[Math.max(0,i-1)], b = rows[i], c = rows[i+1], d = rows[Math.min(i+2,rows.length-1)]
  const length = c[0]-b[0], t = Math.min(1,Math.max(0,(z-b[0])/length))
  const m0 = length * (c[col]-a[col])/(c[0]-a[0])
  const m1 = length * (d[col]-b[col])/(d[0]-b[0])
  return interpolate(b[col],c[col],ease(t)) + t*(1-t)*((1-t)*m0-t*m1)
}

// Longitudinal station, half breadth, crown of deck, outside fender height.
const body = [
  [-2.23,.819,.510,.494], [-2.09,.94,.57,.612], [-1.89,.96,.637,.757],
  [-1.55,.987,.710,.86], [-1.31,.99,.75,.89], [-1.08,.966,.783,.871],
  [-.79,.931,.808,.84], [-.39,.909,.822,.815], [.25,.919,.833,.831],
  [.74,.977,.849,.902], [1.17,1.014,.865,.968], [1.42,1.02,.872,.98],
  [1.78,1.004,.885,.928], [2.01,.967,.912,.902], [2.205,.916,.929,.87],
]
const cabin = [
  [-1.19,.764,.748,.739], [-.93,.782,.865,.839], [-.54,.728,1.096,1.047],
  [-.21,.660,1.246,1.181], [.13,.629,1.301,1.241], [.42,.622,1.305,1.243],
  [.64,.625,1.282,1.213], [1.02,.687,1.177,1.103], [1.43,.769,1.009,.949],
  [1.76,.818,.875,.861],
]

const halfWidth = (z: number) => loft(body,z,1)
function deck(z: number, u: number) {
  const y = loft(body,z,2)
  const wing = Math.exp(-((Math.abs(u)-.796)**2)/.028)
  return y + (loft(body,z,3)-y)*wing - .018*u*u
}
function rearEdge(x: number) { return 2.205 - .138 * (Math.abs(x)/.916)**3.6 }
function frontEdge(x: number) { return -2.23 + .157 * (Math.abs(x)/.82)**2.8 }
function swept(z: number, x: number) {
  return z + (rearEdge(x)-2.205)*ease((z-1.8)/.405) + (frontEdge(x)+2.23)*ease((-z-1.78)/.45)
}

function lowerEdge(z: number) {
  const gap = Math.min(...AXLES.map(a => Math.abs(a-z)))
  if (gap < .402) return WHEEL_RADIUS + Math.sqrt(.402**2-gap*gap)
  return .165 + .20*(1-ease((gap-.402)/.029))
}

function sideSkin(z: number, t: number, side: number): Point {
  const width = halfWidth(z), bottom = lowerEdge(z)
  const top = deck(z,.81)
  const scallop = Math.exp(-((z-.45)**2)/.48)
  const cross = [
    [0,.81,top], [.10,.901,top-.014], [.20,.973,top-.053],
    [.29,.997,top-.089], [.36,1,top-.105],
    [.56,.993-.018*scallop,interpolate(top-.105,bottom,.32)],
    [.79,.972-.052*scallop,interpolate(top-.105,bottom,.79)],
    [.92,.973,interpolate(top-.105,bottom,.944)], [1,.947,bottom],
  ]
  const x = side * width * loft(cross,t,1)
  return [x,loft(cross,t,2),swept(z,x)]
}

function deckPanels(paint: Panels, trim: Panels) {
  const stations: number[] = [-2.23,-2.21,-2.15,-2.07,-2,-1.91]
  for (const axle of AXLES) {
    stations.push(axle-.49,axle-.431,axle-.411)
    for (let i = 0; i <= 26; i++) stations.push(axle-.40199*Math.cos(Math.PI*i/26))
    stations.push(axle+.411,axle+.431,axle+.49)
  }
  stations.push(-.79,-.68,-.53,-.36,-.12,.10,.36,.48,.59,.74,1.88,1.97,2.07,2.154,2.205)
  // The two arch runs and the door samples interleave. A reversed station
  // would fold the bonnet and door surfaces back through the wheel wells.
  stations.sort((a,b) => a-b)
  const n = stations.length-1
  const at = (u: number) => stations[Math.round(u*n)]
  paint.grid(n,24,(t,v) => {
    const z = at(t), u = (2*v-1)*.81, x = u*halfWidth(z)
    const tub=ease((z+.92)/.27)*ease((1.2-z)/.41)*ease((.81-Math.abs(u))/.113)
    return [x,deck(z,u)-.45*tub,swept(z,x)]
  })
  for (const side of [-1,1]) {
    paint.grid(n,15,(t,v) => sideSkin(at(t), v, side), white, side<0)
    trim.grid(n,1,(t,v) => {
      const [x,y,z] = sideSkin(at(t),1,side)
      return [x-side*v*.134,y-.04*v,z]
    },black)
    for (const axle of AXLES) {
      const arch = (radius: number) => Array.from({length: 23},(_,i): Point => {
        const angle = i*Math.PI/22
        const z = axle-radius*Math.cos(angle)
        return [side*(halfWidth(z)*.969+.008),WHEEL_RADIUS+Math.sin(angle)*radius,z]
      })
      paint.line(arch(.412),.016,0xe3e4e4)
      trim.line(arch(.392),.016,black)
    }
    trim.box(.913*side,.161,-.01,.12,.076,1.84,carbon,.025)
    paint.line([[side*.948,.207,-.885],[side*.947,.188,-.40],[side*.948,.202,.35],[side*.985,.291,.89]],.019)
    trim.line([-.89,-.46,0,.43,.85,1.24,1.68].map(z => {
      const [x,y,sz] = sideSkin(z,.33,side)
      return [x+side*.006,y,sz]
    }),.0045,0x51271b)
    trim.bar([side*.945,.716,.388],[side*.964,.724,.55],.025,.019,black)
    // Narrow shut lines follow the compound door skin into the rocker.
    const seam = (z:number,v:number):Point => {
      const [x,y,sz]=sideSkin(z,v,side)
      return [x+side*.0045,y,sz]
    }
    trim.line([seam(-.807,.235),seam(-.791,.42),seam(-.757,.64),seam(-.69,.83),seam(-.604,.90),
      seam(-.412,.915),seam(-.22,.915),seam(.09,.907),seam(.256,.892),seam(.329,.826)],.0037,0x342724)
    trim.line([seam(.586,.29),seam(.587,.40),seam(.567,.519)],.0038,0x342724)
    // Mirrors and satin door-glass divider.
    trim.bar([side*.848,.872,-.561],[side*1.015,.973,-.609],.032,.034,carbon)
    paint.add(new SphereGeometry(1,16,8).scale(.112,.053,.087).translate(1.006*side,.981,-.623))
    trim.add(new SphereGeometry(1,12,6).scale(.106,.043,.023).translate(1.006*side,.981,-.566),0x455863)
    // The side intake is recessed between the sill and the rear wheel.
    trim.grid(8,3,(u,v) => {
      const z = .33 + u*.515 + v*(1-u)*.29, y = .34 + .29*v + .02*u
      return [side*(halfWidth(z)*.988+.009), y, z-.036*v]
    },black)
    for (const level of [.38,.438,.493,.548]) {
      const z = .44+.72*(level-.38)
      trim.bar([side*(halfWidth(z)*.988+.016),level,z],[side*.995,level+.017,.813],.009,.011,0x323c49)
    }
    paint.line([[side*.945,.322,.30],[side*.971,.34,.66],[side*.987,.49,.843],[side*.984,.664,.865]],.015)
    trim.line([-.75,-.35,.15,.465,.594].map(z => {
      const [x,y,sz] = sideSkin(z,.25,side)
      return [x+side*.004,y,sz]
    }),.003,0x5a372b)
  }
  trim.box(0,.182,0,1.62,.074,3.98,black)
}

function greenHouse(paint: Panels, glass: Panels, trim: Panels) {
  function roof(z: number, u: number): Point {
    const f = 1-Math.sqrt(Math.max(0,1-u*u*.88))
    return [loft(cabin,z,1)*u,interpolate(loft(cabin,z,2),loft(cabin,z,3),f*1.547),z]
  }
  for (const [a,b] of [[-1.19,-.16],[.57,1.76]]) {
    glass.grid(16,24,(t,v) => roof(interpolate(a,b,t),2*v-1),0x8697a7)
    for (const z of [a,b]) trim.line(Array.from({length:15},(_,i)=>roof(z,i/7-1)),.012,black)
  }
  paint.grid(12,22,(t,v)=>roof(interpolate(-.16,.57,t),2*v-1))
  for (const side of [-1,1]) {
    function flank(z: number,t: number): Point {
      const p = roof(z,side)
      return [interpolate(p[0],side*(.838+.021*z),t)+side*.021*Math.sin(t*Math.PI),
        interpolate(p[1],.813+.032*z,t),z]
    }
    glass.grid(20,6,(t,v)=>flank(interpolate(-.99,1.37-.58*v,t),v),0x667e92,side<0)
    paint.grid(10,6,(t,v)=>flank(interpolate(1.36-.585*v,1.755-.16*v,t),v),white,side<0)
    const rail = Array.from({length:23},(_,i)=>roof(-1.07+i*.126,side))
    paint.line(rail,.028)
    trim.line(rail.slice(1,19).map(([x,y,z])=>[x+side*.006,y-.019,z]),.009,black)
    trim.bar(flank(.33,.05),flank(.37,.95),.027,.055,black)
    paint.line([roof(.59,side),flank(.92,.24),flank(1.23,.54),flank(1.5,.93)],.036)
    for (const t of [.50,.64]) {
      trim.line(Array.from({length:14},(_,i) => {
        const [x,y,z] = roof(1.7+i*.031,side*t)
        const u = x/halfWidth(z)
        return [x,deck(z,u)+.005,swept(z,x)]
      }),.006,black)
    }
  }
}

function tail(paint: Panels, trim: Panels, metal: Panels, lights: Panels) {
  function fascia(x: number, y: number, raised = 0): Point {
    return [x,y,rearEdge(x)+raised - .067*ease((.46-y)/.24)]
  }
  const lift = (x: number) => .048*(Math.abs(x)/.92)**3
  const strip = (panel: Panels, width: number, y: number, h: number, bias: number, color: number) => {
    panel.grid(36,2,(u,v) => {
      const x = width*(u*2-1)
      return fascia(x,y+h*(v-.5)+lift(x),bias)
    },color)
  }
  // Paint rolls over the rear quarters into the lamp recess.
  paint.grid(36,13,(u,v) => {
    const x = (2*u-1)*.916*(.947+.052*Math.sin(v*Math.PI*.88))
    const ymax = Math.min(.933,deck(2.205,x/.916)) - .064*ease((Math.abs(x)-.74)/.16)
    return fascia(x,interpolate(.205,ymax,v),-.001)
  })
  strip(trim,.895,.749,.179,.007,black)
  strip(trim,.855,.761,.093,.013,0x540d19)
  strip(lights,.836,.772,.016,.022,white)
  strip(metal,.845,.684,.008,.013,0x6c7478)
  // Segmented LED blades recede around the corners of the deck.
  for (const side of [-1,1]) {
    for (let i=0;i<15;i++) {
      const p = .36+i*.031
      const h = .014+.038*ease(i/9)
      lights.grid(1,1,(u,v) => {
        const x = side*(p+u*.023+v*.015)
        return fascia(x,.751+(v-.68)*h+lift(x),.0225)
      },0xff9b91)
    }
    trim.line([[side*.86,.808,2.103],[side*.919,.805,2.048],[side*.954,.801,1.999]],.039,black)
    lights.line([[side*.82,.806,2.128],[side*.923,.816,2.06],[side*.957,.81,1.998]],.010)
    // Slatted extraction vents flank the plate.
    trim.grid(8,2,(u,v) => fascia(side*(.455+u*.379+.041*v),.403+.188*v+.044*u,.012),black)
    for (let i=0;i<4;i++) {
      const y = .427+i*.043
      trim.line([fascia(side*(.47+i*.01),y,.018),fascia(side*.661,y+.022,.021),fascia(side*(.85+i*.01),y+.065,.017)],.01,0x374049)
    }
    for (const offset of [-.071,.071]) {
      const x = side*(.641+offset), z = rearEdge(x)
      for (const [r,d,tint] of [[.073,.103,alloy],[.061,.108,0x08090d]]) {
        metal.add(new CylinderGeometry(r,r,d,18).rotateX(Math.PI/2).translate(x,.298,z+.014),tint)
      }
    }
    for (const x of [.17,.308,.434]) {
      trim.add(new BoxGeometry(.025,.133,.275).rotateX(-.19).translate(side*x,.168,2.106),0x222831)
    }
    paint.line([fascia(side*.239,.54,.009),fascia(side*.31,.601,.007),fascia(side*.58,.626,.008),fascia(side*.869,.677,.003)],.011)
  }
  // Ducktail lip and the dark undercut beneath its leading edge.
  for (const [panel,y,d,color] of [[trim,.924,.056,carbon],[paint,.94,.046,white]] as const) {
    panel.grid(32,4,(u,v) => {
      const x = (2*u-1)*.909
      return [x,y-.034*(x*x)+v*.026,rearEdge(x)-.057+d*v+.031]
    },color)
  }
  strip(trim,.887,.279,.165,.012,carbon)
  strip(trim,.873,.192,.084,.016,black)
  trim.box(0,.492,2.208,.604,.225,.044,carbon,.022)
  metal.box(0,.496,2.233,.479,.124,.017,0xdde2eb,.007)
  // Inlaid badge and a raised geometric monogram on the registration plate.
  for (let i=0;i<3;i++) {
    const x = (i-1)*.039
    metal.bar([x-.013,.696,2.235],[x+.013,.738,2.235],.015,.008,0xe1ddd4)
  }
  const glyphs = ['111101111110101','111100110100100','000000111000000','111001111100111','011101101101010','111001111100111','111100111101111']
  for (const [i,glyph] of glyphs.entries()) {
    for (let j=0;j<glyph.length;j++) if (glyph[j] === '1') {
      trim.box((i-3)*.055+(j%3-1)*.012,.496+(2-Math.floor(j/3))*.014,2.244,.0123,.014,.003,black)
    }
  }
}

function nose(paint: Panels, trim: Panels, metal: Panels, lamps: Panels) {
  paint.grid(26,6,(u,v) => {
    const x = (u*2-1)*.816
    return [x,interpolate(.177,deck(-2.23,x/.82),v),frontEdge(x)]
  },white,true)
  trim.box(0,.318,-2.215,.88,.177,.079,black,.035)
  trim.grid(32,3,(u,v) => {
    const x = 1.733*u-.866
    return [x,.15+v*.014+.034*x*x,frontEdge(x)-.052+v*.135]
  },carbon)
  for (let i=-1;i<=1;i++) {
    const x = i*.028
    metal.bar([x-.008,.451,-2.232],[x+.008,.481,-2.232],.011,.006,0xe8e6da)
  }
  for (let i=0;i<4;i++) trim.box(0,.26+i*.038,-2.256,.78,.011,.015,0x333941)
  for (const side of [-1,1]) {
    trim.box(side*.638,.326,-2.135,.344,.182,.102,black,.048)
    for (let i=0;i<3;i++) {
      const x=.527+i*.089
      trim.bar([side*x,.254,-2.192],[side*(x+.018),.397,-2.191],.019,.018,0x3e454f)
    }
    // Swept lamp cups blend into the wing, with three projector elements
    // under the running-light blade. The housings follow the bumper curve.
    const bezel = [
      [0,.367,.49,-2.214],[.41,.64,.532,-2.165],[.75,.835,.562,-2.061],[1,.917,.638,-1.889],
    ]
    const lens=(u:number,v:number,d=0):Point=>{
      const lift=.069*(.21+.79*Math.sin(Math.PI*u)**.47)
      return [side*(loft(bezel,u,1)+d*.9*u*u),loft(bezel,u,2)+lift*v,loft(bezel,u,3)-d+.014*v*v]
    }
    const outer = Array.from({length:20},(_,i)=>i/19)
    trim.grid(22,5,(u,v)=>lens(u,v*2-1,.027),0x0e151c)
    paint.grid(22,3,(u,v)=>{
      const [x,y,z]=lens(u,1,.020)
      const top=deck(z+.25,x/halfWidth(z+.25))
      return [x,interpolate(y,top-.045,v),z+.25*v]
    })
    trim.line(outer.map(u=>lens(u,.88,.028)),.008,carbon)
    lamps.line(outer.map(u=>lens(u,.56,.035)),.0115)
    for (let i=0;i<3;i++) {
      const u = .142+i*.154
      const [x,y,z]=lens(u,-.26,.033)
      metal.add(new CylinderGeometry(.031,.031,.017,10).rotateX(Math.PI/2).translate(x,y,z),0x728598)
      lamps.line([lens(u-.033,-.28,.048),lens(u+.033,-.28,.048)],.012)
    }
    trim.line(Array.from({length:13},(_,i):Point=>{
      const u=i/12, z=-2.13+.974*u, x=side*(.325+.316*u)
      return [x,deck(z,x/halfWidth(z))+.003,swept(z,x)]
    }),.0038,0x4c3031)
    for (let i=0;i<4;i++) {
      const z = -1.62+i*.061, x = side*.48
      trim.box(x,deck(z,x/halfWidth(z))+.006,z,.226,.009,.027,0x11151a)
    }
    metal.line([[side*.04,.137,-2.26],[side*.57,.139,-2.218],[side*.847,.167,-2.138]],.019,0x394856)
  }
}

export function makeBodywork(model:VehicleModel='gt',side:1|-1=1,cabin=true) {
  const paint = new Panels(), glass = new Panels(), trim = new Panels(), metal = new Panels()
  const head = new Panels(), rear = new Panels()
  if (model==='f6')singleSeater(paint,glass,trim,metal,head,rear,cabin)
  else if (model==='vx') veloce(paint,glass,trim,metal,head,rear)
  else if (model==='spyder') spyder(paint,glass,trim,metal,head,rear)
  else if(model==='r4')rally(paint,glass,trim,metal,head,rear)
  else if(model==='s72') heritage(paint,glass,trim,metal,head,rear)
  else {
    deckPanels(paint,trim)
    greenHouse(paint,glass,trim)
    tail(paint,trim,metal,rear)
    nose(paint,trim,metal,head)
    if (model==='apex') aerokit(paint,trim,metal,rear,(x,z)=>deck(z,x/halfWidth(z)))
  }
  if(model==='gt'||model==='apex'||model==='vx'||model==='spyder') {
    // Wheel houses are open only on the outboard side. An inner tub and
    // vertical returns mask the far floor under steering lock and at axle level.
    const r=model==='spyder'?.412:model==='vx'?.409:.4
    trim.box(0,.156,0,1.288,.036,3.865,black)
    for(const axle of AXLES)for(const side of [-1,1]){
      trim.box(.635*side,.33,axle,.084,.379,1.021,black)
      const shape=(u:number,x:number):Point=>[x*side,.365+r*Math.sin(u*Math.PI),axle-r*Math.cos(u*Math.PI)]
      trim.grid(26,1,(u,v)=>{
        const [x,y,z]=shape(u,.618)
        return [x,interpolate(.146,y,v),z]
      },black)
      trim.grid(26,1,(u,v)=>shape(u,.616+.217*v),black)
      for(const end of [-1,1])trim.grid(1,1,(u,v)=>[side*(.611+u*.326),.144+.237*v,axle+end*r],black)
    }
  }
  if(cabin&&model!=='f6')interior(trim,metal,model,side)
  return { paint: paint.finish(), glass: glass.finish(), trim: trim.finish(), metal: metal.finish(),
    head: head.finish(), rear: rear.finish() }
}

export function wheelGeometry(model:VehicleModel='gt',rim:Rim='stock') {
  const wheel = new Panels()
  const point = (axial: number, r: number, a: number): Point => [axial,r*Math.cos(a),r*Math.sin(a)]
  const profile = model==='f6'?[
    [-.136,.231],[-.145,.277],[-.141,.322],[-.132,.347],[-.116,.361],[-.087,.365],
    [.087,.365],[.116,.361],[.132,.347],[.141,.322],[.145,.277],[.136,.231],
  ]:[[-.135,.231],[-.137,.28],[-.13,.338],[-.11,WHEEL_RADIUS],[-.056,WHEEL_RADIUS],
    [-.05,.352],[-.044,WHEEL_RADIUS],[.044,WHEEL_RADIUS],[.05,.352],[.056,WHEEL_RADIUS],
    [.11,WHEEL_RADIUS],[.13,.338],[.137,.28],[.135,.231]]
  for (let i=1;i<profile.length;i++) {
    const [x,r] = profile[i-1], [end,outer] = profile[i]
    wheel.grid(48,1,(u,v) => point(interpolate(x,end,v),interpolate(r,outer,v),u*TAU),
      i===1 || i===profile.length-1 ? 0x333941 : i%2 ? 0x191d22 : 0x15181b)
  }
  for (const side of [-1,1]) {
    for (const [x,r,tint] of [[.095,.233,0x606971],[.103,.217,0x373e44],[.118,.085,0x262b30],[.14,.046,alloy]]) {
      if(rim!=='stock' && r<.05)continue
      wheel.add(new CylinderGeometry(r,r,.024,r>.1?36:20).rotateZ(Math.PI/2).translate(side*x,0,0),tint)
    }
    for (const r of [.277,.322]) wheel.grid(48,1,(u,v)=>point(side*(r<.3?.139:.134),r+v*.004,u*TAU),0x34383e)
    if(rim!=='stock'){
      forged(wheel,side,rim)
      continue
    }
    if(model==='f6'){turbine(wheel,side);continue}
    if(model==='vx'){scimitar(wheel,side);continue}
    if(model==='s72')periodRim(wheel,side)
    if(model==='r4')gravelWheel(wheel,side)
    const spokes=model==='s72'||model==='r4'?0:model==='spyder'?15:model==='apex'?5:6
    for (let i=0;i<spokes;i++) {
      const a = i/spokes*TAU
      if (model==='spyder') {
        for (const dir of [-1,1]) wheel.bar(point(side*.145,.061,a),point(side*.138,.231,a+dir*.19),.008,.009,0xb4b9bd)
        wheel.bar(point(side*.143,.036,a),point(side*.146,.111,a),.014,.018,0x888d93)
      } else if (model==='apex') {
        for (const dir of [-1,1]) {
          wheel.bar(point(side*.151,.041,a),point(side*.148,.246,a+dir*.15),.036,.029,0x343e47)
          wheel.bar(point(side*.165,.075,a),point(side*.174,.232,a+dir*.13),.008,.01,0x848587)
        }
      } else {
        wheel.bar(point(side*.147,.038,a),point(side*.156,.126,a+.054),.032,.031,0x75818a)
        for (const cut of [-1,1]) {
          wheel.bar(point(side*.156,.109,a+.054),point(side*.139,.24,a+.081+.213*cut),.019,.021,0xb6c0c8)
        }
      }
    }
    for(let i=0;i<5;i++) {
      const p=point(side*.156,.037,TAU*i/5)
      wheel.add(new CylinderGeometry(.007,.009,.011,6).rotateZ(Math.PI/2).translate(...p),0x191a22)
    }
    if(model!=='s72'&&model!=='r4')wheel.grid(32,1,(u,v) => point(side*.137,.226+v*.017,TAU*u),0xc5cbd0)
  }
  return wheel.finish()
}
