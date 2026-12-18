import { bays,boards,trails,type Promenade } from '../../map/eldhusoya'
import { type Sheets,type Point } from '../harbour/fabric'
import type { Structure } from '../structure'

const steel=0x859099
const gunmetal=0x50585c
const handrail=0xb78458
const granite=0x99958d

/** Twin stringers rest on discrete, staggered V trestles. Deck nodes
 * are shared with the walk controller, including the green-roof return. */
function suspended(path:Promenade,detail:Sheets,frame:Structure){
  const n=path.nodes.length,last=path.loop?n:n-1
  const point=(i:number,lateral:number,rise:number):Point=>{
    const p=path.nodes[i%n]
    return [p.x-p.tz*lateral,p.y+rise,p.z+p.tx*lateral]
  }
  const wide=path.loop?.915:.594
  for(let i=0;i<last;i++){
    const p=path.nodes[i],q=path.nodes[(i+1)%n]
    const raised=path.loop?p.s<584.3:p.s>path.length-82.5
    const start=p.s,end=i+1===n?path.length:q.s
    const a=(side:number,dy:number)=>point(i,side,dy)
    const b=(side:number,dy:number)=>point(i+1,side,dy)
    const open=path.loop&&(start<4||start>path.length-3.5||Math.abs(start-554)<2.43)
    detail.quad(a(-wide,0),a(wide,0),b(wide,0),b(-wide,0),
      raised&&path.loop?0x8a9396:0x86817b,raised&&path.loop?16:17,0,end,wide,start,-wide)
    for(const sign of [-1,1]){
      const side=wide*sign
      const outside=side+.015*sign
      detail.quad(a(side,-.23),a(side,.014),b(side,.014),b(side,-.23),
        raised?gunmetal:granite,1,0,end,.22,start,0,.53)
      if(!raised){
        detail.quad(a(outside,-.01),a(outside,.011),b(outside,.011),b(outside,-.01),granite)
      }
      if(raised){
        detail.quad(a(side*.68,-.183),a(side*.68,-.064),b(side*.68,-.064),b(side*.68,-.183),gunmetal)
        if(i%2===0){
          const foot=a(side*.42,p.low-p.y-.344)
          const top=a(side*.776,-.11)
          frame.beam(foot,top,.103,.091,gunmetal)
          if(p.y-p.low>.73)frame.beam(foot,a(-side*.742,-.13),.056,.074,steel)
          frame.box(foot[0],p.low-.032,foot[2],.495,.51,.482,0x7f7b72)
        }
      }
      if(open)continue
      // Continuous overhang and handrail. Real cable ribbons have an
      // open silhouette in the eye, sun and reflection passes alike.
      const line=outside+.023*sign
      const cap=path.loop?1.082:1.175
      const post=a(line,0)
      frame.beam(post,a(line,cap),.043,.059,steel)
      frame.rod(a(line,cap),b(line,cap),.071,handrail)
      frame.beam(a(line,cap-.122),b(line,cap-.122),.037,.056,steel)
      frame.beam(a(line,.13),b(line,.13),.045,.08,steel)
      for(let k=1;k<7;k++){
        const y=.13+(cap-.252)*k/7
        detail.quad(a(line,y-.005),a(line,y+.005),b(line,y+.005),b(line,y-.005),steel)
      }
      if(sign===1&&i%6===1){
        frame.box(post[0],p.y+.47,post[2],.079,.092,.079,0x4e555b)
        frame.post(post[0],p.y+.526,post[2],.078,.038,0xffcf88,2.126)
      }
    }
  }
}

function serviceCentre(sheet:Sheets,frame:Structure){
  // The centre sits under the returning path. Mount the glazing and
  // panelling on the downslope face, set back behind the roof drip.
  const x=202.2,z=-73.53,yaw=.426,c=Math.cos(yaw),s=Math.sin(yaw)
  function p(u:number,y:number,v:number):Point{return [x+c*u+s*v,y,z-s*u+c*v]}
  const base=6.51
  const crown=(u:number)=>9.546+.24*Math.cos(.138*(u-1.61))
  const chalk=0xbcb7af
  for(let i=0;i<18;i++){
    const a=(i-9)*1.837,b=a+1.837
    const y=crown(a),h=crown(b)
    const projection=4.31-.00061*(a+3.)**2
    const glass=i===0||i===1||i===10||i>=16
    sheet.quad(p(a,base-.86,2.91),p(a,y-.158,2.91),p(b,h-.158,2.91),p(b,base-.86,2.91),
      glass?0x293943:0xa6714e,glass?14:11,i*8,b,h-base,a,-.86)
    sheet.quad(p(a,y-.258,projection),p(a,y,projection),p(b,h,projection),p(b,h-.258,projection),chalk,1)
    sheet.quad(p(a,y-.258,2.91),p(a,y-.258,projection),p(b,h-.258,projection),p(b,h-.258,2.91),0x726558)
    sheet.quad(p(a,y,projection),p(a,y,-3.4),p(b,h,-3.4),p(b,h,projection),0x5e7234,5)
    frame.beam(p(a,base-.4,3.),p(a,y-.1,3.),.061,.061,0x443831)
    if(i===4||i===8||i===14){
      sheet.quad(p(a+.215,base+.03,3.016),p(a+.215,base+2.319,3.016),
        p(b-.25,base+2.319,3.016),p(b-.25,base+.03,3.016),0x343a3c)
      frame.beam(p(a+.26,base+.89,3.051),p(a+.26,base+1.28,3.051),.042,.04,0xb4c0bf)
    }
    if(i%2===1){
      frame.beam(p(a,y-.275,3.02),p(b,h-.275,3.02),.038,.041,0xffd692,1.9)
    }
    if(i===0||i===17){
      const u=i?b:a
      sheet.quad(p(u,base-.43,2.91),p(u,crown(u)-.16,2.91),p(u,crown(u)-.16,-3.36),p(u,base-.43,-3.36),chalk,1)
    }
  }
  sheet.quad(p(-2.,8.641,3.11),p(-2.,9.327,3.11),p(2.,9.327,3.11),p(2.,8.641,3.11),0xffffff,10,74,1,0,0,1)
}

function trailheads(sheet:Sheets,frame:Structure){
  for(const [i,[x,z,y]] of boards.entries()){
    const angle=i<2?.045:.712,c=Math.cos(angle),s=Math.sin(angle)
    const p=(a:number,b:number,v:number):Point=>[x+c*a+s*v,y+b,z-s*a+c*v]
    for(const side of [-.82,.82]){
      frame.beam(p(side,-.512,0),p(side,1.938,0),.093,.077,gunmetal)
      frame.beam(p(side,1.93,-.033),p(side,1.93,.17),.059,.041,steel)
    }
    frame.beam(p(-.927,1.947,.03),p(.927,1.947,.03),.426,.058,gunmetal)
    sheet.quad(p(-.781,.872,0),p(-.781,1.872,0),p(.781,1.872,0),p(.781,.872,0),0xffffff,10,72+i%2,1,0,0,1)
    frame.beam(p(-.746,1.882,.049),p(.746,1.882,.049),.029,.027,0xffcd94,1.8)
  }
  // Bay pitch follows the break in the rock and the front edge of
  // the parking apron. The player parks between the first two groups.
  for(const [x,z,y,yaw,slope,bank] of bays){
    const c=Math.cos(yaw),s=Math.sin(yaw)
    const point=(u:number,v:number):Point=>[x+c*u+s*v,y+.028+u*bank-v*slope,z-s*u+c*v]
    for(const sign of [-1,1]){
      const d=1.326*sign
      sheet.quad(point(d-.041,-2.36),point(d-.041,2.38),point(d+.041,2.38),point(d+.041,-2.36),0xbdbdb8)
    }
    frame.beam(point(-.91,2.114),point(.91,2.114),.155,.16,0xa1998d)
  }
}

export function boardwalk(sheet:Sheets,frame:Structure){
  for(const trail of trails())suspended(trail,sheet,frame)
  serviceCentre(sheet,frame)
  trailheads(sheet,frame)
}
