import { wearWindow } from './crossingWear'
import { type Texture, DataTexture, LinearFilter, Vector4, type Group, type WebGLProgramParametersWithUniforms } from 'three'
import { TravellingShade } from './travellingShade'
import type { TileData } from '../map/types'

const SIZE = 384
const STEP = .375
const RANGE = STEP*SIZE/2
export interface LampField {
  root: Group
  patina?:Texture
  trees:readonly {x:number;z:number;r:number}[]
  shops?:readonly {x:number;z:number;r:number;warm:boolean;power:number}[]
  lamps?:readonly {x:number;z:number;kelvin:number;h:number;kind:number;suspended?:boolean}[]
  shade?:readonly {x:number;z:number;r:number;power:number}[]
}
type Source = { root?: Group; data?: TileData }

/**
 * One moving irradiance map shared by all plazas, walks and roads. R and G
 * carry warm/cool shop spill, B carries contact occlusion, A is lamp irradiance.
 * Nothing is rendered offscreen for this map. Its texel grid is stationary
 * between block crossings, with a guard band at its edges.
 */
export class GroundLight {
  private readonly pixels = new Uint8Array(SIZE*SIZE*4)
  readonly patina={value:null as Texture|null}
  readonly wearArea=new Vector4(0,0,0,0)
  readonly moving = new TravellingShade()
  readonly texture = new DataTexture(this.pixels,SIZE,SIZE)
  readonly chart = new Vector4(0,0,0,1)
  private valid = false

  constructor() {
    this.texture.name = 'Street lighting · spill and contact'
    this.texture.minFilter = this.texture.magFilter = LinearFilter
    this.texture.generateMipmaps = false
    this.texture.needsUpdate = true
  }

  private field?:LampField
  setField(field?:LampField) {
    this.patina.value=field?.patina??null
    if(field?.patina){
      const p=field.root.position
      wearWindow(p.x,p.z,field.root.scale.x,this.wearArea)
    }else this.wearArea.set(0,0,0,0)
    if(field===this.field)return false
    this.field=field
    this.invalidate()
    return true
  }

  private survey(field:LampField) {
    const unit=field.root.scale.x, origin=field.root.position
    const cx=(this.chart.x-origin.x)/unit,cz=(this.chart.y-origin.z)/unit,span=(RANGE+15)/unit
    for (const t of field.trees) {
      if(Math.abs(t.x-cx)>span||Math.abs(t.z-cz)>span)continue
      const x=origin.x+t.x*unit,z=origin.z+t.z*unit
      this.spot(x,z,t.r*1.62,2,119)
      this.spot(x,z,1.89,2,255)
    }
    for(const d of field.shops??[]) {
      if(Math.abs(d.x-cx)>span||Math.abs(d.z-cz)>span)continue
      this.spot(origin.x+d.x*unit,origin.z+d.z*unit,d.r*unit,d.warm?0:1,d.power)
    }
    for(const patch of field.shade??[]){
      if(Math.abs(patch.x-cx)>span||Math.abs(patch.z-cz)>span)continue
      this.spot(origin.x+patch.x*unit,origin.z+patch.z*unit,patch.r*unit,2,patch.power)
    }
    for (const l of field.lamps??[]) {
      if(Math.abs(l.x-cx)>span||Math.abs(l.z-cz)>span)continue
      const x=origin.x+l.x*unit,z=origin.z+l.z*unit
      this.spot(x,z,2.3+.97*l.h,3,l.kind===4?245:191)
      if (l.kelvin>3000) this.spot(x,z,l.h,1,61)
      if(!l.suspended)this.spot(x,z,.97,2,234)
    }
  }

  invalidate() { this.valid = false }

  /** Max-composite to avoid clipping bright corners or doubled tile borders. */
  private spot(x: number, z: number, radius: number, channel: number, strength: number) {
    const px = (x-this.chart.x)/STEP + SIZE/2 - .5, pz = (z-this.chart.y)/STEP + SIZE/2 - .5
    const r = radius/STEP, div = 1/(r*r)
    const x0 = Math.max(0, Math.ceil(px-r)), x1 = Math.min(SIZE-1, Math.floor(px+r))
    const z0 = Math.max(0, Math.ceil(pz-r)), z1 = Math.min(SIZE-1, Math.floor(pz+r))
    const pixels = this.pixels
    for (let j=z0; j<=z1; j++) {
      const row = 1-(j-pz)*(j-pz)*div
      let k = (j*SIZE+x0)*4+channel
      for (let i=x0; i<=x1; i++,k+=4) {
        const w = row-(i-px)*(i-px)*div
        if (w>0) pixels[k] = Math.max(pixels[k],strength*w*w)
      }
    }
  }

  update(x: number, z: number, sources: Iterable<Source>, buildings: boolean, enabled: boolean) {
    if (!enabled) {
      this.valid = false
      this.chart.z = 0
      return
    }
    if (this.valid && Math.abs(x-this.chart.x)<13 && Math.abs(z-this.chart.y)<13) return
    this.valid = true
    // Quantise by a whole number of texels; nearby patches need no reprojection.
    this.chart.set(Math.round(x/12)*12,Math.round(z/12)*12, .5/RANGE,this.chart.w)
    this.pixels.fill(0)
    if(this.field)this.survey(this.field)
    for (const {root,data} of sources) {
      const furniture = data?.furniture
      if (!root || !furniture) continue
      const {x:tx,z:tz} = root.position, unit = root.scale.x
      const x0 = (this.chart.x-tx)/unit, z0 = (this.chart.y-tz)/unit
      const pad = (RANGE+12)/unit
      if (x0 < -pad || z0 < -pad) continue
      const walls = furniture.frontages
      if (walls && buildings) {
        for (let i=0; i<walls.length; i+=5) {
          const ax = walls[i], az = walls[i+1], bx = walls[i+2], bz = walls[i+3]
          if (Math.min(ax,bx)>x0+pad || Math.max(ax,bx)<x0-pad ||
              Math.min(az,bz)>z0+pad || Math.max(az,bz)<z0-pad) continue
          const length = Math.hypot(bx-ax,bz-az)
          const count = Math.max(1,Math.ceil(length/.82))
          const seed = walls[i+4]
          for (let j=0; j<=count; j++) {
            const u = j/count
            const px = tx+(ax+(bx-ax)*u)*unit, pz = tz+(az+(bz-az)*u)*unit
            this.spot(px,pz,1.68,2,246)
            if (j%2===1) {
              const bay = Math.floor(j/10)+seed
              this.spot(px,pz,5.8+(bay%4)*.45, bay%3===0 ? 1 : 0, 132+(bay%6)*17)
            }
          }
        }
      }
      for (const instances of [furniture.lamps,furniture.trees,furniture.shrubs]) {
        if (!instances) continue
        for (let i=0; i<instances.length; i+=4) {
          if (Math.abs(instances[i]-x0)>pad || Math.abs(instances[i+1]-z0)>pad) continue
          const px=tx+instances[i]*unit, pz=tz+instances[i+1]*unit
          if (instances===furniture.lamps) {
            const yaw = instances[i+2]
            this.spot(px+Math.sin(yaw)*1.1,pz+Math.cos(yaw)*1.1,8.1,3,239)
            this.spot(px,pz,1.2,2,231)
          } else {
            this.spot(px,pz,(instances===furniture.trees?2.6:1.43)*instances[i+3],2,251)
          }
        }
      }
    }
    this.texture.needsUpdate = true
  }

  apply(shader: WebGLProgramParametersWithUniforms, strength: string) {
    shader.uniforms.uAmbience = {value:this.texture}
    shader.uniforms.uAmbienceChart = {value:this.chart}
    shader.uniforms.uMoving=this.moving.map
    shader.uniforms.uMovingChart=this.moving.chart
    const vary = 'varying vec4 vStreetUv; uniform vec4 uAmbienceChart; uniform vec3 uMovingChart;'
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n'+vary)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec2 surface = (modelMatrix*vec4(position,1.)).xz;
        vStreetUv.xy = (surface-uAmbienceChart.xy)*uAmbienceChart.z + .5;
        vStreetUv.zw=(surface-uMovingChart.xy)*uMovingChart.z+.5;`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n'+vary+'\nuniform sampler2D uAmbience,uMoving;')
      .replace('#include <opaque_fragment>', `
        vec2 distanceToEdge = abs(vStreetUv.xy-.5);
        float weight = (1.-smoothstep(.32,.49,max(distanceToEdge.x,distanceToEdge.y))) * (${strength});
        if (weight>.001 && uAmbienceChart.z>0.) {
          vec4 field = texture2D(uAmbience,vStreetUv.xy)*weight;
          vec3 spill = field.r*vec3(.148,.073,.032) + field.g*vec3(.048,.117,.177) + field.a*vec3(.136,.082,.044);
          outgoingLight += spill * uAmbienceChart.w * (.73+.44*diffuseColor.rgb);
          outgoingLight *= 1.-.74*field.b;
        }
        vec2 nearEdge=abs(vStreetUv.zw-.5);
        float fadeShadow=1.-smoothstep(.401,.493,max(nearEdge.x,nearEdge.y));
        if(fadeShadow>0. && uMovingChart.z>0.) {
          float passingShade=texture2D(uMoving,vStreetUv.zw).r*fadeShadow;
          outgoingLight*=1.-vec3(1.,.959,.866)*passingShade;
        }
        #include <opaque_fragment>`)
  }

  dispose() { this.moving.dispose();this.setField();this.texture.dispose() }
}
