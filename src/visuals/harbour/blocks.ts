import { pageMesh } from '../pages'
import earcut from 'earcut'
import type { BufferGeometry,Group } from 'three'
import { circuit } from '../../map/harbour'
import { coating, mount, random, Sheets, type Point } from './fabric'
import { limestone } from './belleEpoque'

export interface Villa {
  base:number;floor:number;cornice:number;loft:number;levels:number
  style:number;roof:number;seed:number;place:number;extension:boolean
  xy:number[];holes:number[]
}
export function* blocksIn(raw:ArrayBuffer){
  const b=new DataView(raw)
  if(b.getUint32(0)!==0x4d435431)throw new Error('Town version')
  const count=b.getUint32(4,true)
  let k=8
  function h(){k+=2;return b.getInt16(k-2,true)}
  function byte(){return b.getUint8(k++)}
  for(let i=0;i<count;i++){
    const base=h()/32,floor=h()/32,cornice=h()/32,loft=h()/32
    const levels=byte(),style=byte(),roof=byte(),seed=byte(),place=byte(),extension=!!byte()
    const n=byte(),xy:number[]=[],holes:number[]=[]
    for(let j=0;j<n;j++){
      const m=h()
      if(m<3||m>2048)throw new Error('Invalid ring')
      if(j)holes.push(xy.length/2)
      for(let l=0;l<m;l++)xy.push(h()/12,h()/12)
    }
    if(!n||!levels||cornice<=floor)throw new Error('Invalid floor')
    yield {base,floor,cornice,loft,levels,style,roof,seed,place,extension,xy,holes}
  }
  if(k!==raw.byteLength)throw new Error('Invalid town size')
}

const stucco=[0xdfc59e,0xeaceaa,0xe5c3a7,0xe1bba7,0xc49776,0xe7ded1,0xdbc3b4,0xe4d3be,0xe3cfb3]
const blanc=[0xe7e2d9,0xddd4c9,0xd7d2c9,0xd3c7b5,0xc2ada0,0xbdb4ae,0xf5e8cd,0xd3c2b6]
const tiled=[0xaf6445,0xb16b4a,0xc97851,0xb77256,0xa65b46,0xcf8861,0x9f5240]
const parasols=[0x2d766b,0x912931,0x25455b,0xc59d5b,0xd19469]
const bracket=0xeadfc9
const deck=0xded2c3
const dark=0x364852
const rail=0xb4c5c6

function inset(x:number[],begin:number,end:number,i:number,amount:number){
  const j=i-1<begin?end-1:i-1,k=i+1>=end?begin:i+1
  const a=x[i*2]-x[2*j],b=x[i*2+1]-x[j*2+1],c=x[k*2]-x[i*2],d=x[k*2+1]-x[i*2+1]
  const l=Math.max(.01,Math.hypot(a,b)),m=Math.max(.01,Math.hypot(c,d))
  const factor=Math.min(amount,l*.32,m*.32)/Math.max(.72,1+(a*c+b*d)/(l*m))
  return [x[i*2]-(b/l+d/m)*factor,x[i*2+1]+(a/l+c/m)*factor]
}

/** The road-facing balconies have an underside, returns, a slab, a top
 * surface and a railing. Sloped fabric shades retract independently. */
function loggia(w:Sheets,v:Villa,x:number,z:number,tx:number,tz:number,d:number,rng:number,dist:number) {
  const casino=v.place===1
  const hotel=v.place===2||v.place===3||v.place===7
  const regular=v.style===1
  const yacht=v.place===5
  const boutique=v.style===2&&!hotel&&!casino
  const spacing=(v.cornice-v.floor)/v.levels
  // Retain the club's long sea-facing decks. Where a wall nearly
  // coincides with a bend the guard rail takes priority over overhangs.
  let clearance=3.65
  if(dist<17+d*.5){
    const steps=Math.ceil(d/1.27),line=circuit()
    for(let i=0;i<=steps;i++){
      const a=i*d/steps
      const near=line.nearest(x+tx*a,z+tz*a)
      if(!near||near.distance>11)continue
      const q=line.at(near.s)
      const dot=(x+tx*a-q.x)*tz-(z+tz*a-q.z)*tx
      if(dot<0)clearance=Math.min(clearance,near.distance-q.width*.5-1.33)
    }
  }
  clearance=Math.max(.13,clearance)
  const depth=Math.min(clearance,yacht?2.63:regular?(v.place===4?1.71:1.11):hotel?.59:.484)
  const colour=parasols[v.seed%parasols.length]
  function A(a:number,h:number,r:number):Point{return [x+tx*a+tz*r,h,z+tz*a-tx*r]}
  function cornice(y:number,h:number,k:number,tone:number,balcony=false){
    const bottom=y-h
    w.quad(A(0,bottom,k),A(0,y,k),A(d,y,k),A(d,bottom,k),tone)
    w.quad(A(0,y,k),A(0,y,-.056),A(d,y,-.056),A(d,y,k),tone)
    w.quad(A(0,bottom,-.057),A(0,bottom,k),A(d,bottom,k),A(d,bottom,-.057),0xaa9d8d)
    if(balcony){
      w.quad(A(0,bottom,0),A(0,y,0),A(0,y,k),A(0,bottom,k),tone)
      w.quad(A(d,bottom,k),A(d,y,k),A(d,y,0),A(d,bottom,0),tone)
    }
  }
  cornice(v.cornice-.04,.327,Math.min(clearance,casino?.875:regular?.72:.45),bracket)
  if(clearance<.38||(dist>85&&!yacht&&!hotel))return
  if(!v.extension&&!casino)cornice(v.floor+spacing-.25,.23,.35,deck)
  if(d<1.34)return
  let extra=0
  for(let i=1;i<v.levels;i++){
    const y=v.floor+i*spacing
    const scale=random(rng+i*897)
    if(casino||boutique){
      if(dist<46||casino)cornice(y+.021,.23,.29,bracket)
      if(!boutique||i%3!==1||scale>.617)continue
    }
    if(!regular&&!hotel&&!boutique&&i%3)continue
    const h=y+.026
    if(i===1&&v.floor<0)continue
    cornice(h,.226,depth,deck,true)
    const base=depth-.064
    const top=y+(hotel?.856:1.04)
    const shade=hotel?0x554d46:rail
    w.quad(A(0,h,base),A(0,top,base),A(d,top,base),A(d,h,base),shade,5,v.seed,d)
    if(dist<46||yacht){
      w.quad(A(0,h,0),A(0,top,0),A(0,top,base),A(0,h,base),shade,5,v.seed,base)
      w.quad(A(d,h,base),A(d,top,base),A(d,top,0),A(d,h,0),shade,5,v.seed,base)
      w.quad(A(0,top,base+.041),A(0,top+.063,base+.041),A(d,top+.063,base+.041),A(d,top,base+.041),dark)
    }
    if(dist>52||hotel||yacht||i===v.levels-1)continue
    const sections=Math.max(1,Math.round(d/4.22))
    for(let j=0;j<sections;j++){
      if(random(i*581+j*1067+v.seed*.8)>.24)continue
      const from=j*d/sections+.11,to=(j+1)*d/sections-.11
      const y0=y+spacing-.28,y1=y0-.64,b=Math.min(depth+.35,clearance)
      w.quad(A(from,y1,b),A(from,y0,.064),A(to,y0,.064),A(to,y1,b),colour,6,v.seed,to-from)
      w.quad(A(from,y1-.164,b),A(from,y1,b),A(to,y1,b),A(to,y1-.164,b),colour,6,v.seed,to-from)
    }
    extra++
  }
  if(clearance>=1.24&&!casino&&(v.style===2||extra>0||hotel)&&dist<31&&!v.extension&&d>2.65){
    const h=v.floor+Math.min(3.78,spacing*.79)
    const from=.11,to=d-.11
    const fabric=hotel?0x7d3932:colour
    w.quad(A(from,h,1.24),A(from,h+.486,.037),A(to,h+.486,.037),A(to,h,1.24),fabric,6,v.seed,d*.62)
    w.quad(A(from,h-.296,1.24),A(from,h,1.24),A(to,h,1.24),A(to,h-.296,1.24),fabric)
  }
}

function cityHouse(v:Villa,b:Sheets,close:Sheets) {
  const {base,floor,cornice,loft,levels,style,seed,xy,holes}=v
  const count=xy.length/2
  const stock=style===1?blanc:stucco
  const color=v.place===1||v.place===2?0xf0dec1:v.place===5?0xf0eeec:stock[seed%stock.length]
  const roof=v.roof===2?0x536673:v.roof===1?tiled[seed%tiled.length]:0xbeb6ab
  const pitch=v.roof?loft*.81:0
  const cap:number[]=[],ids=[0,...holes,count]
  const b0=(base-floor)*levels/(cornice-floor)
  const tip=style===2?3.08:style===1?3.59:3.13
  let smooth=0
  for(let h=0;h+1<ids.length;h++){
    const start=ids[h],end=ids[h+1]
    for(let i=start;i<end;i++){
      const p=pitch?inset(xy,start,end,i,pitch*1.05):[xy[i*2],xy[i*2+1]]
      cap.push(...p)
    }
    for(let i=start;i<end;i++){
      const j=i+1===end?start:i+1
      const x=xy[2*i],z=xy[2*i+1],a=xy[2*j],f=xy[2*j+1]
      const d=Math.hypot(a-x,f-z)
      if(!d)continue
      const bays=d<1.53?d/tip:Math.max(1,Math.round(d/tip))
      const u=d<1.53?smooth:0
      b.quad([x,base,z],[x,cornice,z],[a,cornice,f],[a,base,f],color,style,seed,u+bays,levels,u,b0,.524)
      smooth=u+bays
      if(pitch){
        b.quad([x,cornice,z],[cap[2*i],cornice+pitch,cap[2*i+1]],
          [cap[2*j],cornice+pitch,cap[2*j+1]],[a,cornice,f],roof,4,seed)
      }
      if(!h&&d>.61){
        const r=circuit().nearest((x+a)/2,(z+f)/2)
        if(!r&&!v.place)continue
        const dist=r?.distance??65
        if(v.place||dist<123)loggia(close,v,x,z,(a-x)/d,(f-z)/d,d,seed+111*i,dist)
      }
    }
  }
  const from=b.vertices
  const triangles=earcut(cap,holes,2)
  for(let i=0;i<count;i++){
    const x=cap[i*2],z=cap[i*2+1]
    b.point([x,cornice+pitch,z],[0,1,0],roof,x,z,pitch?4:0,seed)
  }
  for(let i=0;i<triangles.length;i+=3){
    b.index(from+triangles[i]);b.index(from+triangles[i+2]);b.index(from+triangles[i+1])
  }
}

export function buildTown(raw:ArrayBuffer) {
  const body=new Sheets(174080),trim=new Sheets(126976)
  for(const v of blocksIn(raw))cityHouse(v,body,trim)
  return {city:body.geometry(),detail:trim.geometry()}
}

export function cityFabric(root:Group,night:{value:number},[city,detail]:BufferGeometry[]) {
  const material=coating('Limestone, louvres and striped canvas',night,limestone)
  const blocks=mount(root,city,material,'Riviera · surveyed buildings')
  const trim=mount(root,detail,material,'Riviera · loggias and cornices',true,false)
  pageMesh(blocks,72,2450,1050,true)
  pageMesh(trim,48,369,121)
  return ()=>{
    for(const m of [blocks,trim]){m.removeFromParent();m.geometry.dispose()}
    material.dispose()
  }
}
