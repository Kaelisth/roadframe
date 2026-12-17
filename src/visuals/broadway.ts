import woods from '../data/atlas/canopy/new-york.bin?url&inline'
import { AvenueTrees } from './avenueTrees'
import { bistro, snackCart } from './streetMarket'
import { Fabric } from './fabric'
import { Strollers } from './strollers'
import { Group, type Camera } from 'three'
import { midtown,walls, monuments } from '../map/avenues'
import { frontage, Marquee } from './marquee'
import { Structure, type Point3 } from './structure'

const steel=0x3a404c,iron=0x202832,zinc=0x96a0a7,pearl=0xe5ecf0
const copper=0xaf8956,lit=0xffcc76,scarlet=0xef2441,red=0xbc132d

function theatreRow(m:Structure,sign:Marquee) {
  // Seven storeys above the pedestrian mall. The marquee projects from
  // the wall by 3 m but never reaches the kerb of Seventh Avenue.
  const f=frontage(walls.theatre,m)
  const w=f.len
  f.bar(w/2,14,.28,w,19.57,.67,iron)
  sign.panel(walls.theatre,5.16,2.36,9,{from:8.7,to:w-8.7,out:3.11,lights:lit})
  for(const u of [4.14,w-4.14]) {
    f.bar(u,6.28,3.047,8.39,2.41,.15,red,.51)
    for(let j=0;j<4;j++) for(const d of [-1,1]) {
      const s=u<w/2?1:-1
      const [x,z]=f.at(u-3+j*1.75,3.17),[X,Z]=f.at(u-3+j*1.75+s,3.17)
      m.beam([x,6.28+d*.92,z],[X,6.28,Z],.126,.148,lit,1.8)
    }
  }
  sign.panel(walls.theatre,8.38,5.21,7,{out:1.15})
  sign.panel(walls.theatre,14.17,10.35,5,{out:1.2,from:.35,to:14.98})
  sign.panel(walls.theatre,14.17,10.35,6,{out:1.2,from:15.45,to:32.3,lights:scarlet})
  sign.panel(walls.theatre,14.17,10.35,4,{out:1.2,from:32.84,to:w-.39})
  sign.panel(walls.wing,7.94,16.6,0,{to:33.8,from:21.3,out:.86,lights:lit})
  sign.panel(walls.wing,7.94,14.1,5,{from:.6,to:20.4,out:.9})
  f.bar(w/2,5.34,1.73,w+.27,1.406,2.94,copper)
  f.bar(w/2,4.715,1.57,w+.28,.278,3.11,iron)
  f.bar(w/2,6.764,1.424,w+.28,1.82,2.85,steel)
  f.bar(w/2,7.968,1.472,w+.3,.25,3.14,iron)
  for(const d of [.56,1.51,2.62])f.bar(w/2,4.551,d,w-.25,.086,.17,lit,3.1)
  for(const s of [0,w]) {
    f.bar(s,6.27,1.64,.236,2.62,2.89,red,.7)
    for(const v of [5,7.225,7.505])f.bar(s, v,1.64,.396,.092,3.16,lit,1.84)
    for(let i=0;i<23;i++)for(const d of [.32,2.7])f.bar(s,4.9+.119*i,d,.305,.056,.097,lit,3.52)
  }
  for(let j=0;j<97;j++){
    const u=w*(j+.5)/97
    for(const y of [4.85,7.786])f.bar(u,y,3.212,.157,.153,.139,lit,3.41)
    if(j%6===0) {
      const [a,b]=f.at(u,.295),[x,z]=f.at(u,2.92)
      m.rod([a,10.15,b],[x,8.06,z],.072,zinc)
      f.bar(u,4.433,1.653,.143,.17,2.87,copper)
    }
  }
  // Fan of lights above the canopy supports the upper screens.
  for(let i=0;i<=12;i++) {
    const u=w*i/12
    f.bar(u,25.326,.38,.163,1.59,.18,zinc)
    if(i===12)continue
    const [x,z]=f.at(u+.08,.38),[X,Z]=f.at(u+w/12-.08,.38)
    m.beam([x,i%2?25.976:24.59,z],[X,i%2?24.59:25.976,Z],.086,.08,zinc)
  }
  f.bar(w/2,26.03,.385,w+.07,.13,.26,zinc)
  f.bar(w/2,25.953,.543,w+.07,.105,.133,scarlet,2.9)

  // Wrap the southeast block with a scrolling strip. Three screens have
  // independent curvature, housings, rear piers and separate artwork.
  sign.panel(walls.east,5.3,2,8,{lights:0x56bfef,brightness:.87})
  sign.panel(walls.east,7.86,11.05,0,{from:.32,to:13.6,sag:.98})
  sign.panel(walls.east,7.86,11.05,4,{from:14.17,to:35.9,sag:1.22})
  sign.panel(walls.east,7.86,11.05,2,{from:36.43,to:52.74,sag:1.53})
  sign.panel(walls.eastWing,5.3,2,8,{to:43.5,out:.92})
  sign.panel(walls.eastWing,7.86,11.05,3,{from:.44,to:13})
  sign.panel(walls.eastWing,7.86,10.84,5,{from:13.63,to:32.9})
  sign.panel(walls.studio,5.66,2.6,10,{from:24,to:61})
  sign.panel(walls.studio,8.73,15.35,5,{from:32.22,to:61.46})
  sign.panel(walls.studio,5.65,18.43,1,{from:7,to:24.07})
  sign.panel(walls.hotel,6.08,25.2,3,{from:.38,to:15.82,sag:1.74})
  sign.panel(walls.hotel,6.08,17.72,6,{from:16.55,to:48.36})
  sign.panel(walls.hotelWing,6.76,17.38,1,{from:12.64,to:29.72,lights:0xe538ac})
  sign.panel(walls.south,5.73,33.67,2,{from:1,to:21.5})
  sign.panel(walls.north,8.22,11.36,7,{from:1.41,to:51.18,sag:2.27})
  sign.panel(walls.north,5.48,2.08,8,{from:.34,to:51.73})
  sign.panel(walls.northWing,5.73,13.4,6,{from:27,to:56})
  sign.panel(walls.playCorner,6.7,24.4,1,{lights:0xfe48a4})
  sign.panel(walls.playFront,6.7,24.4,0,{lights:0xfe48a4})
  sign.panel(walls.west,7.91,27.71,2)
  sign.panel(walls.duffyFront,5.96,11.83,6,{sag:1.61})
  sign.panel(walls.duffy,22.7,26.55,3,{sag:1.179})
}

function oneTimes(m:Structure,sign:Marquee) {
  const f=frontage(walls.ball,m),w=f.len
  for(const s of [-1,1]) {
    const d=s*(w*.5+.548)+w*.5
    f.bar(d,58,.247,1.14,108,1.96,zinc)
    f.bar(d,57,1.275,.278,108,.145,0xb1ebff,1.2)
    for(let j=0;j<112;j+=6)f.bar(d,j+2,1.29,1.4,.326,.18,iron)
  }
  f.bar(w*.5,113.56,.15,15.31,7.31,1.97,iron)
  // The north wedge is a separate, lower OSM building part. Fit the
  // narrow face first and step back to the wide tower above its roof.
  for(const [base,h,slot] of [[6.2,16.9,5],[24,17.72,1],[42.72,17.18,3],[60.89,18.98,2]]) {
    sign.panel(walls.bow,base,h,slot,{out:1.08,from:-1.26,to:8.27,lights:0x70b6fe})
  }
  for (const wall of [walls.westBow,walls.eastBow]) {
    const f=frontage(wall,m)
    sign.panel(wall,6.2,19.43,6,{from:1.87,to:21.69})
    sign.panel(wall,26.55,17.66,4,{from:1.87,to:21.69})
    for(let i=0;i<9;i++) f.bar(1.38+i*2.53,62.1,.267,.54,35.57,.647,zinc)
  }
  for(const [base,h,slot] of [[81.64,28.07,0],[110.34,4.17,11]])
    sign.panel(walls.ball,base,h,slot,{out:1.67,lights:lit})
  sign.panel(walls.ballEast,7.2,21,6)
  sign.panel(walls.ballSide,7.2,24,4)
  const [x,z]=monuments.ball
  m.post(x,122,z,.63,23,pearl,1.8)
  m.post(x,133.75,z,.51,.27,scarlet,7.44)
  for(const a of [0,1.571,3.142,4.712]) {
    const p=Math.sin(a),q=Math.cos(a)
    m.rod([x+5*p,111.13,z+5*q],[x,124,z],.3,steel)
  }
  // Geodesic light cage around the time ball. A second shaded inner
  // ring leaves triangular openings between the illuminated facets.
  const point=(j:number,k:number,r:number):Point3=>{
    const angle=(k+(j%2)*.5)*Math.PI/7, lat=Math.PI*j/8
    return [x+Math.sin(lat)*Math.cos(angle)*r,130.27+Math.cos(lat)*r,z+Math.sin(lat)*Math.sin(angle)*r]
  }
  const colors=[0x99f7ff,0xfe2e6e,0x70e7ff,0xe9abf4,0xffd691]
  for(let j=0;j<8;j++)for(let k=0;k<14;k++){
    const c=colors[(j+k)%5]
    const a=point(j,k,1.885)
    if (j>0)m.rod(a,point(j,k+1,1.885),.086,c,3.3)
    m.rod(a,point(j+1,k,1.885),.092,pearl,2.5)
    m.rod(a,point(j+1,k+(j%2?1:-1),1.885),.11,c,3.8)
    if(j>0)m.beam(point(j,k,1.58),point(j,k+1,1.58),.25,.68,c,1.52)
  }
}

function duffySquare(m:Structure,sign:Marquee) {
  const f=frontage(walls.steps,m),w=f.len*.5
  // Twenty-seven separate risers, treads, side rails and their supports.
  for(let i=0;i<27;i++){
    const u=-.244-i*.518,y=.399+(i+1)*.176
    f.bar(w,(y-.23)*.5,u,10.24+i*.12,y+.23,.528,red,.23)
    f.bar(w,y+.044,u,10.26+i*.12,.097,.561,scarlet,.53)
    f.bar(w,y-.065,u+.277,10.22+i*.12,.032,.034,0xff8985,1.07)
    if(i%3===0)for(const side of [-1,0,1]){
      const [x,z]=f.at(w+side*(4.96+i*.06),u)
      m.post(x,y+.48,z,.081,1.116,zinc)
    }
  }
  for(const s of [-1,0,1]) {
    const [x,z]=f.at(w+s*4.96,-.17),[X,Z]=f.at(w+s*6.53,-13.94)
    for (const y of [.4,1.04])m.rod([x,y+.54,z],[X,y+5.21,Z],.087,zinc,.28)
  }
  sign.panel(walls.tickets,.99,2.78,12,{lights:0xf99476,out:.55})
  // Public works on the two mapped pedestals. These are architectural
  // scale bronzes with coat tails, stepped plinths and a stone cross.
  for(const p of [monuments.cohan,monuments.duffy]) {
    const [x,z]=p
    const priest=p===monuments.duffy
    const h=priest?1.82:2.34
    const dark=0x303d39,rust=0x536059
    m.box(x,.363,z,2.738,.846,2.45,zinc,0,1.5,-.51)
    m.box(x,h/2+.18,z,1.77,h,1.56,0x78706c,0,2.6,-.51)
    m.box(x,h+.187,z,1.97,.166,1.75,steel,0,0,-.51)
    if(priest){
      m.box(x+.61,3.088,z-1.22,.877,5.52,.476,0x706b66,0,1,-.51)
      m.box(x+.61,4.967,z-1.22,2.41,.694,.645,0x706b66,0,1,-.51)
    }
    for(const s of [-1,1]){
      m.rod([x+s*.19,h+.29,z],[x+s*.12,h+1.53,z-.13],.255,dark)
      m.rod([x+s*.34,h+2.13,z],[x+s*.51,h+1.433,z+.09],.188,rust)
    }
    m.post(x,h+1.614,z,.777,1.31,dark)
    m.post(x-.05,h+2.45,z,.363,.513,rust)
    if(!priest) {
      m.post(x-.05,h+2.63,z,.66,.069,dark)
      m.post(x-.05,h+2.77,z,.44,.264,dark)
    }
  }
}

/** Stations along the avenue. Between consecutive cross streets the
 * pedestrianised section of Broadway widens into a set of small squares. */
export function pedestrianMall(m:Structure,crowd:Pick<Strollers,'walk'>,cloth=new Fabric()) {
  const yaw=-.502,c=Math.cos(yaw),s=Math.sin(yaw),base=.275
  const p=(u:number,v:number):[number,number]=>[u*c+v*s,v*c-u*s]
  const walk=(u:number,v:number,len:number,count:number,r=.83,angle=0,speed=1.24)=>{
    const [x,z]=p(u,v)
    crowd.walk(x,z,base,yaw+angle,len,r,count,speed)
  }
  const square=(min:number,max:number,start:number,end:number,tint:number)=>{
    const [x,z]=p((min+max)/2,(start+end)/2)
    m.box(x,.066,z,max-min,.418,end-start,tint,0,1.01,yaw)
    for (const at of [start+.8,end-.8]) for(let a=min+1.68;a<max-1.6;a+=1.664) {
      const [x,z]=p(a,at)
      m.post(x,.679,z,.232,.88,steel)
      m.post(x,1.046,z,.254,.036,zinc)
      m.post(x,.416,z,.316,.272,iron)
    }
    for(let b=start+4;b<end-2;b+=4){
      const [x,z]=p((min+max)/2,b)
      m.box(x,base,z,max-min,.008,.099,0x666e78,0,0,yaw)
    }
  }
  square(-31,-7.44,-148,-83,0xa09995)
  square(-26,-7.91,-66.7,-3.51,0x908d89)
  square(5.53,18.6,13.75,76.067,0xb5afa2)
  square(6.43,27.1,91.81,156.96,0xa39c90)
  square(-16.9,-8.26,15.54,74.796,0x918f90)
  walk(-10.31,-115.23,53,14,.94)
  walk(-23.26,-106.46,25,7)
  walk(-28.61,-118.6,36,6,.89,0,1.03)
  walk(-11.28,-36.8,48.5,14,1.04)
  walk(-20.38,-35.8,51.3,12,.79,.072,1.43)
  walk(-10.847,46.266,44,11,.73)
  walk(9.26,45.135,52,14,.906,0,1.11)
  walk(15.53,49.46,41,10,.727,.071)
  walk(11.57,113.21,35,13,1.29,.055)
  walk(21.56,128.65,41.8,8)
  for(const [a,b] of [[-16.4,-46.55],[-16.07,-21.9],[12.62,21.31],[15.95,103.85]]){
    const [x,z]=p(a,b)
    snackCart(m,x,z,base,yaw+(a<0?1:-1)*Math.PI/2)
  }
  for (const [u,v] of [[-16.16,-55],[-15.91,-17.5],[12.58,39.78],[16.61,122.12],[-18.54,-108.75]]) {
    for (let i=-1;i<=1;i++) {
      const [x,z]=p(u,v+i*3.22)
      bistro(m,x,z,base,yaw+.19*i,0xc53031,i===0?cloth:undefined)
    }
  }
}

export function broadway() {
  const m=new Structure(),led=new Marquee(m)
  const root=new Group()
  root.name='Seventh Avenue · Broadway'
  const trees=new AvenueTrees(root,{...midtown,data:woods})
  const visitors=new Strollers(root)
  const cloth=new Fabric()
  pedestrianMall(m,visitors,cloth)
  cloth.flag(m,43.4,-108.5,15.82,.12,4.42,'US',.275)
  cloth.flag(m,34.8,-113.07,15.82,.12,4.42,'US',.275)
  const woven=cloth.build(root)
  theatreRow(m,led)
  duffySquare(m,led)
  oneTimes(m,led)
  const steel=m.join(root),art=led.build(root)
  return {
    root,field:{root,trees:trees.trees},
    castShadows(shadow:import('./travellingShade').TravellingShade){visitors.castShadows(shadow)},
    prepareView(camera:Camera) {visitors.prepareView(camera);trees.prepareView(camera)},
    update(dt:number,night:number,rain:boolean,high:boolean) {
      steel.light(.14+.86*night)
      trees.update(dt,high)
      art.update(dt,night)
      visitors.update(dt,rain,high)
      woven.update(dt)
    },
    dispose() { trees.dispose();visitors.dispose();woven.dispose();steel.dispose();art.dispose();root.removeFromParent() },
  }
}
