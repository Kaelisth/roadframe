import { Group,type Camera,type WebGLProgramParametersWithUniforms } from 'three'
import { alignment,cableAxis } from '../../map/daiba'
import { Structure,signs,type Point3 } from '../structure'
import { distantClip } from '../harbour/fabric'

import { longFittings } from '../pages'
import { mountainHaze } from '../aerial'
import { silhouettes } from './landmarks'
import { operations } from './quays'

const yaw=Math.atan2(cableAxis.tx,cableAxis.tz)
const cap=Math.hypot(530.432,207.826)*.5
const span=399.2
const enamel=0xf1f3ef,porcelain=0xd7dedb,plate=0x9eafb6,steel=0x677f8c
const mint=0x639691,iron=0x35495c,seal=0x2d3438,beacon=0xff240d
const ochre=0xf69c24
const z=(u:number)=>58.1777-u*u*.0000417

export function at(u:number,v:number,h:number):Point3{
  const p=alignment(u,v)
  return [p.x,h,p.z]
}

export function mainCable(u:number){
  const x=Math.abs(u)
  if(x<cap)return 63.54+57.31*(x/cap)**2
  const t=(x-cap)/(span-cap)
  return 120.85-77.72*t+12.548*t*t
}

function build(m:Structure){
  function box(s:number,x:number,h:number,w:number,y:number,d:number,c:number,e=0,finish=0){
    m.box(...at(s,x,h),w,y,d,c,e,finish,yaw)
  }
  function beaconPost(s:number,x:number,h:number,r=.45){
    m.post(...at(s,x,h+.087),r+.18,.195,plate)
    m.post(...at(s,x,h+.338),r,.334,beacon,12)
    m.post(...at(s,x,h+.549),r+.055,.087,iron)
  }
  // Concrete caissons, tapered white legs, recessed webs, inspection
  // balconies and the clear opening beneath the upper transverse box.
  for(const dir of signs){
    const u=dir*cap,foot=z(u)-12.8
    box(u,0,-2.4,57,6.2,26.4,0x535e65)
    box(u,0,1.33,53.43,3.2,22.1,plate)
    box(u,0,2.97,53.77,.53,22.42,porcelain)
    box(u,0,foot,43.5,4.92,9.64,plate,.07)
    for(const j of signs){
      box(u,j*18.6,4.59,9.15,3.05,12.7,porcelain)
      box(u,j*18.6,6.34,8.32,.48,11.23,plate)
      for(let i=0;i<11;i++){
        const d=(i-5)*4.85
        box(u+11.24*j,d,-.82,1.3,4.9,.7,seal)
        box(u+11.64*j,d,1.27,.79,.31,.17,ochre)
      }
      const l=(h:number)=>(18.96-.0301*h)*j
      function leg(a:number,b:number,thick:number,depth:number,c:number,glow:number){
        // Beam width is transverse to the leg inclination. The small
        // plan offset makes the wide face parallel to the bridge axis.
        m.beam(at(u,l(a),a),at(u,l(b),b),depth,thick,c,glow)
      }
      leg(6.55,46.12,5.69,7.77,0xb9c7ca,.1)
      leg(44.4,84.27,4.51,6.29,porcelain,.21)
      leg(84.1,122.85,3.98,5.32,enamel,.23)
      for(const [low,hi,d,w] of [[7,44.85,7.77,5.69],[44.7,84.21,6.29,4.51],[84.2,122.93,5.32,3.98]]){
        for(const end of signs){
          const s=u+end*d*.502
          m.beam(at(s,l(low),low),at(s,l(hi),hi),.113,w*.66,plate,.141)
          for(const r of signs){
            const side=r*w*.386
            m.beam(at(s,l(low)+side,low),at(s,l(hi)+side,hi),.246,.123,enamel,.295)
          }
          for(let i=low+2.43;i<hi;i+=2.86)box(s,l(i),i,w-.12,.061,.207,0x778e9a,.041)
        }
      }
      for(const h of [45.12,84.26,116.91,122.62]){
        const w=h<80?5.33:4.79
        box(u,l(h),h,w,.62,w+1.39,enamel,.188)
        for(const r of signs){
          const s=u+r*(w*.5+1.1)
          box(s,l(h),h+.19,w+.43,.18,.89,plate)
          box(s,l(h),h+1.27,w+.46,.112,.106,porcelain)
          for(let i=-2;i<=2;i++)box(s,l(h)+i,h+.697,.067,1.06,.081,plate)
          box(s,l(h),h+.59,w*.57,.19,.24,0xfff4d8,3.85)
        }
      }
      box(u,j*15.23,119.79,4.05,6.79,5.28,enamel,.207)
      box(u,j*15.23,123.19,4.53,.289,5.55,porcelain,.16)
      box(u,j*15.23,123.5,2.66,.438,3.53,plate)
      beaconPost(u,j*15.23,123.719,.75)
      m.post(...at(u+.67,j*14.06,125.1),.092,3.27,steel)
    }
    box(u,0,120.48,28.2,4.78,5.13,porcelain,.225)
    box(u,0,122.97,30,.354,5.48,enamel,.289)
    box(u,0,117.876,27.2,.527,5.24,plate,.189)
    for(const q of signs){
      box(u+q*2.58,0,119.27,26.85,.182,.286,enamel,.629)
      box(u+q*2.62,0,118.163,28,.16,.174,0xfff1d6,1.62)
      m.beam(at(u,q*13.21,112.52),at(u,q*8.68,118.56),4.94,1.3,enamel,.267)
      box(u,q*10.76,118.11,5.55,1.96,4.811,porcelain,.214)
      for(let j=0;j<13;j++){
        const x=1.773*(j-6)
        box(u+2.593*q,x,120.96,.15,3.23,.168,enamel,.261)
      }
      box(u,q*13.48,42,1.93,1.91,5.65,steel,.07)
    }
    // Anchorage housings flank both carriageways. The rail passage
    // remains clear under the crown of the bridge.
    const end=dir*span
    box(end,0,15.94,39.51,39.04,26.47,0xb5b7af,.046)
    box(end,0,36.93,42.07,6.07,28.5,plate)
    for(const j of signs){
      box(end,j*17.27,46.081,6.1,16.53,24.02,porcelain,.165)
      box(end,j*17.26,54.51,6.57,.422,24.49,enamel,.112)
      box(end,j*17.2,55.1,5.15,.99,16.19,0x768c94)
      beaconPost(end+dir*6.55,j*17.94,55.64)
      for(let k=-4;k<=4;k++){
        box(end+k*2.58,j*20.42,44.94,.32,18.52,.177,enamel)
        box(end+k*2.58,j*20.381,52.08,1.41,.89,.137,iron,.137)
      }
    }
  }
  for(const side of signs){
    const cable=(u:number,offset=0)=>at(u,side*15.17+offset,mainCable(u))
    // Cable clamps have two parallel suspenders and a shared pin at the
    // deep deck girder. The side spans stop at the anchorage saddles.
    const steps=56
    for(let i=-steps;i<steps;i++){
      const a=span*i/steps,b=span*(i+1)/steps
      m.rod(cable(a),cable(b),.853,porcelain,.39)
      m.rod(at(a,side*15.17,mainCable(a)+.577),at(b,side*15.17,mainCable(b)+.577),.06,steel)
      const c=a+.126
      m.rod(cable(c-.28),cable(c+.28),.99,plate,.103)
      // LED marker colours are fixed to their cable station. They
      // remain stable through an origin shift or changing camera.
      const bulb=i< -13?0x7bd8ff:i<9?0xf2fff6:i<33?0xffd17b:0xff6543
      m.post(...at(a,side*15.17,mainCable(a)+.676),.386,.345,bulb,8.67)
      if(i%2||Math.abs(Math.abs(a)-cap)<4||i===-steps)continue
      const lower=z(a)-1.02
      for(const t of signs){
        m.rod(at(a+t*.303,side*15.17,lower),cable(a+t*.303),.107,plate,.206)
        m.post(...at(a+t*.303,side*15.17,lower+.62),.21,1.48,steel)
      }
      box(a,side*14.22,lower,2.72,.62,1.32,porcelain,.173)
      box(a,side*15.17,lower+.08,.565,.87,1.42,steel)
      for(let h=lower+13;h<mainCable(a)-3;h+=12.8)box(a,side*15.17,h,.185,.138,.857,steel)
    }
    // Warren truss: portals carry the promenade outside the lower deck.
    for(let j=-32;j<32;j++){
      const s=span*j/32,t=s+span/32,mid=(s+t)*.5
      const chord=side*13.894
      const p=(k:number,h:number)=>at(k,chord,z(k)+h)
      for(const [h,w,d,c] of [[-1.33,.862,1.319,plate],[-10.,.878,1.79,steel],[-.645,1.098,.216,enamel],[-9.152,1.08,.187,porcelain]]){
        m.beam(p(s,h),p(t,h),w,d,c,.125)
      }
      for(const i of signs){
        m.beam(p(mid,-1.39),p(i<0?s:t,-9.56),.368,.461,porcelain,.197)
        m.beam(p(mid,-1.39),p(i<0?s:t,-9.56),.518,.136,enamel,.21)
      }
      box(s,chord,z(s)-5.526,.496,8.5,.452,porcelain,.181)
      box(s,chord,z(s)-9.178,.71,1.15,1.17,plate)
      box(mid,chord,z(mid)-1.65,.693,1.22,1.168,plate,.134)
      box(s,side*7.55,z(s)-1.46,15.04,.795,.647,plate)
      box(s,side*8.47,z(s)-10.856,16.81,.581,.577,steel)
      for(const y of [-8.675,-7.149,-6.46]){
        const edge=side*16.07
        m.beam(at(s,edge,z(s)+y),at(t,edge,z(t)+y),.146,.113,porcelain,.193)
      }
      for(let k=0;k<4;k++){
        const u=s+k*(t-s)/4
        box(u,side*16.07,z(u)-7.757,.114,2.846,.114,plate)
      }
      m.beam(at(s,side*15.003,z(s)-9.59),at(t,side*15.003,z(t)-9.59),2.404,.456,plate)
      m.beam(at(s,side*14.97,z(s)-.214),at(t,side*14.97,z(t)-.214),.18,.247,mint,.626)
      box(mid,side*14.06,z(mid)-1.328,.99,.419,1.459,0xffd89a,2.63)
    }
  }
}

function flood(clock:{value:number}){
  return (shader:WebGLProgramParametersWithUniforms)=>{
    shader.uniforms.bayTime=clock
    shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',distantClip)
    shader.fragmentShader='uniform float bayTime;\n'+shader.fragmentShader.replace('#include <emissivemap_fragment>',`
      #include <emissivemap_fragment>
      if(vFramePos.y>43.&&length(vFramePos.xz)<488.){
        float y=clamp((vFramePos.y-51.)/68.,0.,1.);
        vec3 bottomGlow=vec3(.079,.491,.893);
        vec3 topGlow=vec3(1.,.709,.338);
        vec3 edge=mix(bottomGlow,topGlow,smoothstep(.18,.92,y));
        vec3 front=mix(edge,vec3(.67,.842,1.),.78*(1.-abs(y*2.-1.)));
        float flood=(.169+.52*pow(abs(y-.515)*1.8,2.))*(1.-.44*vPlane);
        totalEmissiveRadiance+=front*diffuseColor.rgb*uFloodlights*flood;
      }
      if(vFinish.y< -1.5){
        vec2 v=vec2(dot(vFramePos.xz,vec2(.771,-.637))*.459,vFramePos.y*.26);
        vec2 aa=clamp(fwidth(v),.01,.53);
        vec2 cuts=smoothstep(vec2(.039)-aa,vec2(.056)+aa,abs(fract(v)-.5));
        totalEmissiveRadiance+=vec3(.63,.776,.89)*uFloodlights*cuts.x*cuts.y*smoothstep(.23,.87,fleck(floor(v)));
      }
      if(vFinish.x>10.){
        float pulse=smoothstep(.13,.72,sin(bayTime*3.3));
        totalEmissiveRadiance+=diffuseColor.rgb*uFloodlights*(.79+10.*pulse);
      }
    `).replace(mountainHaze,`
      #ifdef USE_FOG
        float extinction=fogDensity*mix(.148,.063,smoothstep(500.,1300.,length(vFramePos.xz)));
        float wet=max(.0,fogDensity-.00416);
        gl_FragColor.rgb=mix(fogColor,gl_FragColor.rgb,exp(-max(.0,vFogDepth)*(extinction+wet*.447)));
      #endif
    `)
  }
}
export function spanModel(root:Group,clock:{value:number}){
  const m=new Structure()
  build(m)
  silhouettes(m)
  operations(m)
  const parts=m.join(root,true,flood(clock),'rainbow-bridge')
  const page=parts.batches.map(longFittings)
  let high=true
  return {
    prepareView(camera:Camera){for(const fit of page)fit(camera,high)},
    update(night:number,fine:boolean){high=fine;parts.light(night)},
    dispose:parts.dispose,
  }
}
