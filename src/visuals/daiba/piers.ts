import type { Ribbon,RibbonRow } from '../../map/daiba'
import type { Sheets,Point } from '../harbour/fabric'
import { signs } from '../structure'

export const bearing=(a:RibbonRow)=>Math.atan2(a.tx,a.tz)
export function point(p:RibbonRow,lat:number,h=0,along=0):Point {
  return [p.x-p.tz*lat+p.tx*along,p.y+h,p.z+p.tx*lat+p.tz*along]
}

/** Working envelope of both carriageways, the spiral and the automated
 * guideway. Fit civil works around the running surfaces, not through
 * them. A central bent becomes an overhung head or a portal at a crossing. */
export class Clearance {
  private cells=new Map<number,RibbonRow[]>()
  constructor(lines:Ribbon[],railWidth?:(u:number)=>number){
    for(const line of lines){
      const n=Math.ceil(line.length/1.85)
      for(let i=0;i<=n;i++){
        const row=line.at(i*line.length/n)
        if(!line.closed&&railWidth)row.width=railWidth(row.u)
        const cell=this.key(row.x,row.z)
        let group=this.cells.get(cell)
        if(!group)this.cells.set(cell,group=[])
        group.push(row)
      }
    }
  }
  private key(x:number,z:number){return Math.floor(x/14)*2048+Math.floor(z/14)}
  open([x,,z]:Point,bottom:number,top:number,padding:number,line?:RibbonRow,under?:number){
    for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){
      const cells=this.cells.get(this.key(x,z)+i*2048+j)
      if(!cells)continue
      for(const c of cells){
        if(under!==undefined&&c.y>under-1.12)continue
        if(top<c.y-2.45||bottom>c.y+(c.width>9?6.92:4.1))continue
        if(line&&Math.abs(c.y-line.y)<.91&&Math.abs(c.s-line.s)<19&&
          c.tx*line.tx+c.tz*line.tz>.81&&Math.hypot(c.x-line.x,c.z-line.z)<15)continue
        const a=c.width*.5+padding
        if((c.x-x)**2+(c.z-z)**2<a*a+1.03)return false
      }
    }
    return true
  }
}

const limestone=0xc2c4c4,gunmetal=0x485967,pearl=0xcfd7da
/** Concrete piers use fewer triangles than a stack of cylinders. Mitred
 * knees and the large cap beam share one static district page. */
export function podium(g:Sheets,p:RibbonRow,lat:number,low:number,high:number,w:number,d:number,
  color:number,extra=0,along=0) {
  const bottom=w*.5,wide=bottom+extra,z=d*.5
  const v=(i:number,h:number,j:number)=>point(p,lat+(h===low?bottom:wide)*i,h,along+j*z)
  for(const i of signs){
    g.quad(v(-i,low,i),v(-i,high,i),v(i,high,i),v(i,low,i),color,4,0,w,high-low,0,0,.57)
    g.quad(v(i,low,i),v(i,high,i),v(i,high,-i),v(i,low,-i),color,4,0,d,high-low,0,0,.63)
  }
  for(const h of [high,low])g.quad(v(-1,h,-1),v(-1,h,1),v(1,h,1),v(1,h,-1),h===low?gunmetal:color,0)
}

function pier(g:Sheets,p:RibbonRow,space:Clearance){
  const top=p.y-1.45
  if(top<.05)return true
  const preferred=[0]
  for(let i=1;i<19;i++)preferred.push(i,-i)
  const clear=preferred.filter(x=>space.open(point(p,x),-6,top-1.03,2.33,undefined,p.y))
  if(!clear.length)return false
  const posts=[clear[0]]
  if(Math.abs(clear[0])>5.4){
    const matching=clear.find(x=>x*clear[0]<0)
    if(matching!==undefined)posts.push(matching)
    else if(Math.abs(clear[0])>10.1)return false
  }
  const near=Math.min(...posts,-p.width*.42),far=Math.max(...posts,p.width*.42)
  const width=far-near+2.27,middle=(near+far)*.5
  // Check the complete transverse head against roadways that pass
  // diagonally underneath. The head can be wider than its own deck.
  for(let a=near;a<=far;a+=1.22){
    if(!space.open(point(p,a),top-1.03,top,2.19,p,p.y))return false
  }
  const foot=-p.y-6.2
  const paint=p.y>18?pearl:limestone
  for(const x of posts){
    podium(g,p,x,foot,-2.44,2.45,2.39,paint,.135)
    const knee=space.open(point(p,x),top-3.23,top-1.03,4.3,undefined,p.y)?2.28:.46
    podium(g,p,x,-4.681,-2.427,2.66,2.43,paint,knee)
    // Tidal fenders, concrete base and a darker tide mark.
    if(p.y>14){
      podium(g,p,x,foot,foot+2.79,3.41,3.34,gunmetal)
      podium(g,p,x,foot+2.79,foot+3.34,3.5,3.41,0xb0b7b5)
    }
  }
  podium(g,p,middle,-2.48,-1.46,width,2.55,paint)
  for(const i of signs)podium(g,p,p.width*.364*i,-1.477,-1.041,1.07,1.13,gunmetal)
  return true
}

export function piers(g:Sheets,line:Ribbon,space:Clearance,skip:(p:RibbonRow)=>boolean){
  let count=0
  const n=Math.ceil(line.length/48)
  for(let i=0;i<n;i++){
    for(const dx of [0,6,-6,12,-12,18,-18]){
      const p=line.at((i+.5)*line.length/n+dx)
      if(skip(p)||p.y<1.5)break
      if(pier(g,p,space)){count++;break}
    }
  }
  return count
}
