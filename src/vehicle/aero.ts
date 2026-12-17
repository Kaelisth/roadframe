import { BoxGeometry } from 'three'
import type { Panels, Point } from './panels'

const weave=0x20252b, satin=0x616872, stripe=0xddeb47

/** Fixed inverted airfoil with swan-neck stays and a raised Gurney lip.
 * The lower surface stays clear between the two endplates. */
export function aerokit(paint:Panels,trim:Panels,metal:Panels,lamps:Panels,hood:(x:number,z:number)=>number) {
  function wing(u:number,v:number,t:number):Point {
    const x=1.028*(2*u-1)
    return [x,1.193+.059*x*x+.049*v-.037*Math.sin(v*Math.PI)+t*.026,1.902+.271*v+.049*x*x]
  }
  for (const t of [0,1]) trim.grid(24,8,(u,v)=>wing(u,v,t),weave,t===0)
  for (const v of [0,1]) {
    trim.grid(24,1,(u,t)=>wing(u,v,t),weave)
    const lip=Array.from({length:23},(_,i)=>wing(i/22,v,1))
    trim.line(lip,.012,weave)
    if(v) {
      trim.line(lip.map(([x,y,z])=>[x,y+.015,z]),.009,0x343c4b)
      metal.line(lip.map(([x,y,z])=>[x,y+.008,z+.013]),.004,stripe)
    }
  }
  for(const s of [-1,1]) {
    const x=s*.434
    for(const dx of [-.019,.019]) {
      trim.line([[x+dx,.898,2.031],[x+dx,1.058,1.955],[x+dx,1.205,1.853],
        [x+dx,1.254,1.874],[x+dx,1.219,2.027]],.019,weave,6)
      metal.bar([x+dx,.94,1.943],[x+dx,1.134,1.894],.016,.021,satin)
    }
    trim.box(x,.941,2.031,.115,.037,.164,weave,.018)
    trim.bar([x,1.13,1.91],[x,1.224,2.044],.029,.026,weave)
    trim.add(new BoxGeometry(.017,.173,.369).rotateX(-.16).translate(1.026*s,1.277,2.063),weave)
    metal.bar([1.037*s,1.301,2.236],[1.037*s,1.275,2.052],.031,.016,stripe)
    trim.box(s*.958,.167,-.021,.107,.119,1.81,weave,.018)
    metal.bar([s*1.011,.157,-.887],[s*1.011,.157,.833],.022,.011,stripe)
    trim.bar([s*.938,.177,.651],[s*1.018,.366,.857],.063,.076,weave)
    // Front splitter and canards.
    for(let i=0;i<2;i++) {
      trim.grid(6,2,(u,v)=>[s*(.817+u*.139+.028*v),.196+i*.117+.056*u,-2.126+.23*u+.108*v],weave)
      metal.bar([s*.844,.198+i*.117,-2.124],[s*.977,.254+i*.117,-1.891],.011,.014,stripe)
    }
    for (let i=0;i<4;i++) {
      const z=-1.507+i*.072
      // The louvers sit on the sculpted fender. Evaluate the same deck
      // surface for each rib so side views never expose a floating strip.
      trim.grid(7,3,(u,v)=>{
        const x=(.632+u*.147)*s,d=z+u*.026+v*.041
        const lip=[.001,.019,.012,.001][Math.round(v*3)]
        return [x,hood(x,d)+lip,d]
      },weave,s<0)
    }
    for (const x of [.402,.543,.735]) {
      trim.add(new BoxGeometry(.026,.134,.259).rotateX(-.22).translate(x*s,.17,2.107-.1*x*x),weave)
    }
    paint.line([[s*.95,.46,1.881],[s*.987,.381,1.897],[s*.976,.224,1.848]],.027)
    metal.line([[s*.913,.189,1.963],[s*.801,.165,2.067],[s*.464,.131,2.221]],.011,stripe)
  }
  trim.box(0,.227,2.241,.229,.082,.027,weave,.009)
  for(let i=-2;i<=2;i++) lamps.box(i*.039,.226,2.261,.027,.046,.011,0xff6655)
}
