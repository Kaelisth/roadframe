import {
  Color, type ColorRepresentation, MeshLambertMaterial, MeshStandardMaterial, Vector3,
} from 'three'
import { WORLD_SIZE, type LocalFrame } from '../core/geo'
import { asphaltMaps } from './asphalt'
import type { Quality } from './quality'
import { GROUND_COLOR } from '../core/palette'
import type { GroupName } from '../map/types'

const clamp01 = (n: number) => Math.max(0, Math.min(1, n))

// Eight z15 tiles per repeat: wrap in double precision before sending positions
// to the GPU. The 8192-unit chart is close to physical metres in Tokyo.
const CHART_PERIOD = 8192
const CHART_SCALE = CHART_PERIOD / (WORLD_SIZE / 4096)
const roadVaryings = `
  varying float vRoadDistance;
  varying vec4 vRoad; // lateral metres, road width, lanes, surface kind
  #ifdef USE_NORMALMAP
    varying vec3 vRoadWorld;
  #endif
`
const basinNoise = `
#ifdef USE_NORMALMAP
float rfPavingHash(vec2 p) {
  vec3 s = fract(vec3(p.xyx) * vec3(.1231, .11369, .13787));
  s += dot(s, s.yzx + 19.19);
  return fract((s.x + s.y) * s.z);
}
float rfPavingNoise(vec2 p, float period) {
  vec2 cell = floor(p);
  vec2 u = fract(p);
  u = u*u*(3.0-2.0*u);
  vec2 a = mod(cell, period), b = mod(cell+1.0, period);
  return mix(mix(rfPavingHash(a), rfPavingHash(vec2(b.x,a.y)), u.x),
             mix(rfPavingHash(vec2(a.x,b.y)), rfPavingHash(b), u.x), u.y);
}
float rfDepression(vec2 p) {
  // Domain-warp the broad depressions; smaller rotated octaves break up
  // their banks without a straight boundary along either tile axis.
  float warp = rfPavingNoise(p/32.0, 256.0);
  p += vec2(7.1,-5.3) * (warp-.5);
  float low = rfPavingNoise(p/8.0, 1024.0);
  vec2 diagonal = vec2(p.x+p.y, p.x-p.y);
  float middle = rfPavingNoise(diagonal/4.0+17.7, 2048.0);
  float shore = rfPavingNoise(p+3.6, 8192.0);
  return low*.65 + middle*.26 + shore*.09;
}
#endif
`

const facadeVarying = 'varying vec2 vFacadeUV; varying vec2 vFacadeSurface;'
const facadeFunctions = `
float rfHash(vec2 p) {
  vec3 v = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973));
  v += dot(v, v.yzx + 33.33);
  return fract((v.x + v.y) * v.z);
}
// Analytic antialiasing keeps thin window frames quiet as the camera moves.
float rfBand(float p, float lo, float hi, float aa) {
  return smoothstep(lo-aa, lo+aa, p) * (1.0-smoothstep(hi-aa, hi+aa, p));
}
`

export class TileMaterials {
  readonly buildings = new MeshStandardMaterial({ vertexColors: true, roughness: 0.77, metalness: 0.05 })
  readonly roads: MeshStandardMaterial
  readonly surfaces = new MeshLambertMaterial({ vertexColors: true })
  private readonly night = { value: 1 }
  private readonly wetness = { value: 0 }
  private readonly ground = { value: new Color(0x425675) }
  private readonly sourceGround = { value: new Color(GROUND_COLOR) }
  private readonly maps: ReturnType<typeof asphaltMaps>
  private readonly roadChart = { value: new Vector3(0, 0, 1) }
  private readonly tailLeft = { value: new Vector3() }
  private readonly tailRight = { value: new Vector3() }
  private readonly tailStrength = { value: 0 }

  constructor(maxAnisotropy: number) {
    this.maps = asphaltMaps(maxAnisotropy)
    this.roads = new MeshStandardMaterial({ vertexColors: true, map: this.maps.color, normalMap: this.maps.normal })
    this.buildings.name = 'City facades'
    this.roads.name = 'Asphalt'
    this.surfaces.name = 'Parks and water'
    this.surfaces.color.setRGB(0.51, 0.64, 0.68)
    this.setWetness(0)

    const building = this.buildings
    building.onBeforeCompile = shader => {
      shader.uniforms.uNightFactor = this.night
      shader.uniforms.uGroundTint = this.ground
      shader.uniforms.uSourceGround = this.sourceGround
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\n' + facadeVarying)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vFacadeUV = uv;
          vFacadeSurface = vec2(normal.y, position.y);`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          ${facadeVarying}
          uniform float uNightFactor;
          uniform vec3 uGroundTint;
          uniform vec3 uSourceGround;
          ${facadeFunctions}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          float pane = 0.0;
          vec3 interior = vec3(0.0);
          if (vFacadeUV.y < 0.) {
            // Folded copings, plant enclosures and antenna panels have a solid finish.
            diffuseColor.rgb *= vec3(.72,.77,.81);
          } else if (abs(vFacadeSurface.x) < 0.5) {
            vec2 grid = vFacadeUV / vec2(2.8, 3.4);
            vec2 room = floor(grid), coord = fract(grid);
            vec2 aa = clamp(fwidth(grid)*0.72, vec2(.008), vec2(.22));
            // Ratios cancel the baked vertical AO. A whole building therefore keeps
            // the same glazing system across heights, orientations and tile cuts.
            vec2 finish = floor(180.0 * vColor.rb / max(vColor.g, 0.001) + 0.5);
            float wing = rfHash(finish);
            float ribbon = step(.33, wing) * (1.0-step(.63, wing));
            float punched = step(.63, wing);
            float frame = .095 - .058 * ribbon + .12 * punched;
            float bottom = .20 + .17 * ribbon + .04 * punched;
            float top = .79 - .10 * ribbon;
            float lobby = (1.0 - step(1.0, grid.y)) * step(.30,wing);
            bottom = mix(bottom, .07, lobby);
            pane = rfBand(coord.x, frame, 1.0-frame, aa.x) * rfBand(coord.y, bottom, top, aa.y);
            float cornice = rfBand(coord.y, .90, .98, aa.y);
            float light = rfHash(room + 15.3);
            float suite = rfHash(vec2(floor(room.x/(2.0+2.0*ribbon)),room.y));
            float occupied = smoothstep(.69, .76, suite) * smoothstep(.06, .34, light);
            float floorTone = rfHash(vec2(floor(room.x/10.0),room.y));
            float power = occupied * (.34 + .9 * floorTone) + .19 * step(.82,light);
            power = max(power, lobby*(.27 + .32*floorTone));
            float mullionShade = 1.0 - .43*rfBand(coord.x, .47, .52, aa.x);
            float shade = mix(.49,1.0,smoothstep(bottom,top,coord.y)) * mullionShade;
            float warm = smoothstep(.17, .58, rfHash(vec2(floor(room.x/7.0),floor(room.y/2.0))+4.2));
            vec3 lamp = mix(vec3(.94,1.85,2.48),vec3(3.1,1.58,.63),warm);
            interior = lamp * (power * shade);
            vec3 cladding = mix(vec3(.22,.28,.35), vec3(.52,.46,.39), wing);
            cladding *= mix(1.0, .82, uNightFactor);
            vec3 glass = mix(vec3(.032,.061,.092),vec3(.075,.148,.185),suite);
            diffuseColor.rgb *= mix(cladding * (1.0 + .30 * cornice), glass, pane);
          } else if (vFacadeSurface.y < 0.0) {
            // The baked AO skirt carries a prelit base tint from the worker.
            diffuseColor.rgb *= uGroundTint / uSourceGround;
          } else {
            // A continuous height tint avoids precision noise on flat roofs.
            float roofTone = .5 + .5 * sin(vFacadeSurface.y * .69);
            diffuseColor.rgb *= mix(vec3(.16,.20,.25),vec3(.29,.32,.36),roofTone)
              * mix(1.0,.68,uNightFactor);
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, .32, pane);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += interior * pane * mix(.012,1.0,uNightFactor);`)
    }

    this.roads.onBeforeCompile = shader => {
      shader.uniforms.uWetness = this.wetness
      shader.uniforms.uRoadChart = this.roadChart
      shader.uniforms.uNightFactor = this.night
      shader.uniforms.uTailLeft = this.tailLeft
      shader.uniforms.uTailRight = this.tailRight
      shader.uniforms.uTailStrength = this.tailStrength
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 roadInfo;
          ${roadVaryings}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vRoad = vec4(uv.x, roadInfo);
          vRoadDistance = uv.y;
          #ifdef USE_NORMALMAP
            vRoadWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          #endif`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uWetness;
          #ifdef USE_NORMALMAP
            uniform vec3 uRoadChart, uTailLeft, uTailRight;
            uniform float uTailStrength, uNightFactor;
          #endif
          ${roadVaryings}
          ${basinNoise}`)
        .replace('#include <map_fragment>', `
          bool asphalt = vRoad.w < .5;
          float grain = 0.5;
          float wheelWear = 0.0;
          float edgeAO = 0.0;
          float water = 0.0;
          float outside = max(-vRoad.x, vRoad.x-vRoad.y);
          if (vRoad.w > 1.5 && vRoad.w < 2.5 && outside > .31) {
            // Running bond pavers. Metric UVs keep the stagger continuous
            // around bends and through a child tile clip on both quality paths.
            vec2 paving = vec2((outside-.31)/.44, vRoadDistance/.72);
            paving.y += .5*mod(floor(paving.x),2.);
            vec2 aa = clamp(fwidth(paving), .009, 1.);
            vec2 edge = .5-abs(fract(paving)-.5);
            vec2 seam = smoothstep(vec2(.012)-aa*.5,vec2(.022)+aa*.5,edge);
            float fade = 1.-smoothstep(.12,.75,max(aa.x,aa.y));
            vec2 slab = mod(floor(paving),256.);
            float variant = fract(dot(slab,vec2(.217,.139))+dot(slab,slab)*.0137);
            diffuseColor.rgb *= mix(.91,(.89+.11*variant)*mix(.55,1.,seam.x*seam.y),fade);
          }
          if (asphalt) {
            vec3 aggregate = texture2D(map, vMapUv).rgb;
            diffuseColor.rgb *= aggregate;
            grain = clamp((aggregate.g - .20) * 3.0, 0.0, 1.0);
            float width = max(vRoad.y, 1.0);
            float lane = width / max(vRoad.z, 1.0);
            float fromCentre = abs(fract(vRoad.x/lane)-.5)*lane;
            float fromTrack = abs(fromCentre - min(.80, lane*.24));
            float aa = fwidth(vRoad.x);
            wheelWear = (1.0-smoothstep(.12,.48+aa,fromTrack)) * (1.0-smoothstep(.4,1.5,aa));
            float fromEdge = min(vRoad.x, width-vRoad.x);
            edgeAO = 1.0-smoothstep(.06,.58+aa,fromEdge);
            #ifdef USE_NORMALMAP
              if (uWetness > 0.0) {
                float depth = rfDepression(vRoadWorld.xz * uRoadChart.z + uRoadChart.xy) + .04*wheelWear + .045*edgeAO;
                float level = 1.04 - .58*uWetness;
                float bank = .032 + min(.10, fwidth(depth));
                water = smoothstep(level-bank,level+bank,depth) * smoothstep(.04,.45,uWetness);
              }
            #endif
            diffuseColor.rgb *= (1.0-.115*wheelWear) * (1.0-.30*edgeAO);
            // Wet binder darkens under a continuous film, polished tracks and
            // pooled water retain less diffuse response than the exposed chips.
            diffuseColor.rgb *= mix(1.0, .73, uWetness) * mix(1.0,.51,water);
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          if (asphalt) {
            float film = smoothstep(0.0,.76,uWetness);
            float exposed = roughnessFactor + (grain-.5)*mix(.09,.082,film);
            roughnessFactor = mix(exposed - .037*wheelWear, .06, water);
          } else if (vRoad.w > 2.5) roughnessFactor = .31 - .08*uWetness;
          else if (vRoad.w > 1.5) roughnessFactor = .79 - .11*uWetness;
          else roughnessFactor = .73 - .31*uWetness;`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = vRoad.w > 2.5 ? .76 : .018;`)
        .replace('#include <normal_fragment_maps>', `
          #ifdef USE_NORMALMAP_TANGENTSPACE
            if (asphalt) {
              vec3 detail = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
              detail.xy *= normalScale * (1.0-.23*uWetness) * (1.0-.23*wheelWear) * (1.0-.988*water);
              normal = normalize(tbn * detail);
            }
          #endif`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
          #ifdef USE_NORMALMAP
            // A delta sun or headlamp aligned with a 0.06-roughness pool can
            // send a single extreme HDR sample through every bloom mip. Model
            // a finite highlight peak while keeping its colour and PMREM intact.
            float directPeak = max3(reflectedLight.directSpecular);
            if (asphalt && uWetness > 0.0 && directPeak > 2.0) {
              float shoulder = 2.0 + 2.5 * (1.0-exp(-(directPeak-2.0)/2.5));
              reflectedLight.directSpecular *= shoulder/directPeak;
            }
          #endif`)
        .replace('#include <opaque_fragment>', `
          #ifdef USE_NORMALMAP
            vec3 centre = .5 * (uTailLeft + uTailRight);
            vec3 offset = centre-vRoadWorld;
            if (asphalt && uWetness > .01 && uTailStrength > .0 &&
                offset.y > .03 && offset.y < 1.7 && dot(offset.xz,offset.xz) < 60.0) {
              // Intersection of the mirrored eye ray with the height of the
              // actual lamp. The finite strip follows the sprung car body.
              vec3 ray = reflect(normalize(vRoadWorld-cameraPosition),vec3(0.,1.,0.));
              float t = offset.y / max(.035,ray.y);
              vec2 sampleXZ = vRoadWorld.xz + t*ray.xz;
              vec2 bar = uTailRight.xz-uTailLeft.xz;
              float along = clamp(dot(sampleXZ-uTailLeft.xz,bar)/max(.01,dot(bar,bar)),0.,1.);
              vec2 gap = sampleXZ-mix(uTailLeft.xz,uTailRight.xz,along);
              float blur = .055 + t * mix(.23,.052,water);
              float reflection = exp2(-dot(gap,gap)/(blur*blur)) * (1.-smoothstep(3.,8.,t));
              float energy = mix(.12,.95,water) * uWetness * uTailStrength * mix(.30,1.,uNightFactor);
              outgoingLight += vec3(3.6,.060,.017) * reflection * energy;
            }
          #endif
          #include <opaque_fragment>`)
    }
  }

  setCarReflection(left: Vector3, right: Vector3, strength: number) {
    this.tailLeft.value.copy(left)
    this.tailRight.value.copy(right)
    this.tailStrength.value = clamp01(strength)
  }

  setRoadFrame(frame: LocalFrame) {
    const origin = frame.toMercator(0, 0)
    const mod = (v: number) => ((v * CHART_SCALE) % CHART_PERIOD + CHART_PERIOD) % CHART_PERIOD
    const projectedPerLocal = WORLD_SIZE / frame.tileSize(0)
    this.roadChart.value.set(mod(origin.x), mod(origin.z), CHART_SCALE * projectedPerLocal)
  }

  setQuality(quality: Quality) {
    const normal = quality === 'high' ? this.maps.normal : null
    if (this.roads.normalMap === normal) return
    // Three caches these two program variants. Fast removes the whole noise
    // block, tangent frame and normal fetch at compile time.
    this.roads.normalMap = normal
    this.roads.needsUpdate = true
  }

  forGroup(group: GroupName) {
    if (group === 'buildings') return this.buildings
    if (group === 'roads') return this.roads
    return this.surfaces
  }

  setNightFactor(value: number, ground?: ColorRepresentation) {
    this.night.value = clamp01(value)
    if (ground !== undefined) this.ground.value.set(ground)
  }

  setWetness(value: number) {
    const wet = clamp01(value)
    this.wetness.value = wet
    const film = Math.min(1, wet / .76)
    this.roads.roughness = .895 - .394 * film * film * (3 - 2 * film)
  }

  dispose() {
    this.maps.color.dispose()
    this.maps.normal.dispose()
    this.buildings.dispose()
    this.roads.dispose()
    this.surfaces.dispose()
  }
}
