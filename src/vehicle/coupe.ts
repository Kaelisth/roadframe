import {
  DoubleSide, DynamicDrawUsage, Group, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, MeshPhysicalMaterial,
  MeshStandardMaterial, Object3D, SpotLight, Vector3,
} from 'three'
import { CityStrip } from '../visuals/cityStrip'
import { AXLES, makeBodywork, tailStrip, wheelGeometry, WHEEL_RADIUS } from './coachwork'
export { WHEEL_RADIUS } from './coachwork'

export const finishes = {
  ember: '#ff590f', alpine: '#c4d3df', riviera: '#00a5ad', garnet: '#b61936', graphite: '#434d5d',
}
export type Finish = keyof typeof finishes

// Fine shop lights would disappear in the low-frequency PMREM used by the city.
// Sample a higher-frequency strip of window and luminaire reflections in the clear coat.
function lacquer(strip: CityStrip, glass: boolean, night: {value:number}, travel: {value:number}) {
  const material = new MeshPhysicalMaterial({
    side: DoubleSide, vertexColors: true, color: glass ? '#1c2b38' : finishes.ember,
    metalness: glass ? .24 : .53, roughness: glass ? .123 : .25,
    clearcoat: 1, clearcoatRoughness: glass ? .045 : .104,
  })
  material.name = glass ? 'Smoked solar glass' : 'Pearlescent enamel'
  material.onBeforeCompile = shader => {
    shader.uniforms.uCarNight = night
    shader.uniforms.uTravel = travel
    shader.uniforms.uGlass = { value: Number(glass) }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPanel;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPanel = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPanel;
        uniform float uCarNight, uTravel, uGlass;
        float stripLight(float a, float centre, float spread) {
          float d = (a - centre) / spread;
          return exp2(-d*d);
        }`)
      .replace('#include <opaque_fragment>', `
        vec3 ray = normalize(vViewPosition);
        vec3 world = inverseTransformDirection(reflect(-ray, normal), viewMatrix);
        float grazing = 1. - saturate(dot(normal,ray));
        float fresnel = .065 + .42 * pow(grazing,3.) + uGlass*.046;
        vec2 pano = vec2(atan(world.z, world.x)*.15915494+.5, world.y);
        float phi = pano.x*6.283185;
        float offset = vPanel.z*.034 + .052*sin(phi*4.) + .015*vPanel.x;
        float h = pano.y + offset;
        float x = pano.x*72. + vPanel.x*.76 + sin(phi)*sin(uTravel)*.34;
        float floorNo = h*11.;
        vec2 pane = fract(vec2(x,floorNo));
        vec2 cell = floor(vec2(x,floorNo));
        float hash = fract(sin(dot(cell,vec2(57.,91.)))*8641.);
        float lit = smoothstep(.08,.21,pane.x)*(1.-smoothstep(.86,.98,pane.x)) *
          smoothstep(.12,.3,pane.y)*(1.-smoothstep(.62,.85,pane.y));
        lit *= smoothstep(.05,.19,h)*(1.-smoothstep(.48,.71,h))*smoothstep(.55,.88,hash);
        lit *= 1.-smoothstep(.18,1.3,fwidth(x)+fwidth(floorNo));
        float canopy = stripLight(h,.32+.12*cos(phi*3.),.052);
        float rim = stripLight(h,.18,.04)*(.5+.5*sin(phi*11.));
        float overhead = stripLight(world.y,.81+.08*cos(phi*2.),.028);
        vec3 streak = vec3(.48,.76,1.0)*(1.7*canopy + .83*overhead)
                    + vec3(1.,.64,.32)*rim*2.8;
        streak += lit*mix(vec3(1.,.45,.17),vec3(.41,.83,1.),step(.75,hash))*2.75;
        outgoingLight += streak*fresnel*(.5+.65*uCarNight);
        outgoingLight += diffuseColor.rgb*(1.-uGlass)*(.19+.23*max(0.,-world.y))*uCarNight;
        outgoingLight *= mix(.56,1.,smoothstep(.16,.63,vPanel.y));
        // Rear demister in glass space. Analytic coverage survives pixel-size
        // changes at grazing angles without subpixel geometry crossing the pane.
        if (uGlass > .5 && vPanel.z > .66 && vPanel.z < 1.64 && abs(vPanel.x) < .59) {
          float wire = (vPanel.z-.69)/.102;
          float d = abs(fract(wire+.5)-.5);
          float w = max(.006,fwidth(wire)*.5);
          float coverage = (1.-smoothstep(.013-w,.013+w,d))*min(1.,.026/w);
          outgoingLight = mix(outgoingLight,vec3(.050,.049,.041),coverage*.58);
        }
        #include <opaque_fragment>`)
    strip.apply(shader)
  }
  return material
}

export class Coupe {
  readonly body = new Group()
  readonly wheels = new Group()
  private readonly night = {value:1}
  private readonly travel = {value:0}
  readonly strip = new CityStrip()
  private readonly paint = lacquer(this.strip,false, this.night, this.travel)
  private readonly glass = lacquer(this.strip,true, this.night, this.travel)
  private readonly trim = new MeshStandardMaterial({ side: DoubleSide, vertexColors:true, metalness:.28, roughness:.38 })
  private readonly alloy = new MeshStandardMaterial({ side:DoubleSide, vertexColors:true, metalness:.62, roughness:.24 })
  private readonly head = new MeshBasicMaterial({side:DoubleSide,vertexColors:true})
  private readonly tail = new MeshBasicMaterial({side:DoubleSide,vertexColors:true})
  private readonly wheelFinish = new MeshStandardMaterial({ side: DoubleSide, vertexColors:true, roughness:.46, metalness:.31 })
  private readonly beam = new SpotLight('#e0eeff', 0, 54, Math.PI*.179, .77, 2)
  private readonly wheelBatch = new InstancedMesh(wheelGeometry(), this.wheelFinish, 4)
  private readonly pivots: { steer: Group; roll: Object3D; front: boolean }[] = []
  private readonly wheelMatrix = new Matrix4()
  private braking = false
  private lastSteer = NaN
  private lastSpin = NaN

  constructor() {
    const parts = makeBodywork()
    this.body.name = 'Coupe · sprung body'
    this.body.add(new Mesh(parts.paint,this.paint), new Mesh(parts.glass,this.glass),
      new Mesh(parts.trim,this.trim), new Mesh(parts.metal,this.alloy),
      new Mesh(parts.head,this.head), new Mesh(parts.rear,this.tail))
    this.wheels.name = 'Coupe · axles'
    this.wheelBatch.name = 'Coupe · four wheels'
    this.wheelBatch.instanceMatrix.setUsage(DynamicDrawUsage)
    this.wheelBatch.frustumCulled = false
    this.wheels.add(this.wheelBatch)
    for (const axle of AXLES) {
      for (const side of [-1,1]) {
        const steer = new Group(), roll = new Object3D()
        steer.position.set(side*(axle<0 ? .839 : .877), WHEEL_RADIUS, axle)
        steer.add(roll)
        this.wheels.add(steer)
        this.pivots.push({ steer, roll, front: axle < 0 })
      }
    }
    this.beam.name = 'Coupe · dipped beam'
    this.beam.position.set(0,.58,-2.31)
    this.beam.target.position.set(0,-1.05,-18)
    this.body.add(this.beam, this.beam.target)
    for (const part of this.body.children) {
      part.layers.enable(1)
      part.receiveShadow = true
    }
    this.wheelBatch.layers.enable(1)
    this.setNightFactor(1)
    this.animateWheels(0,0)
  }

  setFinish(finish: Finish) { this.paint.color.set(finishes[finish]) }

  setNightFactor(value: number) {
    const n = this.night.value = Math.min(1,Math.max(0,value))
    this.beam.intensity = 448 * n**1.5
    this.head.color.setRGB(1.4,1.68,1.93).multiplyScalar(.62+2.4*n)
    this.updateTail()
  }

  setBraking(value: boolean) {
    if (this.braking === value) return
    this.braking = value
    this.updateTail()
  }

  getTailLightSpan(left: Vector3, right: Vector3) {
    this.body.updateWorldMatrix(true, false)
    left.set(-tailStrip.width / 2, tailStrip.y, tailStrip.z).applyMatrix4(this.body.matrixWorld)
    right.set(tailStrip.width / 2, tailStrip.y, tailStrip.z).applyMatrix4(this.body.matrixWorld)
  }

  private updateTail() {
    this.tail.color.setRGB(1,.008,.013).multiplyScalar(this.braking ? 14 : 2.25 + 3*this.night.value)
  }

  animateWheels(steering: number, spin: number) {
    if (steering === this.lastSteer && spin === this.lastSpin) return
    this.lastSteer = steering
    this.lastSpin = spin
    this.travel.value = -spin
    for (const [i, pivot] of this.pivots.entries()) {
      pivot.steer.rotation.y = pivot.front ? -steering*.46 : 0
      pivot.roll.rotation.x = spin
      pivot.steer.updateMatrix()
      pivot.roll.updateMatrix()
      this.wheelBatch.setMatrixAt(i, this.wheelMatrix.multiplyMatrices(pivot.steer.matrix,pivot.roll.matrix))
    }
    this.wheelBatch.instanceMatrix.needsUpdate = true
  }

  dispose() {
    for (const part of this.body.children) {
      if (part instanceof Mesh) {
        part.geometry.dispose()
        part.material.dispose()
      }
    }
    this.wheelBatch.dispose()
    this.wheelBatch.geometry.dispose()
    this.wheelFinish.dispose()
    this.beam.dispose()
    this.strip.dispose()
  }
}
