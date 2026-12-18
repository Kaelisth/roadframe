import {
  Color, type ColorRepresentation, Matrix4, type Texture, MeshLambertMaterial, MeshStandardMaterial, Vector3, Vector4,
} from 'three'
import { WORLD_SIZE, type LocalFrame } from '../core/geo'
import type { GroundLight } from './groundLight'
import { makeShopfronts, type Streetscape } from './shopfronts'
import type { Sightline } from './sightline'
import { finishFacades } from './facades'
import { tokyoStripes,expressLamps } from './daiba/striping'
import { road64Paint } from './road64Paint'
import { gridPaint,galleryLamps } from './gridPaint'
import { hazeOnPass,stationHaze } from './aerial'
import { WaterFinish } from './water'
import { detailSample,finish } from './finish'
import shibuya from '../data/city/shibuya-cladding.webp'
import bitumen from '../data/scans/bitumen.jpg'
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
  flat varying float vBayDeck;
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
// A new impact has zero radius and a dissipating pair of ripples. Keep
// the outer ring inside its cell, then overlap a second, offset lattice.
vec2 rfRipple(vec2 p, float seconds) {
  vec2 cell = mod(floor(p),8192.);
  float seed = rfPavingHash(cell);
  float tick = seconds + seed;
  float age = fract(tick);
  float beat = mod(floor(tick),64.);
  vec2 centre = vec2(rfPavingHash(cell+beat),rfPavingHash(cell+42.+beat));
  vec2 v = fract(p)-mix(vec2(.31),vec2(.69),centre);
  float r = length(v);
  float wave = r-.23*age-.018;
  float fade = smoothstep(0.,.09,age)*(1.-smoothstep(.45,1.,age));
  float ring = exp2(-wave*wave*1370.);
  float inner = exp2(-(wave+.055)*(wave+.055)*1510.);
  return v/max(.026,r)*(ring-.72*inner)*fade;
}
#endif
`

export class TileMaterials {
  readonly buildings = new MeshStandardMaterial({ vertexColors: true, roughness: 0.77, metalness: 0.05 })
  readonly roads: MeshStandardMaterial
  readonly surfaces = new MeshLambertMaterial({ vertexColors: true })
  private readonly night = { value: 1 }
  private region: Streetscape = 'jp'
  private readonly storefronts = { value: makeShopfronts(this.region) }
  readonly valley = {value:false}
  private readonly cityStyle = { value: 0 }
  private readonly wetness = { value: 0 }
  private readonly rainPhase = { value: -1 }
  private readonly ground = { value: new Color(0x425675) }
  private readonly sourceGround = { value: new Color(GROUND_COLOR) }
  private fast = false
  private envelopeTiles=0
  private readonly cladding:ReturnType<typeof finish>
  private readonly asphaltDetail:ReturnType<typeof finish>
  private readonly maps: ReturnType<typeof asphaltMaps>
  readonly rural = {value:false}
  readonly desert = {value:false}
  private readonly roadChart = { value: new Vector3(0, 0, 1) }
  readonly water = new WaterFinish(this.surfaces,this.roadChart,this.night,this.cityStyle,this.valley)
  private readonly reflection = { value: null as Texture | null }
  private readonly projection = { value: new Matrix4() }
  private readonly hasMirror = { value: false }
  private readonly tailLeft = { value: new Vector3() }
  private readonly tailRight = { value: new Vector3() }
  private readonly tailStrength = { value: 0 }
  private readonly quadOptics = { value: false }

  constructor(maxAnisotropy: number, light?: GroundLight, sightline?: Sightline) {
    this.cladding=finish(shibuya,'Shibuya · LoD2 cladding',Math.max(1,Math.min(4,maxAnisotropy)))
    this.asphaltDetail=finish(bitumen,'Asphalt · scan', Math.max(1, Math.min(maxAnisotropy,8)))
    this.maps = asphaltMaps(maxAnisotropy)
    this.roads = new MeshStandardMaterial({ vertexColors: true, map: this.maps.color, normalMap: this.maps.normal })
    this.buildings.name = 'City facades'
    this.roads.name = 'Asphalt'
    this.surfaces.name = 'Parks and water'
    this.surfaces.color.setRGB(0.51, 0.64, 0.68)
    this.setWetness(0)

    const building = this.buildings
    building.customProgramCacheKey = () => this.fast ? 'facade-fast' : 'facade-high'
    building.onBeforeCompile = shader => {
      if (this.fast) shader.fragmentShader = '#define RF_FAST 1\n' + shader.fragmentShader
      shader.uniforms.uNightFactor = this.night
      shader.uniforms.uGroundTint = this.ground
      shader.uniforms.uSourceGround = this.sourceGround
      shader.uniforms.uTokyoAlbedo=this.cladding.map
      shader.uniforms.uTokyoReady=this.cladding.ready
      shader.uniforms.uStationGrade=this.valley
      shader.uniforms.uStorefronts = this.storefronts
      shader.uniforms.uCityStyle = this.cityStyle
      shader.uniforms.uRural=this.rural
      finishFacades(shader)
      shader.fragmentShader='uniform bool uStationGrade; uniform bool uRural;\n'+shader.fragmentShader.replace('#include <fog_fragment>',`
        if(uRural){
          ${hazeOnPass('.142')}
        } else if(uStationGrade){
          ${stationHaze('length(vFacadeSurface.zw)')}
        } else if(uCityStyle>=3.) {
          #ifdef USE_FOG
            // Match the far survey at the handoff. A white fringe appears
            // if every tile is first faded all the way to the sky colour.
            float d=length(vViewPosition.xz);
            float horizon=exp(-.00065*d)*.79;
            float sun=exp(-.204*pow(fogDensity*vFogDepth,2.));
            float storm=smoothstep(.0049,.009,fogDensity);
            float keep=mix(sun,horizon*(1.-storm),smoothstep(315.,488.,vFogDepth));
            gl_FragColor.rgb=mix(fogColor,gl_FragColor.rgb,keep);
          #endif
        } else {
          #include <fog_fragment>
        }`)
      sightline?.apply(shader, true)
    }

    this.roads.onBeforeCompile = shader => {
      this.asphaltDetail.enable(!this.fast)
      shader.uniforms.uBitumen=this.asphaltDetail.map
      shader.uniforms.uBitumenReady=this.asphaltDetail.ready
      shader.uniforms.uPavement=light?.patina??{value:null}
      shader.uniforms.uPlaza={value:light?.wearArea??new Vector4(0,0,0,0)}
      shader.uniforms.uWetness = this.wetness
      shader.uniforms.uRainPhase = this.rainPhase
      shader.uniforms.uCityStyle = this.cityStyle
      shader.uniforms.uCityMirror = this.reflection
      shader.uniforms.uCityProjection = this.projection
      shader.uniforms.uHasMirror = this.hasMirror
      shader.uniforms.uStationGrade=this.valley
      shader.uniforms.uRural = this.rural
      shader.uniforms.uDesert = this.desert
      shader.uniforms.uRoadChart = this.roadChart
      shader.uniforms.uNightFactor = this.night
      shader.uniforms.uTailLeft = this.tailLeft
      shader.uniforms.uTailRight = this.tailRight
      shader.uniforms.uTailStrength = this.tailStrength
      shader.uniforms.uQuadOptics = this.quadOptics
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 roadInfo;
          ${roadVaryings}`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vRoad = roadInfo.y>=128.
            ? vec4(uv.x,roadInfo.x*.001,mod(roadInfo.y,64.)-8.,floor(roadInfo.y/64.)-4.)
            : vec4(uv.x, roadInfo);
          vBayDeck = vRoad.z>=72.?4.:vRoad.z>=54.?3.:vRoad.z>=36.?2.:vRoad.z>=18.?1.:0.;
          vRoad.z -= 18.*vBayDeck;
          #ifdef RF_FV64
            if(vRoad.z>9.5&&vRoad.z<14.5&&vBayDeck==0.){
              vBayDeck=9.-vRoad.z;
              // Two lanes throughout FV64. Carry signed distance to the
              // nearest deck joint in place of the ordinary lane count.
              vRoad.z=vRoad.w;
              vRoad.w=0.;
            }
          #endif
          vRoadDistance = uv.y;
          #ifdef USE_NORMALMAP
            vRoadWorld = (modelMatrix * vec4(position, 1.0)).xyz;
          #endif`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform bool uRural,uDesert,uStationGrade;
          uniform float uWetness, uCityStyle, uNightFactor;
          #ifdef USE_NORMALMAP
            uniform sampler2D uCityMirror,uBitumen,uPavement;
            uniform vec4 uPlaza;
            uniform bool uBitumenReady;
            ${detailSample}
            uniform mat4 uCityProjection;
            uniform bool uHasMirror, uQuadOptics;
            uniform vec3 uRoadChart, uTailLeft, uTailRight;
            uniform float uTailStrength, uRainPhase;
          #endif
          ${roadVaryings}
          ${basinNoise}`)
        .replace('#include <map_fragment>', `
          bool asphalt = vRoad.w < .5;
          bool express = vBayDeck>3.5;
          bool raceway = vBayDeck>2.5 && !express;
          bool bridge = vBayDeck>.5 && vBayDeck<2.5;
          float covered=0.,bore=0.;
          if(express)covered=clamp(vRoad.w*2.5,0.,1.);
          if(raceway)bore=smoothstep(-3.,12.,min(vRoadDistance-1513.,1862.-vRoadDistance));
          if(bridge){
            float u=vRoadDistance;
            bore=smoothstep(-4.,14.,min(u-2912.,3086.-u));
            if(vBayDeck>1.5)covered=1.-smoothstep(3170.,3420.,u);
          }
          float grain = 0.5;
          float wheelWear = 0.0;
          float edgeAO = 0.0;
          vec2 setts = vec2(0.);
          vec2 chipped = vec2(0.);
          float water = 0.0;
          vec2 ripple = vec2(0.);
          float outside = max(-vRoad.x, vRoad.x-vRoad.y);
          float metalDetail = 0.;
          float edgeSoft = max(.006, fwidth(vRoad.x)*.6);
          float alongSoft = max(.007, fwidth(vRoadDistance)*.62);
          vec3 aggregate = texture2D(map, vMapUv).rgb;
          #ifdef USE_NORMALMAP
            // A second, map-locked grain crosses strip boundaries and hides
            // periodic colouring on wide square and rotary approaches.
            vec2 localBed = vRoadWorld.xz*uRoadChart.z+uRoadChart.xy;
            vec2 scuff = mat2(.375,-.21875,.21875,.375)*localBed;
            vec3 chips = texture2D(map,scuff).rgb;
            float bed = rfPavingNoise(localBed/4.,2048.);
            aggregate = mix(aggregate,chips,.27+.41*bed)*(.92+.16*bed);
            vec3 repair=vec3(0.);
            if(uPlaza.z>0. && vRoad.w<1.5) {
              // A chart in surveyed metres, independent of rebase and tile seams.
              vec2 squareUV=(vRoadWorld.xz-uPlaza.xy)*uPlaza.zw;
              vec2 edge=min(squareUV,1.-squareUV);
              float mask=smoothstep(.0,.047,min(edge.x,edge.y));
              repair=texture2D(uPavement,squareUV).rgb*mask;
            }
          #endif
          // Dished W-beams have an oxidised joint at the end of each
          // standard section. Fade the fastener line before aliasing.
          if (vRoad.w > 2.5) {
            float gap=abs(mod(vRoadDistance+2.,4.)-2.);
            float seam=(1.-smoothstep(.012,.027+alongSoft,gap))*(1.-smoothstep(.03,.49,alongSoft));
            float beamIndex=mod(floor(.25*vRoadDistance),53.);
            float coat=.75+.078*fract(beamIndex*1.318)+.42*(aggregate.g-.2);
            if (vRoad.w<3.5) {
              float innerFold=smoothstep(.41,.46,outside)*(1.-smoothstep(.46,.49,outside));
              float fastener=abs(mod(vRoadDistance,4.)-2.);
              float washer=(1.-smoothstep(.044,.081+alongSoft,fastener))*innerFold;
              float steel=1.-.17*innerFold-.34*washer;
              float rust=(1.-smoothstep(.02,.183+alongSoft,gap))*smoothstep(.36,.69,aggregate.r);
              diffuseColor.rgb*=coat*steel*(1.-seam*.61)*mix(vec3(1.),vec3(.78,.457,.276),rust);
            }
          }
          if (vRoad.w > .5 && vRoad.w < 1.5) {
            // Surveyed crossings store a continuous strip with longitudinal U.
            if(vRoad.z<.5 && fract(vRoad.x*1.04)>.52) discard;
            // Thermoplastic road paint wears through to the dark binder.
            float chalk = smoothstep(.23,.46,aggregate.g + .042*sin(vRoadDistance*18.2));
            diffuseColor.rgb *= .53+.36*chalk;
            #ifdef USE_NORMALMAP
              // Bead loss follows tyre paths. Retain separate streaks and
              // irregular chips on broad stripes at eye level.
              float flake=rfPavingNoise(localBed*5.,40960.);
              float peel=clamp(.84*repair.r+.49*repair.g,0.,1.);
              float salt=clamp((.53-aggregate.b)*1.91+.55*(flake-.5),.0,.88);
              float rub=smoothstep(.675,.89,salt+.6*peel);
              diffuseColor.rgb*=mix(1.,.123,rub)*(1.-.61*peel)*(.77+.26*flake);
              wheelWear=peel;
            #endif
          }
          if (vRoad.w > 1.5 && vRoad.w < 2.5 && outside <= .31) {
            float cut = abs(fract(vRoadDistance/1.04+.5)-.5);
            float joint = 1.-smoothstep(.003,.017+alongSoft,cut);
            diffuseColor.rgb *= (.34 + .48*aggregate.g) *
              (1.-.57*joint*(1.-smoothstep(.04,.32,alongSoft)));
          }
          if (uRural && vRoad.w>1.5 && vRoad.w<2.5) {
            float erode=smoothstep(.23,.72,outside+aggregate.g*.42);
            diffuseColor.rgb*=mix(vec3(.97,.93,.85),vec3(.61,.56,.5),erode)*(.62+aggregate.g*1.4);
            #ifdef USE_NORMALMAP
            if(uDesert){
              vec2 shoulder=vec2(outside,vRoadDistance);
              float scatter=rfPavingNoise(shoulder*vec2(13.3,8.126),2048.);
              float rut=smoothstep(.04,.21,abs(outside-.524+.115*(scatter-.5)));
              diffuseColor.rgb*=mix(vec3(.41,.376,.359),vec3(.85,.71,.584),rut)*(.61+.81*scatter);
            }
            #endif
          }
          if (!uRural && vRoad.w > 1.5 && vRoad.w < 2.5 && outside > .31) {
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
            diffuseColor.rgb *= mix(.84,(.72+.23*variant)*mix(.29,1.,seam.x*seam.y),fade);
            diffuseColor.rgb *= vec3(.64,.60,.56)*(.64+.81*aggregate.g);
            // Ribbed tactile guide strips on Japanese pavements.
            if (uCityStyle == 0. && vRoad.z > 1.5) {
              float warning = 1.-smoothstep(.155-edgeSoft,.155+edgeSoft,abs(outside-1.28));
              float rib = abs(fract((outside-1.28)*13.)-.5);
              float stripe = 1.-smoothstep(.11,.23+edgeSoft*11.,rib);
              vec3 ochre = vec3(.434,.281,.068) * (1.-stripe*.26*fade);
              diffuseColor.rgb = mix(diffuseColor.rgb,ochre*(.58+aggregate.g),warning);
            }
          }
          if (vRoad.z<-.5 && vRoad.w>1.5) {
            vec2 square=vec2(vRoad.x-349.,vRoadDistance-2.);
            float rad=length(square);
            float spoke=abs(fract((atan(square.y,square.x)-.447)*1.90986+.5)-.5);
            float band=1.-smoothstep(.18,.39,abs(rad-40.67));
            float taper=smoothstep(.036,.125,spoke*rad*.017);
            diffuseColor.rgb*=(.58+.38*taper)*(1.-.52*band)*(.43+.57*smoothstep(8.,30.,rad));
          }
          if (asphalt) {
            diffuseColor.rgb *= aggregate * (.6+aggregate.g);
            grain = clamp((aggregate.g - .20) * 3.0, 0.0, 1.0);
            #ifdef USE_NORMALMAP
              if(uBitumenReady && vRoad.w> -1.5) {
                // Discourage repeating cross-road stripes. A scan follows
                // the lane, the second field is continuous over tile edges.
                vec2 laneUV=vRoad.w<-.5?localBed/4.:vec2(vRoad.x,vRoadDistance)/4.04;
                vec3 pin=mineralSample(texture2D(uBitumen,laneUV).rgb);
                vec2 world=vRoadWorld.xz*uRoadChart.z+uRoadChart.xy;
                vec3 seal=mineralSample(texture2D(uBitumen,world*(766./8192.)).rgb);
                vec3 neutral=vec3(.335,.346,.365);
                diffuseColor.rgb*=mix(vec3(1.),neutral/max(vec3(.2),aggregate),.52);
                diffuseColor.rgb*=clamp(1.+1.85*pin.z+1.15*seal.z,.43,1.49);
                grain=clamp(.34*grain+.339+2.51*pin.z+.64*seal.z,0.,1.);
                chipped=pin.xy*.981;
              }
            #endif
            if(vRoad.w < -1.5) {
              // Staggered granite setts. Fade the grout and the chamfer
              // together once the camera can no longer resolve the joints.
              vec2 p = vec2(vRoad.x/.186,vRoadDistance/.256);
              vec2 footprint = fwidth(p);
              float scale = 1.-smoothstep(.19,.9,max(footprint.x,footprint.y));
              p.y += .5*mod(floor(p.x),2.);
              vec2 edge = fract(p)-.5;
              vec2 bevel = smoothstep(vec2(.415),.492+footprint*.25,abs(edge));
              float joint = max(bevel.x,bevel.y);
              float alb = fract(dot(fract(floor(p)*vec2(.583093,.313257)),vec2(87.37,13.41)));
              diffuseColor.rgb *= 1.14*mix(1.,(1.-.54*joint)*(.81+.38*alb),scale);
              setts = scale*sign(edge)*bevel*.27;
              grain = mix(.36,grain,.58);
            }
            float width = max(vRoad.y, 1.0);
            float lane = width / (vBayDeck<0. ? 2. : max(vRoad.z, 1.0));
            float fromCentre = abs(fract(vRoad.x/lane)-.5)*lane;
            float fromTrack = abs(fromCentre - min(.80, lane*.24));
            float aa = fwidth(vRoad.x);
            wheelWear = (1.0-smoothstep(.12,.48+aa,fromTrack)) * (1.0-smoothstep(.4,1.5,aa));
            if(vRoad.w<-.5)wheelWear=0.;
            float fromEdge = vRoad.w < -.5 ? 4. : min(vRoad.x, width-vRoad.x);
            edgeAO = 1.0-smoothstep(.06,.58+aa,fromEdge);
            #ifdef USE_NORMALMAP
              float tar=clamp(repair.g+.52*repair.b,0.,1.);
              wheelWear=max(wheelWear,repair.r*(.94+.51*bed));
              diffuseColor.rgb*=mix(vec3(1.),vec3(.59,.63,.71),repair.b);
              diffuseColor.rgb*=(1.-.62*repair.g)*(.94+.082*bed);
              if (uWetness > 0.0) {
                float depth = rfDepression(vRoadWorld.xz * uRoadChart.z + uRoadChart.xy) + .04*wheelWear + .045*edgeAO + .082*tar;
                float level = 1.075 - .558*uWetness;
                float bank = .032 + min(.10, fwidth(depth));
                water = smoothstep(level-bank,level+bank,depth) * smoothstep(.04,.45,uWetness) * (1.-max(.68*covered,.95*bore));
                if (uRainPhase >= 0. && water > .05) {
                  float proximity = 1.-smoothstep(9.,24.,length(cameraPosition-vRoadWorld));
                  if (proximity > 0.) {
                    vec2 p = vRoadWorld.xz*uRoadChart.z + uRoadChart.xy;
                    vec2 waves = rfRipple(p,uRainPhase) + .67*rfRipple(2.*p+.37,uRainPhase+3.7);
                    ripple = waves * (water * proximity);
                  }
                }
              }
            #endif
            diffuseColor.rgb *= (1.0-.21*wheelWear) * (1.0-.41*edgeAO);
            #ifdef USE_NORMALMAP
              // Recessed grate slots, maintenance covers and a narrow concrete gutter.
              if (fromEdge < .39 && vBayDeck>=0.) {
                float g = 1.-smoothstep(.18-edgeSoft,.19+edgeSoft,fromEdge);
                diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.117,.115,.11)*(.54+aggregate.g),g);
                float drain = abs(mod(vRoadDistance + (vRoad.x<lane ? 6. : 0.),19.)-9.5);
                if (drain < .53 && fromEdge < .24) {
                  float ribs = abs(fract(vRoadDistance*13.2)-.5);
                  float slot = (1.-smoothstep(.18,.32,ribs))*step(.035,fromEdge)*step(fromEdge,.155);
                  float shade = 1.-smoothstep(.06,.22,alongSoft);
                  float mask = (1.-smoothstep(.41,.41+alongSoft,drain))*g*shade;
                  diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.097,.092,.092)*(1.-slot*.92),mask);
                  metalDetail = mask;
                }
              }
              vec2 cap = vec2(vRoad.x-lane*.53, mod(vRoadDistance+11.2,28.)-14.);
              float d = length(cap);
              if (d < .45 && vRoad.w > -.5 && vBayDeck>=0.) {
                float aa = min(.12,edgeSoft+alongSoft);
                float mask = (1.-smoothstep(.32-aa,.335+aa,d))*(1.-smoothstep(.075,.12,aa));
                float circle = 1.-smoothstep(.006,.018+aa,abs(d-.282));
                vec2 dimple = fract(vec2(cap.x+cap.y,cap.x-cap.y)*22.)-.5;
                float pattern = smoothstep(.18,.36,length(dimple))*(1.-smoothstep(.22,.265,d));
                diffuseColor.rgb = mix(diffuseColor.rgb,vec3(.065,.059,.046)*(.58+.4*pattern+.88*circle),mask);
                metalDetail = mask;
              }
            #endif
            ${gridPaint}
            ${road64Paint}
            ${tokyoStripes}
            // Wet binder darkens under a continuous film, polished tracks and
            // pooled water retain less diffuse response than the exposed chips.
            diffuseColor.rgb *= mix(1.0, .73, uWetness) * mix(1.0,.51,water);
          }`)
        .replace('#include <fog_fragment>',`
          if (uRural) {
            ${hazeOnPass('(uDesert?.071:.168)')}
          } else if (uStationGrade) {
            ${stationHaze('length((vViewPosition * mat3(viewMatrix)).xz)')}
          } else if (bridge || raceway || express) {
            ${hazeOnPass('.171')}
          } else {
            #include <fog_fragment>
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          if (asphalt) {
            float film = smoothstep(0.0,.76,uWetness);
            float exposed = roughnessFactor + (grain-.5)*mix(.09,.082,film);
            roughnessFactor = mix(mix(exposed - .049*wheelWear, .065, water),.39,metalDetail);
          } else if (vRoad.w > 2.5) roughnessFactor = (uRural?.47:.37) - .055*uWetness;
          else if (vRoad.w > 1.5) roughnessFactor = .79 - .11*uWetness;
          else roughnessFactor = .73 - .31*uWetness - .077*wheelWear;`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
          metalnessFactor = vRoad.w > 2.5 ? (uRural?.46:.68) : .018 + .53*metalDetail;`)
        .replace('#include <normal_fragment_maps>', `
          #ifdef USE_NORMALMAP_TANGENTSPACE
            if (asphalt) {
              vec3 detail = texture2D(normalMap, vNormalMapUv).xyz * 2.0 - 1.0;
              if(uBitumenReady && vRoad.w> -1.5)detail.xy=.487*detail.xy+chipped;
              detail.xy *= normalScale * (1.0-.23*uWetness) * (1.0-.23*wheelWear) * (1.0-.988*water);
              detail.xy += setts*(1.-water);
              normal = normalize(tbn * detail);
              if (uRainPhase >= 0.) {
                normal = normalize(normal+mat3(viewMatrix)*vec3(ripple.x,0.,ripple.y)*.021);
              }
            }
          #endif`)
        .replace('#include <aomap_fragment>', `#include <aomap_fragment>
          // At grazing incidence the dry, porous shoulder breaks up the
          // low sun's coherent reflection. Pooled water remains specular.
          if(uDesert && vRoad.w<2.5) {
            float dry=1.-uWetness;
            reflectedLight.directSpecular*=1.-dry*.67;
            reflectedLight.indirectSpecular*=1.-dry*.50;
          }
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
          if(vRoad.w>3.5){
            float retro=1.-smoothstep(10.,86.,length(vViewPosition));
            outgoingLight+=diffuseColor.rgb*(.23+uNightFactor*(.21+2.4*retro));
          }
          #ifdef USE_NORMALMAP
            if (uHasMirror && vRoad.w < 1.5) {
              // Reproject the reflected scene onto the lane. Flecks of aggregate
              // broaden its footprint. Water pools retain a much tighter image.
              vec4 clip = uCityProjection * vec4(vRoadWorld,1.);
              vec2 uv = .5 + .5*clip.xy/max(.025,clip.w);
              vec2 margin = min(uv,1.-uv);
              float fade = smoothstep(.005,.065,min(margin.x,margin.y));
              vec3 eye = cameraPosition-vRoadWorld;
              float grazing = 1.-max(0.,normalize(eye).y);
              float facing = .069 + .59*pow(grazing, 3.8);
              vec2 bump = texture2D(normalMap,vNormalMapUv*.43).xy-.5;
              vec2 noiseUV = vRoadWorld.xz*uRoadChart.z + uRoadChart.xy;
              float swell = rfPavingNoise(noiseUV * 2.,16384.)-.5;
              vec2 blur = vec2(.029,.139)*mix(1.24,.18,water);
              uv += blur*(bump+.09*swell)+vec2(.006,.016)*ripple;
              vec3 reflected = texture2D(uCityMirror,uv).rgb*.40;
              vec2 cone = blur*vec2(.16,.18);
              reflected += texture2D(uCityMirror,uv+cone).rgb*.23;
              reflected += texture2D(uCityMirror,uv-cone).rgb*.23;
              reflected += texture2D(uCityMirror,uv+vec2(-cone.x,cone.y*2.2)).rgb*.14;
              float wetArea = mix(.22+.12*wheelWear,.862,water)*(1.-.76*metalDetail);
              float power = uWetness * wetArea * facing * fade * (asphalt ? 1. : .48);
              // The projected image replaces the distant environment on the
              // wet film, while direct headlight and solar specular remain.
              outgoingLight -= min(outgoingLight,reflectedLight.indirectSpecular)*fade*wetArea;
              outgoingLight = mix(outgoingLight,reflected, min(.75,power*1.33));
            }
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
              if(uQuadOptics) {
                // Four recessed lamps. Quantise the projection to the
                // outer or inner bowl before roughness widens it.
                float edgeLamp=min(along,1.-along);
                float pair=step(.101,edgeLamp)*.2022;
                along=along<.5?pair:1.-pair;
              }
              vec2 gap = sampleXZ-mix(uTailLeft.xz,uTailRight.xz,along);
              float blur = uQuadOptics?.083+t*mix(.165,.047,water):.055+t*mix(.23,.052,water);
              float reflection = exp2(-dot(gap,gap)/(blur*blur)) * (1.-smoothstep(3.,8.,t));
              float energy = mix(.11,.72,water) * uWetness * uTailStrength * mix(.30,1.,uNightFactor);
              // The reflector is recessed in the rear fascia. From ahead and
              // the side, retain the true body reflection but hide its red lobe.
              vec2 rear = vec2(-bar.y,bar.x) / max(.01,length(bar));
              vec2 eyeToBar = cameraPosition.xz - centre.xz;
              float visible = smoothstep(-.1,.68,dot(eyeToBar,rear)/max(.01,length(eyeToBar)));
              outgoingLight += vec3(3.6,.060,.017) * reflection * energy * visible;
            }
          #endif
          ${galleryLamps}
          ${expressLamps}
          if (bridge) {
            float lateral=abs(vRoad.x-.5*vRoad.y);
            float side=1.-smoothstep(4.9,9.,lateral);
            float delta=vRoadDistance-2912.;
            float pool=.5-.5*cos(1.7333*delta);
            float ribs=.5+.5*cos(.4363*vRoadDistance-.722);
            float arm=smoothstep(0.,4.,lateral)*(1.-smoothstep(6.,9.,lateral));
            float ceiling=max(covered*.63,bore);
            outgoingLight*=mix(1.,.19,ceiling);
            vec3 tube=vec3(.173,.238,.293)*(.17+.58*arm)*(.32+ribs*.28);
            vec3 gallery=vec3(.413,.243,.105)*(.49+arm*.57)*(.81+.17*pool);
            outgoingLight+=diffuseColor.rgb*mix(tube*covered,gallery,bore);
            outgoingLight*=.84+.16*side;
            if(!asphalt)outgoingLight+=.096*diffuseColor.rgb*max(uNightFactor,ceiling);
            // Black expansion joints and paired ceramic lane markers.
            if(asphalt) {
              float gap=abs(mod(vRoadDistance+36.,72.)-36.);
              float joint=1.-smoothstep(.045-alongSoft,.062+alongSoft,gap);
              outgoingLight*=1.-.64*joint*(1.-smoothstep(.06,.29,alongSoft));
              float rib=abs(mod(vRoad.x+.1,3.572)-.252);
              float bead=abs(mod(vRoadDistance+.5,13.)-.85);
              float stud=(1.-smoothstep(.036-edgeSoft,.061+edgeSoft,rib))
                          *(1.-smoothstep(.047-alongSoft,.082+alongSoft,bead));
              float flash=.37+uNightFactor*.81;
              outgoingLight+=vec3(.87,.82,.64)*stud*flash*(1.-smoothstep(.05,.5,alongSoft));
            }
          }
          // Stop a near headlight on a painted barrier from feeding an
          // unbounded hot pixel to all five bloom bands. Retain hue.
          if(vRoad.w>1.5){
            float hot=max3(outgoingLight);
            float knee=vRoad.w>2.5?.494:.76;
            if(hot>knee)outgoingLight*=(knee+.482*(1.-exp((knee-hot)/.482)))/hot;
          }
          #include <opaque_fragment>`)
      light?.apply(shader,'vRoad.w < 1.5 ? .44 : 1.')
    }
  }

  setRegion(country: string, city?: string,express=false) {
    const {defines}=this.roads as MeshStandardMaterial & {defines:Record<string,number>}
    if((city==='atlantic')!==!!defines.RF_FV64){
      if(city==='atlantic')defines.RF_FV64=1
      else delete defines.RF_FV64
      this.roads.needsUpdate=true
    }
    if(express!==!!defines.RF_DAIBA){
      if(express)defines.RF_DAIBA=1
      else delete defines.RF_DAIBA
      this.roads.needsUpdate=true
    }
    if((country==='MC')!==!!defines.RF_CIRCUIT) {
      if(country==='MC')defines.RF_CIRCUIT=1
      else delete defines.RF_CIRCUIT
      this.roads.needsUpdate=true
    }
    const next = country === 'JP' ? 'jp' : country === 'US' ? 'us' : country === 'FR' ? 'fr' : 'world'
    this.desert.value = city==='monument'
    this.cityStyle.value = next==='jp' ? 0 : next==='fr' ? 1 : (city==='new-york'||city==='brooklyn') ? 3 : city==='san-francisco'?4:2
    if (this.region === next) return
    this.storefronts.value?.dispose()
    this.storefronts.value = makeShopfronts(next)
    this.region = next
  }

  setStreetReflection(map: Texture | null, projection?: Matrix4) {
    this.reflection.value = map
    this.hasMirror.value = !!map
    if (projection) this.projection.value.copy(projection)
  }

  setCarReflection(left: Vector3, right: Vector3, strength: number,quad=false) {
    this.quadOptics.value=quad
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

  /** Only the four survey tiles use this atlas. Release it immediately
   * on leaving the district, switching source or selecting Fast. */
  envelope(active:boolean){
    this.envelopeTiles+=active?1:-1
    this.cladding.enable(this.envelopeTiles>0 && !this.fast)
  }

  setQuality(quality: Quality) {
    const normal = quality === 'high' ? this.maps.normal : null
    if (this.roads.normalMap === normal) return
    // Three caches these two program variants. Fast removes the whole noise
    // block, tangent frame and normal fetch at compile time.
    this.fast = quality === 'fast'
    this.cladding.enable(this.envelopeTiles>0 && !this.fast)
    this.asphaltDetail.enable(!this.fast)
    this.buildings.needsUpdate = true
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

  advanceRain(dt: number, raining: boolean) {
    this.water.advance(dt)
    this.rainPhase.value = raining ?
      (Math.max(0,this.rainPhase.value) + Math.min(.1,Math.max(0,dt))*1.55) % 64 : -1
  }

  setWetness(value: number) {
    const wet = clamp01(value)
    this.wetness.value = wet
    const film = Math.min(1, wet / .76)
    this.roads.roughness = .895 - .394 * film * film * (3 - 2 * film)
  }

  dispose() {
    this.storefronts.value?.dispose()
    this.maps.color.dispose()
    this.maps.normal.dispose()
    this.cladding.dispose()
    this.asphaltDetail.dispose()
    this.buildings.dispose()
    this.roads.dispose()
    this.water.reflect(null)
    this.surfaces.dispose()
  }
}
