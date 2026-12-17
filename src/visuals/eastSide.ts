import { Group, Object3D } from 'three'
import { manhattanSpan } from '../map/sights'
import { manhattanRiseAt as level,type ManhattanDeck } from '../map/eastRiver'
import { Structure, signs,type Point3 } from './structure'
import { railcar } from './railcar'

const deep=0x244969,blue=0x457997,paint=0x5997ae,lip=0x8bb2bc
const steel=0x4d575f,concrete=0x9d9b90,cable=0xc0c2b5,cream=0xffe2af
const {tower}=manhattanSpan

// Approximate the tiny lateral drift of the mapped one-way links along
// the survey axis. These offsets affect only steelwork and the railway.
export const bridgeLane=(z:number,d:ManhattanDeck)=>d==='lower'?.63+.0015*z:
  d==='west'?-10.86+.00194*z:11.99-.00007*z
const outer=(s:number)=>s>0?'east':'west'
const lower=(z:number)=>level(z,'lower')
const shoulder=(z:number,s:number)=>.5*(bridgeLane(z,'lower')+bridgeLane(z,outer(s)))+.59*s
const iron=(z:number,s:number)=>bridgeLane(z,outer(s))+4.92*s

/** A cable saddle, two linked openwork shafts, granite bases and
 * triangular gussets under the rounded top portal. +Z points to Brooklyn. */
function pier(m:Structure,z:number) {
  const center=bridgeLane(z,'lower')
  const crown=93.2
  m.box(center,-2.96,z,43,5.6,14,0x625e57,0,.61)
  m.box(center,-.13,z,41.5,.62,12.86,0xbcb4a0,.15,.83)
  for(const face of signs) {
    m.post(center+20.32*face,-3.01,z,12.12,5.3,0x736b62,0,.6)
    m.post(center+20.32*face,-.18,z,12.72,.58,0xbeb395,.11,1)
  }
  for(const side of signs){
    const a=shoulder(z,side),b=iron(z,side),mid=(a+b)*.5
    for(let floor=0;floor<3;floor++){
      m.box(mid,1.5+floor*3.01,z,15.8-floor*.71,3.04,11.88-floor*.44,0xb7ac97,.13,.67)
      m.box(mid,2.93+floor*3.01,z,16.3-floor*.71,.43,12.28-floor*.44,0x938570,.1,.84)
    }
    m.box(mid,9.38,z,15.02,.74,10.9,0xded2b7,.15)
    for(const [i,x]of [a,b].entries()){
      const w=i?1.53:1.15
      for(const t of signs){
        m.box(x,(crown+9.5)*.5,z+t*3.22,w,crown-9.5,1.93,blue,.12)
        m.box(x,10.24,z+t*3.22,w+1,1.29,2.84,0x2a4659)
        m.box(x,crown-.27,z+t*3.22,w+.31,2.29,2.5,paint,.13)
        for(const q of signs){
          m.box(x+q*w*.44,51.3,z+t*4.2,.149,81.6,.15,lip,.15)
        }
      }
      for(let j=0;j<13;j++){
        const u=10.66+j*6.32,v=u+6.32,t=(j%2===0?1:-1)
        m.box(x,u,z,w,.38,6.71,paint,.08)
        for(const q of signs){
          const px=x+q*w*.38
          m.beam([px,u,z+t*3.3],[px,v,z-t*3.3],.26,.4,blue,.11)
        }
      }
      m.box(x,crown+1.18,z,w+.78,1.22,9.03,deep)
      m.box(x,crown+1.77,z,2.3,.37,9.5,lip,.14)
      m.box(x,crown+2.67,z,1.49,1.74,4.37,blue)
      m.post(x,96.92,z,1.67,1.24,lip,.14)
      m.post(x,97.78,z,.63,.67,0xff5539,5.27)
    }
    for(const face of signs){
      const p=z+3.42*face
      for(const [lo,hi]of [[11,36],[52.1,93.36]]){
        const n=hi<40?2:5
        for(let i=0;i<n;i++){
          const u=lo+(hi-lo)*i/n,v=u+(hi-lo)/n
          m.beam([a,u,p],[b,v,p],.59,.47,blue,.11)
          m.beam([b,u,p],[a,v,p],.59,.47,blue,.11)
          m.box(mid,u,p,Math.abs(a-b),.59,.92,paint,.12)
          m.box(mid,(u+v)*.5,p,1.23,1.44,.74,deep,.12)
        }
      }
      for(const u of [36.01,51.84,92.68]){
        m.box(mid,u,p,Math.abs(a-b)+.98,1.12,1.06,deep,.1)
        m.box(mid,u+.61,p,Math.abs(a-b)+1.07,.15,1.32,lip,.22)
      }
      m.beam([a,51.7,p],[a+side*2.38,49.7,p],.7,.42,paint,.13)
      m.beam([b,51.7,p],[b-side*2.38,49.7,p],.7,.42,paint,.13)
      m.box(mid,51.17,p,2.44,.21,.74,cream,3.4)
    }
  }
  for(const face of signs) {
    const p=z+face*3.42,a=shoulder(z,-1),b=shoulder(z,1)
    for(const h of [44.31,63,85,92.73]){
      m.box((a+b)*.5,h,p,b-a,1.13,1.36,blue,.18)
      m.box((a+b)*.5,h+.63,p,b-a,.15,1.51,lip,.28)
    }
    m.box(center,43.66,p,4.3,.19,.39,cream,2.85)
    for(const [floor,height] of [[45.25,8.76],[54.01,8.76],[63.52,10.58],[74.1,10.56]]){
      m.beam([a,floor,p],[b,floor+height,p],.61,.67,blue,.14)
      m.beam([b,floor,p],[a,floor+height,p],.61,.67,blue,.14)
      m.box(center,floor+height*.5,p,1.51,1.45,.81,paint,.12)
    }
    for(let n=0;n<12;n++){
      const q=(u:number):Point3=>[(a+b)*.5+(b-a)*.5*Math.cos(u),85+5.7*Math.sin(u),p]
      const left=q(n*Math.PI/12),right=q((n+1)*Math.PI/12)
      m.beam(left,right,.63,.92,blue,.14)
      m.beam(left,[left[0],92.7,p],.24,.24,paint,.12)
    }
  }
}

function suspenders(m:Structure){
  for(const s of signs){
    const d=outer(s)
    for(const x of [shoulder,iron]) {
      // Dead load parabola between towers. The backstays follow a gentler
      // sag to the tops of the two anchorages.
      function saddle(z:number):Point3{
        const u=Math.abs(z),r=(u-tower)/270
        return [x(z,s),u<=tower?49.94+45.94*(u/tower)**2:95.88-76.92*r+15.04*r*r,z]
      }
      for(const [lo,hi,n]of [[-493,-tower,34],[-tower,tower,56],[tower,493,34]]){
        for(let j=0;j<n;j++){
          const z=lo+j*(hi-lo)/n
          const a=saddle(z),b=saddle(z+(hi-lo)/n)
          m.rod(a,b,.61,cable,.23)
          if(!j)continue
          const floor=level(z,d)+.26
          if(a[1]<floor+.42)continue
          m.beam([a[0],floor,z],a,.13,.108,lip,.23)
          if(j%2===0){
            m.box(a[0],a[1],z,.692,.734,.46,steel)
            m.box(a[0],a[1]+.52,z,.56,.46,.64,0xffefd2,4)
          }
        }
      }
    }
  }
}

/** Deck cross sections. The central lower carriageway is open to the
 * sky. On both sides the train runs *under* an outer two-lane deck. */
function viaduct(m:Structure){
  const short=-839,long=872
  for(let j=0,n=Math.ceil((long-short)/12.45);j<n;j++){
    const a=short+(long-short)*j/n,b=short+(long-short)*(j+1)/n
    const from=lower(a),to=lower(b)
    const x=bridgeLane(a,'lower'),w=bridgeLane(b,'lower'),section=Math.max(Math.abs(a),Math.abs(b))
    const bench=section<649
    m.beam([x,from-.51,a],[w,to-.51,b],bench?35.4:11.87,1.69,deep,.12)
    for(const s of signs) {
      m.beam([x+s*5.54,from+.87,a],[w+s*5.54,to+.87,b],.49,.93,concrete,.14)
      const offset=s*5.72
      m.beam([x+offset,from+1.52,a],[w+offset,to+1.52,b],.21,.15,lip,.14)
      if(bench){
        const l=bridgeLane(a,s===1?'east':'west'),r=bridgeLane(b,s===1?'east':'west')
        m.beam([l,from+.12,a],[r,to+.12,b],8.64,.17,0x5f6461)
        for(const track of [-3.04,-1.56,1.56,3.04]){
          m.beam([l+track,from+.32,a],[r+track,to+.32,b],.118,.24,steel,.18)
        }
      }
    }
    if(bench) {
      m.box(x,from-1.29,a,36.5,.94,.621,paint,.12)
      if(j%2&&section<487){
        m.fixture(()=>{
          m.box(x,from+5.47,a,13.71,.84,.581,blue,.19)
          m.box(x,from+4.96,a,3.2,.14,.43,cream,2.66)
        })
      }
    }
  }
  for(const s of signs) {
    const d=outer(s)
    const first=s===1?-839:-849,last=s===1?872:914
    for(let j=0,n=Math.ceil((last-first)/9.42);j<n;j++) {
      const a=first+j*(last-first)/n,b=first+(j+1)*(last-first)/n
      const u=level(a,d),v=level(b,d),x=bridgeLane(a,d),w=bridgeLane(b,d)
      const near=Math.abs(a)<645
      m.beam([x,u-.127,a],[w,v-.127,b],near?10.18:9.19,.94,deep,.09)
      for(const side of signs){
        const offset=4.22*side
        m.beam([x+offset,u+.782,a],[w+offset,v+.782,b],.39,.77,concrete,.15)
        m.beam([x+offset,u+1.373,a],[w+offset,v+1.373,b],.154,.21,lip,.24)
        m.box(x+offset,u+1.14,a,.19,.68,.19,blue,.1)
        if(!near)continue
        const r=side===s?iron:shoulder
        const l=r(a,s),h=r(b,s)
        const p=lower(a),q=lower(b)
        m.beam([l,u+.03,a],[h,v+.03,b],.52,1.46,blue,.12)
        m.beam([l,p-.64,a],[h,q-.64,b],.78,1.63,blue,.12)
        m.box(l,(u+p)*.5,a,.49,u-p+.78,.46,blue,.11)
        const left=j%2===0?u:p-.53,right=j%2===0?q-.53:v
        m.beam([l,left,a],[h,right,b],.37,.56,paint,.14)
        if(j%2===0)m.box(l,left,a,1.07,1.17,1.07,lip,.08)
      }
      if(j%4===0&&Math.abs(Math.abs(a)-tower)>4.1){
        const q=x+s*4.35
        m.fixture(()=>{
          m.post(q,u+4.12,a,.189,6.86,steel)
          m.beam([q,u+6.34,a],[q-2.01*s,u+7.95,a],.162,.178,lip,.12)
          m.box(q-2.58*s,u+7.95,a,1.73,.19,.531,deep,.11)
          m.box(q-2.58*s,u+7.8,a,1.39,.17,.45,0xffdfac,4.36)
        })
      }
    }
  }
  for(const sign of signs) {
    for(const s of signs){
      const z=sign*491,d=outer(s),x=bridgeLane(z,d)
      for(const edge of [shoulder,iron]){
        const c=edge(z,s),y=level(z,d)+6.72
        m.box(c,y*.5,z,edge===shoulder?.912:1.34,y,32.3,0x8b847c,.08,.56)
        m.box(c,y,z,2.01,.71,33.16,0xd4c0a7,.1,.59)
        m.box(c,y+.83,z-14.23*sign,2.84,2.51,2.47,0xa0988b,.12,.51)
      }
      const a=z-16.67,b=z+16.67
      m.beam([bridgeLane(a,d),level(a,d)-.77,a],[bridgeLane(b,d),level(b,d)-.77,b],10.12,.62,concrete,.09)
      const end=z+sign*15.5
      m.box(x,lower(end)+2.1,end,9.41,5.82,.32,0x101821)
    }
    for(let i=0;i<12;i++){
      const z=sign*(326+i*43),h=lower(z)-1.2
      if(h<.48)continue
      const x=bridgeLane(z,'lower')
      for(const side of signs){
        const d=outer(side),c=bridgeLane(z,d)
        // Side piers leave the centre of the street underneath open.
        m.box(c,h*.5,z,2.09,h,2.5,concrete,.12,.85)
        const k=level(z,d)-h-1
        if(Math.abs(z)>636&&k>.01)m.box(c,h+k*.5,z,2.09,k+1.3,2.5,concrete,.15,.8)
      }
      m.box(x,h-.5,z,33,1.79,2.61,blue,.12)
    }
  }
}

// A pair of ten-car services passing underneath the highway. The ends of
// both rail paths are behind the stone portals, not in mid-air.
function subway(root:Group){
  const stock=railcar(20),o=new Object3D()
  const {mesh,state}=stock
  mesh.layers.disable(1) // trains run behind two continuous trusses
  mesh.name='East River · two stainless steel trains'
  root.add(mesh)
  const portal=493
  let time=0
  return {
    update(dt:number,night:number,show:boolean){
      time+=dt
      stock.night.value=night
      mesh.visible=show
      if(!show)return
      let count=0
      for(const d of signs){
        const front=(time*16.83+(d<0?999:418))%1675-portal
        for(let j=0;j<10;j++){
          const z=(front-19.11*j)*d
          if(Math.abs(z)>portal)continue
          const rise=lower(z)
          const slope=(lower(z+5)-lower(z-5))*.1
          o.position.set(bridgeLane(z,outer(-d))-2.3*d,rise+.404,z)
          o.rotation.set(-Math.atan(slope)*d,d===1?0:Math.PI,0,'YXZ')
          o.scale.set(.98,.917,.94)
          o.updateMatrix()
          mesh.setMatrixAt(count,o.matrix)
          state.setXYZ(count++,2,j===0?1:j===9?-1:0,j)
        }
      }
      mesh.count=count
      state.needsUpdate=mesh.instanceMatrix.needsUpdate=true
    },
    dispose:stock.dispose,
  }
}

export function eastSide(root:Group){
  const bridge=new Group()
  bridge.name='Manhattan Bridge · 1909'
  bridge.position.set(manhattanSpan.x,0,manhattanSpan.z)
  bridge.rotation.y=manhattanSpan.yaw
  root.add(bridge)
  const m=new Structure()
  m.mirrorCutoff=5.53
  m.mirrorArea=6.05
  for(const z of [-tower,tower])pier(m,z)
  suspenders(m)
  viaduct(m)
  const frame=m.join(bridge),trains=subway(bridge)
  return {
    update(dt:number,night:number,high:boolean,radius:number){
      frame.light(night)
      frame.reduced(!high&&radius>370||radius>935,!high||radius>358)
      trains.update(dt,night,radius<(high?786:293))
      bridge.visible=radius<1570
    },
    dispose(){
      trains.dispose()
      frame.dispose()
      bridge.removeFromParent()
    },
  }
}
