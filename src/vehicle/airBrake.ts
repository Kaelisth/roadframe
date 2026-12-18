import { Vector2 } from 'three'

/** The same actuator drives the moulded skin, spars, brake blade, and
 * pressure drag. The two uniforms are physical travel in m and pitch
 * in radians. A speed deadband keeps the mechanism from hunting. */
export class AirBrake {
  readonly position=new Vector2()
  readonly uniform={value:this.position}
  private raised=false
  reset(){this.position.set(0,0);this.raised=false}
  update(dt:number,forward:number,braking:boolean){
    if(forward>31)this.raised=true
    else if(forward<23)this.raised=false
    // At terminal speed the foil flattens to trim drag. During braking
    // the leading edge clears the plenum before full deployment.
    const heavy=braking && forward>16
    const raised=heavy||this.raised
    const {position:p}=this
    const height=heavy?.213:raised?.173:0
    p.x+=(height-p.x)*(1-Math.exp(-dt*(heavy?19:raised?6:4.6)))
    const incidence=heavy?.787:raised?Math.max(.022,.128-.00166*Math.max(0,forward-46)):0
    const angle=incidence*Math.min(1,p.x/.125)
    p.y+=(angle-p.y)*(1-Math.exp(-dt*(heavy?15:10)))
    if(!raised&&p.x<.00005&&p.y<.00005)p.set(0,0)
    // 1/2 rho * effective projected area * Cd / mass, in road units.
    return heavy?.000294*forward*forward*Math.sin(p.y):0
  }
}

// Internal marker bytes are flat within a panel. Both materials receive
// the same pivot, including the vertex normals for the painted top.
export function wingShader(source:string){
  return source
    .replace('#include <common>',`#include <common>
      uniform vec2 uAirfoil;
      mat2 hinge(){
        float c=cos(uAirfoil.y),s=sin(uAirfoil.y);
        return mat2(c,-s,s,c);
      }`)
    .replace('#include <beginnormal_vertex>',`#include <beginnormal_vertex>
      if(panelId==11.) objectNormal.yz=hinge()*objectNormal.yz;`)
    .replace('#include <begin_vertex>',`#include <begin_vertex>
      if(panelId==11.) {
        vec2 pin=vec2(.96,2.041);
        transformed.yz=pin+hinge()*(position.yz-pin)+vec2(uAirfoil.x,0.);
      } else if(panelId==12.)transformed.y+=uAirfoil.x*smoothstep(.857,.923,position.y);`)
}
