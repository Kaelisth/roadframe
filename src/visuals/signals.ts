import {
  BoxGeometry, BufferGeometry, Color, Vector4, CylinderGeometry, MeshLambertMaterial,
} from 'three'
import { rhythm } from '../map/square'
import { signalCycle } from '../map/crossings'
import { colored, merge } from './shapes'

/** Cantilevered urban signal; the +Z axis faces towards the carriageway.
 * Both approaches share one set of castings and emissive LED lenses. */
type Layout='horizontal'|'yellow'|'slim'
function mast(layout:Layout='horizontal') {
  const parts: BufferGeometry[] = []
  const steel = new Color('#62747d'), dark = new Color('#212e38')
  const arm = (g: BufferGeometry, color=steel) => parts.push(colored(g,color))
  function panel(x:number, y:number, z:number, w:number,h:number,d:number, color=steel) {
    arm(new BoxGeometry(w,h,d).translate(x,y,z),color)
  }
  const post = (top: number, base: number, height: number, y: number, color=steel) =>
    arm(new CylinderGeometry(top,base,height,8).translate(0,y,0),color)
  post(.091,.137,5.79,2.89)
  post(.17,.21,.48,.238,dark)
  post(.118,.118,.075,5.79)
  if (layout==='horizontal') for (const h of [.55,.78,1.02]) post(.157,.155,.11,h,new Color(0xe0aa4d))
  panel(0,1.81,-.10,.31,.55,.3,dark)
  panel(.008,1.81,-.152,.326,.404,.166)
  // Keep the local +X approach axis and the same channel identifiers.
  // Different lamp castings cannot change a driver's signal phase.
  const green = new Color().setRGB(.17,6.1,3.64)
  const red = new Color().setRGB(5.3,.13,.074)
  const amber = new Color().setRGB(6.4,2.7,.05)
  if(layout!=='horizontal') {
    const us=layout==='yellow'
    const pearl=new Color(0xf7f1e2),enamel=new Color(us?0xf7ad24:0x28352f),black=new Color(0x121b1c)
    const span=us?2.91:1.35
    panel(0,5.521,span*.5,.127,.134,span+.41)
    panel(0,5.532,span,.186,.212,.239,dark)
    arm(new CylinderGeometry(.043,.043,1.72,5).rotateX(.988).translate(0,5.052,.744))
    panel(0,4.68,span,.266,1.539,.533,enamel)
    for (const d of [-1,1]) {
      panel(d*.14,4.68,span,.048,1.452,.464,black)
      for(let j=0;j<3;j++){
        const y=5.157-j*.477
        arm(new CylinderGeometry(.193,.195,.056,10).rotateZ(Math.PI*.5).translate(d*.188,y,span),enamel)
        arm(new CylinderGeometry(.148,.148,.044,12).rotateZ(Math.PI*.5).translate(d*.229,y,span),[red,amber,green][j])
        // Three-sided sun hoods, with a recessed lamp visible head on.
        panel(d*.281,y+.197,span,.243,.036,.395,enamel)
        for(const s of [-1,1])panel(d*.265,y+.097,span+s*.179,.19,.199,.036,enamel)
      }
      if(us){
        panel(d*.129,3.332,.402,.098,.411,.655,black)
        for(const j of [0,1]) {
          panel(d*.195,3.324,.277+j*.237,.023,.066,.273,pearl)
          panel(d*.196,3.324,.582,.024,.176,.083,pearl)
        }
      }
    }
    panel(0,2.39,.356,.47,.584,.401,enamel)
    panel(0,2.391,.563,.429,.525,.046,black)
    for (const j of [0,1])arm(new CylinderGeometry(.084,.084,.035,9).rotateX(Math.PI/2).translate(0,2.513-j*.25,.599),j?green:red)
    return merge(parts)
  }
  panel(0,5.428,1.28,.13,.127,2.765)
  arm(new CylinderGeometry(.042,.042,1.2,5).rotateX(1.097).translate(0,5.14,.515))
  panel(0,5.21,1.355,.10,.51,.1)
  panel(0,5.21,2.35,.10,.51,.1)
  panel(0,4.94,1.84,.28,.528,1.665,dark)
  const rim = new Color(0x152332)
  for (const side of [-1,1]) {
    panel(side*.145,4.94,1.84,.028,.477,1.602,new Color(0x081017))
    for (let i=-1; i<=1; i++) {
      const z = 1.84 + .51*i
      const lens = new CylinderGeometry(.179,.179,.056,12).rotateZ(Math.PI*.5).translate(side*.189,4.927,z)
      arm(lens, i===side ? green : i===0 ? amber : red)
      panel(side*.245,5.146,z,.245,.049,.409,rim)
    }
    // Wayfinding sign. Its white chevron is made from two stamped slats.
    panel(side*.106,3.65,.32,.046,.70,.805,new Color('#2d63a4'))
    for (const dir of [-1,1]) {
      arm(new BoxGeometry(.024,.078,.46).rotateX(dir*.785)
        .translate(side*.144,3.65,.32+dir*.142),new Color(0xf9faf7))
    }
  }
  panel(0,2.408,.147,.311,.59,.28,dark)
  arm(new CylinderGeometry(.091,.091,.024,9).rotateX(Math.PI/2).translate(0,2.54,.296),red)
  arm(new CylinderGeometry(.091,.091,.024,9).rotateX(Math.PI/2).translate(0,2.271,.296),green)
  return merge(parts)
}

export function crossingSignals() {
  const material = new MeshLambertMaterial({vertexColors:true})
  const seconds = {value:0}
  const square={value:new Vector4(0,0,0,0)}
  material.name='Crossing signals'
  material.onBeforeCompile = shader => {
    shader.uniforms.signalTime=seconds
    shader.uniforms.uSquare=square
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float signalTime; uniform vec4 uSquare;')
      .replace('#include <color_vertex>', `#include <color_vertex>
        if (max3(color)>2.) {
          vec2 axis=abs(instanceMatrix[0].xz);
          float phase=mod(signalTime+(axis.x>=axis.y ? 0. : ${signalCycle.half}.),${signalCycle.cycle}.);
          vec2 at=((modelMatrix*instanceMatrix[3]).xz-uSquare.xy)/max(.001,uSquare.z);
          bool plaza=uSquare.z>0. && at.x>=-34. && at.x<=43. && at.y>=-25. && at.y<=22.;
          float now=mod(uSquare.w,${rhythm.period}.);
          if (plaza) phase=mod(now+(axis.x>=axis.y ? 0. : ${rhythm.period-rhythm.vertical}.),${rhythm.period}.);
          bool amber=color.g>2. && color.r>2.;
          bool green=color.g>2. && !amber;
          bool on;
          if (position.y<3.) {
            bool walk=phase>=${signalCycle.half+1}. && phase<${signalCycle.half+signalCycle.green-1}.;
            if (plaza) {
              walk=now>=${rhythm.start}. && now<${rhythm.end}.;
              on=walk==green && (!walk || now<${rhythm.flash}. || fract(now*1.5)<.55);
            } else on=walk==green;
          } else {
            on=green ? phase<${signalCycle.green}. :
              amber ? phase>=${signalCycle.green}. && phase<${signalCycle.green+signalCycle.yellow}. :
              phase>=${signalCycle.green+signalCycle.yellow}.;
          }
          if(signalTime<0.)on=position.y<3.?!green:amber&&fract(-signalTime)<.52;
          if (!on) vColor.rgb=.007*color+vec3(.01);
        }`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      if (max3(vColor.rgb)>2.) {
        totalEmissiveRadiance += vColor.rgb;
        diffuseColor.rgb *= .08;
      }`)
  }
  let layout:Layout='horizontal',geometry=mast(layout)
  return {
    get geometry(){return geometry},material,seconds,square,
    setRegion(country:string) {
      const next=country==='US'?'yellow':country==='FR'?'slim':'horizontal'
      if (layout===next) return
      geometry.dispose()
      layout=next
      geometry=mast(next)
    },
  }
}
