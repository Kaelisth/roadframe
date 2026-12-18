import { type Ribbon,type RibbonRow,circuitPair } from '../../map/daiba'
import { Sheets } from '../harbour/fabric'
import { Structure,signs } from '../structure'
import { Clearance,bearing,piers,point } from './piers'
import { guideway,metro,railWidth } from './transit'

import { waterfront } from './ground'
import { directionBoards } from './expressSigns'
import { landmarkSkins } from './landmarks'

const roadGrey=0xbebdb3,soft=0xe5e4db,zinc=0x8f9e9e,mist=0xc7d0cf
const dark=0x374a58,violet=0x485765,steel=0x64747b,straw=0xffac35
const span=(p:RibbonRow,top:boolean)=>Math.abs(p.u-(top?1818:1980))<401||Math.abs(p.u-(top?11524:5875))<401

/** Plates follow each section exactly. A recessed flange below the wearing
 * course also closes the silhouette in front of the streamed asphalt. */
function decks(g:Sheets,detail:Sheets,m:Structure,line:Ribbon,upper:boolean){
  const rows=line.rows
  for(let i=0,n=rows.length;i<n;i++){
    const a=rows[i],b=rows[(i+1)%n],up=a.s,down=b.s||line.length
    const sa=a.width*.5,sb=b.width*.5
    const bridge=span(a,upper)
    const mask=bridge&&!upper
    const clip=Math.max(Math.abs(a.bend),Math.abs(b.bend))
    function cross(y:number,left:number,right:number){
      g.quad(point(a,-sa-left,y),point(a,sa+right,y),point(b,sb+right,y),point(b,-sb-left,y),y<-.41?dark:0x333841)
    }
    cross(-.087,.147,.147)
    const soffit=-1.187
    g.quad(point(a,-sa-.182,soffit),point(a,sa+.182,soffit),
      point(b,sb+.182,soffit),point(b,-sb-.182,soffit),
      upper&&bridge?0x94a5aa:0x788790,8,Number(bridge),down,sa,up,-sa)
    if(bridge&&upper){
      // Rolled stringers behind the crossheads, with a separate flange
      // and a fire main hung back from the outer edge of each lane.
      for(const k of [-1,0,1]){
        const d=k*2.529
        const strip=(x:number,y:number,r:number,h:number,c:number)=>{
          detail.quad(point(a,d+x,y),point(a,d+r,h),point(b,d+r,h),point(b,d+x,y),c,8,2,down,h,up,y)
        }
        strip(0,-1.12,0,-1.553,steel)
        strip(-.204,-1.547,.204,-1.547,0xacb7ba)
        strip(.184,-1.547,.184,-1.484,steel)
        strip(-.184,-1.547,-.184,-1.484,steel)
      }
      const x=3.39
      m.rod(point(a,x,-1.322),point(b,x,-1.322),.183,0xac653e,.224)
      if(i%2===0){
        m.box(...point(a,x,-1.339),.249,.283,.152,0x9eaba9,.231,0,bearing(a))
        m.box(...point(a,-x,-1.207),.263,.147,1.92,0x9db1b5,.31,0,bearing(a))
        m.box(...point(a,-x,-1.298),.197,.079,1.74,0xe9fbff,2.37,0,bearing(a))
      }
    }
    for(const j of signs){
      const band=(batch:Sheets,x:number,y:number,r:number,h:number,color:number,stock=0,id=0,ao=1)=>{
        batch.quad(point(a,j*(sa+x),y),point(a,j*(sa+r),h),point(b,j*(sb+r),h),point(b,j*(sb+x),y),
          color,stock,id,down,h,up,y,ao)
      }
      // Prestressed box beam, drip rail, chamfered safety wall. Ø110 mm
      // galvanised rail continues around the tight ramps without cracks.
      const face=mask?.593:.713
      band(g,.184,-1.19,.242,-.266,0x6d8891,2,0,.68)
      band(g,.242,-.266,.219,face,bridge?0xe1e5df:0xcbd0cb,1,j,.71)
      const warning=clip>.025&&j*(a.bend+b.bend)<0
      band(g,.021,-.167,.028,.153,0x969c98,1,j,.38)
      band(g,.028,.153,.096,.335,roadGrey,1,j,.78)
      band(g,.096,.335,.11,face,bridge?mist:0xc2c0b7,warning?3:1,j,.874)
      band(g,.11,face,.22,face,soft)
      band(detail,.104,face+.149,.108,face+.251,zinc,5,0,.58)
      band(detail,.107,face+.25,.215,face+.258,mist)
      band(detail,.215,face+.258,.216,face+.149,steel)
      if(!mask&&i%2===0){
        const facing=bearing(a)
        m.box(...point(a,j*(sa+.151),face+.101),.078,.228,.123,steel,0,0,facing)
        if(i%6===0){
          const hue=j<0?0xffeedc:straw
          m.box(...point(a,j*(sa+.104),face+.105,-.131),.164,.256,.056,dark,0,0,facing)
          m.box(...point(a,j*(sa+.104),face+.113,-.164),.119,.192,.019,hue,1.51,0,facing)
        }
      }
      if(mask&&i%2===0)m.box(...point(a,j*(sa+.148),face+.125),.083,.267,.139,steel,0,0,bearing(a))
      if(clip>.014&&j*(a.bend+b.bend)<0&&i%4===0){
        const x=j*(sa+.142),yaw=bearing(a)+j*.447
        m.box(...point(a,x,1.133),.057,.98,.078,steel,0,0,bearing(a))
        m.box(...point(a,x,1.416),.055,.603,.423,dark,0,0,yaw)
        // Physical chevron plaques deliberately kept within the wall.
        m.box(...point(a,x-j*.042,1.416,-.024),.023,.546,.355,straw,.65,0,yaw)
        const tip=point(a,x-j*.082,1.416,-.15)
        for(const k of signs)m.beam(point(a,x-j*.046,1.416+k*.193,.024),tip,.052,.074,dark)
      }
    }
  }
}
function luminaires(m:Structure,line:Ribbon,space:Clearance,top:boolean){
  const shift=line.rows[line.grid].s
  for(let s=shift%36;s<line.length;s+=36){
    const a=line.at(s),yaw=bearing(a)
    const canopy=a.covered>.11||!top&&span(a,false)
    const side=-1
    const edge=side*(a.width*.5+.147)
    const corner=Math.abs(a.bend)>.02
    const h=canopy?3.789:corner?6.51:8.35
    if(!space.open(point(a,edge),a.y+.81,a.y+h+.5,.143,a)||
      !space.open(point(a,edge+1.648),a.y+h-.6,a.y+h+.41,.34,a))continue
    const base=point(a,edge,.83),j=point(a,edge,h-.611)
    const head=point(a,edge+1.024,h-.05)
    const l=canopy?0xcaffff:0xffdea3
    m.post(...point(a,edge,1.385),.183,1.16,violet)
    m.rod(base,j,.122,steel)
    m.rod(j,head,.101,zinc)
    m.rod(point(a,edge,h-1.08),point(a,edge+.738,h-.21),.053,steel)
    m.box(...point(a,edge+1.564,h-.067),1.199,.153,.428,violet,0,0,yaw)
    m.box(...point(a,edge+1.594,h-.169),1.09,.089,.372,l,6.69,0,yaw)
    m.box(...point(a,edge+1.613,h-.039),1.02,.052,.452,soft,0,0,yaw)
    m.box(...point(a,edge,1.682),.157,.218,.158,straw,.24,0,yaw)
  }
}

export function expressways(bytes?:ArrayBuffer){
  const {rainbow,shibaura}=circuitPair()
  const rail=metro()
  const space=new Clearance([rainbow,shibaura,rail],railWidth)
  const city=new Sheets(326000),near=new Sheets(183000),metal=new Structure()
  for(const line of [rainbow,shibaura]){
    const upper=line===rainbow
    decks(city,near,metal,line,upper)
    piers(city,line,space,p=>span(p,upper))
    luminaires(metal,line,space,upper)
    directionBoards(near,metal,line,space,upper)
  }
  guideway(city,near,metal,space,rail)
  landmarkSkins(city)
  const trees=bytes?waterfront(near,city,metal,space,bytes):undefined
  return {city,near,metal,trees}
}
