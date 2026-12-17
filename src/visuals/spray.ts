import {
  BufferAttribute, BufferGeometry, DynamicDrawUsage, Points, ShaderMaterial, Vector2, Vector3, type Scene,
} from 'three'

const capacity = 196
const life = .40

/** Fine droplets and diffuse spray share one point draw. Each particle
 * leaves the contact patch in world space, including through steering and
 * origin changes. Preallocated state is reused until the road dries. */
export class TireSpray {
  private readonly xyz = new Float32Array(capacity * 3)
  private readonly motion = new Float32Array(capacity * 3)
  private readonly age = new Float32Array(capacity).fill(life)
  private readonly details = new Float32Array(capacity * 3)
  private readonly positions = new BufferAttribute(this.xyz,3).setUsage(DynamicDrawUsage)
  private readonly variation = new BufferAttribute(this.details,3).setUsage(DynamicDrawUsage)
  private readonly last = new Vector3()
  private index = 0
  private remainder = 0
  private seed = 129911
  private attached = false
  private dry=false
  readonly points: Points<BufferGeometry,ShaderMaterial>

  constructor(scene: Scene) {
    const geometry = new BufferGeometry()
    geometry.setAttribute('position',this.positions)
    geometry.setAttribute('variation',this.variation)
    const material = new ShaderMaterial({
      transparent:true, depthWrite:false,
      uniforms: { height: {value:1}, night: {value:1} },
      vertexShader: `
        uniform float height;
        attribute vec3 variation;
        varying vec3 v;
        void main() {
          vec4 eye = modelViewMatrix*vec4(position,1.);
          gl_Position = projectionMatrix*eye;
          float px = height*.5*projectionMatrix[1][1]/max(.4,-eye.z);
          gl_PointSize = clamp(px*variation.x,1.,128.);
          v = variation;
          v.y *= smoothstep(.58,1.4,-eye.z);
        }`,
      fragmentShader: `
        uniform float night;
        varying vec3 v;
        void main() {
          vec2 p = 2.*gl_PointCoord-1.;
          float d = dot(p,p);
          if (d>=1. || v.y<=0.) discard;
          float opacity = (1.-d)*(1.-d)*v.y;
          vec3 sky = mix(vec3(.74,.79,.85),vec3(.24,.36,.53),night);
          // Nearby drops catch the red light from the rear fascia.
          vec3 tint = mix(sky,vec3(1.16,.15,.057),night*v.z);
          gl_FragColor = vec4(tint,opacity);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    })
    const size = new Vector2()
    this.points = new Points(geometry,material)
    this.points.name = 'Tyre water spray'
    this.points.onBeforeRender = renderer => { material.uniforms.height.value = renderer.getDrawingBufferSize(size).y }
    this.points.frustumCulled = false
    this.points.visible = false
    scene.add(this.points)
  }

  private random() {
    this.seed = (1664525*this.seed+1013904223)>>>0
    return this.seed / 4294967296
  }

  shift(dx:number,dz:number) {
    this.last.x += dx
    this.last.z += dz
    for (let i=0; i<capacity; i++) if (this.age[i] < life) {
      this.xyz[i*3] += dx
      this.xyz[i*3+2] += dz
    }
    this.positions.needsUpdate = true
  }

  update(dt: number, car: Vector3, heading: number, speed: number, night: number, braking: boolean, smoke?:number) {
    this.points.material.uniforms.night.value = night
    const dry=smoke!==undefined
    if (this.dry!==dry || !this.attached || car.distanceToSquared(this.last)>36) {
      this.age.fill(life)
      this.details.fill(0)
      this.points.visible = false
      this.dry=dry
      this.attached = true
      this.remainder=0
      this.last.copy(car)
    }
    const h = Math.max(0,Math.min(.05,dt))
    if (h===0) return
    const intensity = Math.max(0,Math.min(1,smoke??(speed-4)/23))
    if (!intensity && !this.points.visible) {
      this.last.copy(car)
      return
    }

    // Interpolate wheel origins on slow frames so the plume stays continuous.
    const s = Math.sin(heading), c = Math.cos(heading)
    this.remainder += intensity*h*(dry?96:236)
    const pairs = Math.floor(this.remainder)
    this.remainder -= pairs
    for (let pair=0;pair<pairs;pair++) {
      const t = (pair+this.random())/pairs
      const x = this.last.x+(car.x-this.last.x)*t, z = this.last.z+(car.z-this.last.z)*t
      for (const side of [-1,1]) {
        const i = this.index
        this.index = (i+1)%capacity
        const j = i*3
        const lateral = side*(.79+.18*this.random())
        this.xyz[j] = x+c*lateral-s*1.49
        this.xyz[j+1] = car.y+.074
        this.xyz[j+2] = z+s*lateral+c*1.49
        const across = side*(.14+this.random()*1.47)
        const along = speed*(dry?.09+.13*this.random():.18+this.random()*.34)
        const mist = dry||this.random()<.42
        this.motion[j] = c*across + s*along
        this.motion[j+1] = (.72+1.42*this.random())*(.49+.51*intensity)
        this.motion[j+2] = s*across - c*along
        this.age[i] = -h*t
        this.details[j] = dry?.38+this.random()*.32:mist ? .135+.20*this.random() : .008+.019*this.random()
        this.details[j+2] = dry?.135:braking ? .85 : .41
      }
    }
    this.last.copy(car)
    let visible = false
    for (let i=0;i<capacity;i++) {
      if (this.age[i]>=life) continue
      const j = i*3
      const elapsed = Math.min(h,h+this.age[i])
      this.age[i] += h
      const fraction = this.age[i]/life
      const mist = this.details[j]>.08
      this.xyz[j] += this.motion[j]*elapsed
      this.xyz[j+1] += this.motion[j+1]*elapsed
      this.xyz[j+2] += this.motion[j+2]*elapsed
      this.motion[j+1] -= elapsed*(dry?.51:mist ? 4.5 : 9.81)
      if (mist) this.details[j] += elapsed*(dry?3.67:2.25)
      if (fraction>=1 || this.xyz[j+1]<car.y) {
        this.details[j+1] = 0
        this.age[i] = life
        continue
      }
      this.details[j+1] = (dry?.148:mist ? .068 : .48)*(1-fraction)**2
      this.details[j+2] *= 1-elapsed*4.7
      visible = true
    }
    this.points.visible = visible
    this.positions.needsUpdate = this.variation.needsUpdate = true
  }

  dispose() {
    this.points.removeFromParent()
    this.points.geometry.dispose()
    this.points.material.dispose()
  }
}
