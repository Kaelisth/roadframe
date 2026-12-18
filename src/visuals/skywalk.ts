import { Group,type Camera } from 'three'
import { expressWorks } from './shutoWorks'
import { Structure } from './structure'

const steel=0x566672,chrome=0xb8bec4,zinc=0x8d999c,glass=0x243947,concrete=0x9ba099,ink=0x1d252c
const white=0xffeac6,red=0xfd4638,umber=0xbf9c6d

function pavement(){
  const lamps:{x:number;z:number;h:number;kind:number;kelvin:number;suspended:boolean}[]=[]
  const shade:{x:number;z:number;r:number;power:number}[]=[]
  return {lamps,shade}
}

/** Cross-girders, continuous deck soffit, service channels and columns.
 * Both alignments run through the centres of the measured end sections.
 * The end portals span both directions of traffic. */
function spans(s:Structure,{lamps,shade}:ReturnType<typeof pavement>){
  for(const [x,z,ex,ez,w,h,step,rail] of [
    [135.7,74.1,227.5,41.65,21.22,7.82,3.08,true],
    [185.10,87.15,232.40,64.25,10.52,8.29,2.17,false],
  ] as const){
    const length=Math.hypot(ex-x,ez-z),n=Math.round(length/step)
    // Project the undercroft into the existing moving irradiance field.
    const dx=(ex-x)/length,dz=(ez-z)/length
    const at=(u:number,v:number)=>({x:x+u*dx-v*dz,z:z+u*dz+v*dx})
    s.site(x,z,Math.atan2(z-ez,ex-x),()=>{
      s.box(length/2,h-.22,0,length,.68,w,concrete)
      for(let j=1;j<n;j++){
        const u=length*j/n
        shade.push({...at(u,0),r:w*.81,power:91})
        s.box(u,h-.78,0,.21,.58,w-.41,steel)
        s.box(u,h-1.04,0,.39,.087,w-.4,zinc)
        if(rail&&j%2===0){
          for(const sign of [-1,1]){
            s.box(u+.23,h-.66,sign*w*.293,.17,.078,3.52,white,1.93)
            lamps.push({...at(u+.23,sign*w*.293),h:h-1,kind:3,kelvin:3610,suspended:true})
          }
        }
      }
      for(const sign of [-1,1]){
        const side=sign*w*.5
        s.box(length*.5,h-.094,side,length,1.37,.36,rail?steel:chrome)
        s.box(length*.5,h-.659,side+sign*.068,length,.14,.43,chrome)
        s.box(length*.5,h+.344,side+sign*.184,length,.114,.059,rail?0xf9ca7c:0xdff1fb,.43)
        for(let i=1;i<5;i++)s.box(length*.5,h-.74,side*i*.18,length,.25,.13,rail?0x727a7d:zinc)
        if(!rail){
          s.box(length*.5,h+2.63,side,length,4.5,.25,glass,0,-1)
          s.box(length*.5,h+4.97,side,length,.247,.51,zinc)
          s.box(length*.5,h+4.69,side+sign*.16,length,.054,.11,white,2.4)
          s.box(length*.5,h+1.3,side+sign*.164,length,.148,.12,chrome)
          for(let i=0;i<n;i++){
            const d=length/n,u=d*(i+.5)
            const tint=(i*7%11)<4?0x456879:0x344c62
            s.box(u,h+3.,side+sign*.145,d-.1,3.26,.05,tint,.18, -1)
            s.box(u-d*.5,h+2.55,side+sign*.173,.128,4.27,.177,chrome)
            s.box(u,h+4.32,side+sign*.195,d*.77,.069,.042,white,(i*7%11)<4?1.9:1.16)
            if(i%3===0)s.beam([u-d*.49,h+1.42,side+sign*.224],[u+d*.49,h+4.57,side+sign*.224],.119,.083,chrome)
          }
        }else{
          for(let i=1;i<n;i++)s.box(i*length/n,h-.03,side+sign*.205,.088,1.23,.074,zinc)
          s.box(length*.5,h+1.18,side+sign*.19,length,.18,.24,concrete)
        }
      }
      const supports=rail?[5.6,24.9,43.76,length-3.04]:[1.9,length-1.93]
      for(const u of supports){
        s.box(u,h-1.19,0,1.74,1.22,w+.31,concrete)
        for(const sign of [-1,1]){
          const v=sign*w*.33
          shade.push({...at(u,v),r:2.52,power:247})
          s.post(u,(h-1.45)/2,v,1.37,h-1.46,concrete)
          s.post(u,.59,v,1.62,.63,steel)
          s.post(u,.98,v,1.48,.127,0xe4aa4d,.09)
          s.post(u,h-1.93,v,1.71,.42,zinc)
        }
      }
      for(let j=0;j<3;j++)s.box(length/2,h-.56,j*.28-.28,length,.16,.16,zinc)
    })
  }
}

/** A pair of parked low-floor city buses. Every glass panel, seat rail,
 * tyre, roof vent, mirror and folded door joins the station's two shared
 * instance buffers. These are scenery behind the boarding kerb. */
function cityBus(s:Structure,x:number,z:number,yaw:number,route:number){
  const teal=route?0x258960:0x276193
  s.site(x,z,yaw,()=>{
    s.box(0,.365,0,10.59,.06,2.33,0x2a3138)
    s.box(0,1.132,0,10.32,.706,2.46,0xf2efe0)
    s.box(0,2.254,0,10.36,1.66,2.434,ink)
    s.box(0,3.22,0,10.26,.32,2.47,0xe3e5dd)
    s.box(-.813,3.504,0,3.72,.267,1.97,chrome)
    s.box(3.23,3.422,0,1.48,.116,1.37,chrome)
    s.box(-4.12,3.416,0,1.04,.119,.892,steel)
    for(const sign of [-1,1]){
      s.post(-1.49+sign*.839,3.638,0,1.074,.069,steel)
      for(let k=-3;k<=3;k++)s.box(-1.49+sign*.839,3.68,k*.109,.815,.041,.034,zinc)
      const side=sign*1.234
      s.box(0,.811,side,10.32,.187,.058,teal)
      s.box(0,1.287,side,10.32,.252,.052,teal)
      s.box(0,1.462,side,10.32,.085,.05,0xe5ab43)
      s.box(0,3.257,side,10.25,.105,.047,teal)
      for(let k=0;k<9;k++){
        const u=1.118*(k-4)
        const door=sign<0&&(k===3||k===8)
        if(door){
          for(const d of [-1,1]){
            s.box(u+d*.26,1.997,side,.5,2.341,.116,ink)
            s.box(u+d*.26,2.11,side-.079,.382,1.85,.06,glass,.091,-1)
            s.box(u+d*.384,1.49,side-.124,.035,.809,.045,umber)
          }
        }else{
          s.box(u,2.298,side,1.052,1.32,.055,k%3===0?0x34495e:0x263c4c,.14,-1)
          s.box(u,2.901,side+sign*.03,.894,.045,.035,white,.81)
          s.box(u,2.347,side+sign*.026,1.054,.039,.042,ink)
        }
      }
      for(const u of [-3.18,3.35]){
        s.rod([u,.913,side-sign*.39],[u,.913,side+sign*.093],1.091,ink)
        s.rod([u,.913,side+sign*.081],[u,.913,side+sign*.14],.671,zinc)
        s.rod([u,.913,side+sign*.124],[u,.913,side+sign*.154],.343,steel)
      }
      s.box(5.185,2.218,sign*.563,.078,1.35,1.063,0x354d66,.23,-1)
      s.box(5.198,1.122,sign*.911,.095,.192,.431,white,.51)
      s.box(-5.164,1.325,sign*1.072,.117,.65,.161,red,1.18)
      s.box(-5.228,1.6,sign*.942,.045,.122,.176,0xffb15b,.61)
      s.box(5.122,2.79,side,.12,.089,.68,ink)
      s.box(5.128,2.543,sign*1.527,.182,.519,.18,ink)
    }
    s.box(5.2,1.384,0,.111,.159,2.36,teal)
    s.box(5.246,3.041,0,.129,.385,1.95,ink)
    s.box(5.32,3.039,-.655,.053,.193,.43,teal,.88)
    for(let j=0;j<6;j++){
      s.box(5.324,3.043,-.291+j*.194,.021,j%2?.111:.176,.132,0xffc384,1.13)
      s.box(-5.215,1.12+j*.119,0,.048,.049,1.43,steel)
    }
    s.box(-5.26,1.284,0,.044,.163,.381,0x196447)
  })
}

export function skywalk(root:Group){
  const fixed=new Structure()
  fixed.mirrorArea=.81
  fixed.mirrorCutoff=1.86
  const field=pavement()
  spans(fixed,field)
  expressWorks(fixed)
  for(const [x,z,yaw,route] of [[151.6,27.54,.32,1],[164.6,35.11,Math.PI+.324,0]]){
    cityBus(fixed,x,z,yaw,route)
    for(let u=-4.42;u<4.64;u+=.81){
      field.shade.push({x:x+u*Math.cos(yaw),z:z-u*Math.sin(yaw),r:2.46,power:245})
    }
  }
  for(const [x,z]of [[149.5,22.2],[166.7,16.8]]){
    for(const u of [-3.78,0,3.78]){
      field.lamps.push({x:x+u*.95,z:z-u*.315,h:3,kind:3,kelvin:3570,suspended:true})
    }
    fixed.site(x,z,.321,()=>{
      fixed.box(0,3.293,0,11.8,.151,2.57,0xa5b3b1)
      fixed.box(0,3.168,1.276,11.79,.169,.063,0x136159)
      for(let i=0;i<4;i++){
        const u=-5.625+i*3.75
        fixed.post(u,1.85,-.717,.132,2.98,steel)
        fixed.box(u,3.138,0,.11,.14,2.49,steel)
        if(i<3)fixed.box(u+1.864,3.129,.49,2.7,.066,.091,white,2.4)
      }
      fixed.box(0,.814,-.308,5.8,.123,.502,umber)
      fixed.box(0,1.123,-.58,5.8,.464,.098,umber)
    })
  }
  const parts=fixed.join(root)
  let high=true
  return {
    ...field,
    update(night:number,fine:boolean){
      parts.light(.074+.926*night)
      high=fine
    },
    prepareView(camera:Camera){
      const e=camera.matrixWorld.elements
      const x=(e[12]-root.position.x)/root.scale.x,z=(e[14]-root.position.z)/root.scale.z
      const d=Math.min(Math.hypot(x-185,z-51,e[13]*.65),
        Math.hypot(z-Math.max(141,259-x*.43),e[13]*.9))
      parts.reduced(!high&&d>248,d>(high?261:141))
    },
    dispose(){parts.dispose()},
  }
}
