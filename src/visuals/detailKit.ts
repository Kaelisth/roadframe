import {
  BoxGeometry, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh,
  MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, type Scene,
} from 'three'
import { StreetLettering } from './streetLettering'
import type { Sightline } from './sightline'

const capacity = 3750
const linear = new Float32Array(256)
for (let i=0; i<256; i++) linear[i] = new Color().setHex(i).b

/** One reusable instanced draw. The transformation is written directly in
 * column-major order. +Z is the outside of a facade, +X is its local right.
 * Rebuilds replace a prefix, never an in-use WebGLBuffer. */
export class DetailKit {
  readonly signs = new StreetLettering()
  private readonly geometry = new BoxGeometry()
  private readonly material = new MeshStandardMaterial({ roughness:.61, metalness:.11 })
  private readonly depth = new MeshDepthMaterial({depthPacking:RGBADepthPacking})
  readonly mesh = new InstancedMesh(this.geometry,this.material,capacity)
  private readonly finishes = new InstancedBufferAttribute(new Float32Array(capacity*3),3)
  readonly night = {value:1}
  private x = 0
  private z = 0
  private nx = 0
  private nz = 1

  constructor(scene: Scene, sightline: Sightline) {
    const { mesh, geometry, material } = this
    mesh.name = 'Street crafts'
    mesh.count = 0
    mesh.frustumCulled = false
    mesh.layers.enable(1)
    mesh.receiveShadow = mesh.castShadow = true
    mesh.customDepthMaterial = this.depth
    mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(capacity*3),3).setUsage(DynamicDrawUsage)
    geometry.setAttribute('instanceFinish',this.finishes.setUsage(DynamicDrawUsage))
    material.name = 'Metalwork, local signage and architectural trim'
    material.onBeforeCompile = shader => {
      shader.uniforms.uLettering = { value:this.signs.texture }
      shader.uniforms.uDetailNight = this.night
      const varying = 'varying vec2 vInk; flat varying vec3 vTrim;'
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 instanceFinish;\n'+varying)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vTrim = instanceFinish;
          if (normal.z < .98) vTrim.z = -1.;
          vInk = (vec2(mod(vTrim.z,2.),7.-floor(vTrim.z*.5))+
            clamp(uv,vec2(.006,.022),vec2(.994,.978))) * vec2(.5,.125);`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uLettering;\nuniform float uDetailNight;\n'+varying)
        .replace('#include <color_fragment>', `#include <color_fragment>
          if (vTrim.z >= 0.) diffuseColor.rgb *= texture2D(uLettering,vInk).rgb;`)
        .replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
          roughnessFactor = .76-.51*vTrim.x;`)
        .replace('#include <metalnessmap_fragment>',`#include <metalnessmap_fragment>
          metalnessFactor = vTrim.x * .74;`)
        .replace('#include <emissivemap_fragment>',`#include <emissivemap_fragment>
          totalEmissiveRadiance += diffuseColor.rgb * vTrim.y * mix(.038,1.,uDetailNight);`)
      sightline.apply(shader,true)
    }
    scene.add(mesh)
  }

  get available() { return capacity-this.mesh.count }

  begin() {
    this.mesh.count = 0
    this.signs.begin()
  }

  grade?:import('../map/grade').Grade
  private datum=0
  frame(x: number, z: number, nx: number, nz: number,datum?:number) {
    this.datum=datum??this.grade?.elevation(x,z)??0
    this.x=x; this.z=z; this.nx=nx; this.nz=nz
  }

  /** Sloped canopies rotate around the local long axis. Canted beams and
   * handrails rotate in the plane of the facade. */
  box(u: number, y: number, v: number, width: number, height: number, depth: number, color: number,
    metal = 0, emit = 0, slot = -1, pitch = 0, roll = 0) {
    if (this.mesh.count >= capacity) return
    const i = this.mesh.count++, index = i*16
    const m = this.mesh.instanceMatrix.array
    const c = this.nz, s = this.nx
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll)
    // R_y * R_z * R_x * S
    m[index] = c*cr*width
    m[index+1] = sr*width
    m[index+2] = -s*cr*width
    m[index+4] = (s*sp-c*sr*cp)*height
    m[index+5] = cr*cp*height
    m[index+6] = (c*sp+s*sr*cp)*height
    m[index+8] = (s*cp+c*sr*sp)*depth
    m[index+9] = -cr*sp*depth
    m[index+10] = (c*cp-s*sr*sp)*depth
    m[index+12] = this.x+c*u+s*v
    m[index+13] = y+this.datum
    m[index+14] = this.z-s*u+c*v
    m[index+15] = 1
    const colors = this.mesh.instanceColor!.array
    colors[i*3] = linear[(color>>16)&255]
    colors[i*3+1] = linear[(color>>8)&255]
    colors[i*3+2] = linear[color&255]
    this.finishes.setXYZ(i,metal,emit,slot)
  }

  commit() {
    const n = this.mesh.count
    this.mesh.visible = n > 0
    if (!n) return
    for (const a of [this.mesh.instanceMatrix,this.mesh.instanceColor!,this.finishes]) {
      a.clearUpdateRanges()
      a.addUpdateRange(0,n*a.itemSize)
      a.needsUpdate=true
    }
  }

  dispose() {
    this.mesh.removeFromParent()
    this.mesh.dispose()
    this.signs.dispose()
    this.geometry.dispose()
    this.material.dispose()
    this.depth.dispose()
  }
}
