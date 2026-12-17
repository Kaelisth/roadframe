import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute,
  DoubleSide, Group, IcosahedronGeometry, InstancedMesh, MeshBasicMaterial, MeshLambertMaterial, Object3D,
  ShaderChunk, type Material,
} from 'three'
import type { Sightline } from './sightline'
import type { Square } from '../map/square'
import { crossingSignals } from './signals'
import { pedestrians, coatColor } from './pedestrians'
import { colored, merge } from './shapes'
import type { TileData } from '../map/types'
import { leafCards, leafTexture, plantTint } from './foliage'
import type { Quality } from './quality'
import { ShopSigns, shopColors } from './shopSigns'

function lightPool() {
  const points: number[] = [], colors: number[] = []
  const center = new Color().setRGB(.21, .118, .058)
  function vertex(angle: number, radius: number, power: number) {
    points.push(Math.cos(angle) * 4.45 * radius, 0.024, 2.8 + Math.sin(angle) * 5.1 * radius)
    colors.push(center.r * power, center.g * power, center.b * power)
  }
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6, b = (i + 1) * Math.PI / 6
    vertex(a, 0, 1); vertex(b, .46, .42); vertex(a, .46, .42)
    vertex(a, .46, .42); vertex(b, .46, .42); vertex(a, 1, 0)
    vertex(a, 1, 0); vertex(b, .46, .42); vertex(b, 1, 0)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(points, 3))
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  return geometry
}

/** Shared furniture silhouettes. Each cell owns only its small instance buffers. */
export class StreetFurniture {
  private readonly solid = new MeshLambertMaterial({ vertexColors: true, flatShading: true })
  private readonly light = new MeshBasicMaterial({
    vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false,
  })
  private readonly people = pedestrians()
  private readonly signals = crossingSignals()
  private readonly posts: BufferGeometry
  private readonly lamps: BufferGeometry
  private readonly fastTrees: BufferGeometry
  private readonly highTrees: BufferGeometry
  private readonly shrubs = leafCards(true)
  private readonly leafMap = leafTexture()
  private readonly signs = new ShopSigns()
  private readonly beacon = new IcosahedronGeometry(.23, 0)
  private readonly warningLight = new MeshBasicMaterial()
  private readonly foliage = new MeshLambertMaterial({
    map: this.leafMap, vertexColors: true, side: DoubleSide, alphaTest: .34,
  })

  constructor(sightline?: Sightline) {
    this.solid.name = 'Street furniture'
    this.light.name = 'Lamp lenses and pools'
    const charcoal = new Color(0x697789)
    this.posts = merge([
      colored(new CylinderGeometry(.095,.15,6.8,5).translate(0,3.4,0), charcoal),
      colored(new BoxGeometry(.13,.16,1.75).translate(0,6.72,.78), charcoal),
      colored(new BoxGeometry(.43,.19,.92).translate(0,6.67,1.53), charcoal),
    ])
    this.lamps = merge([
      colored(new BoxGeometry(.38,.14,.75).translate(0,6.55,1.53), new Color().setRGB(5.5,3.55,1.85)),
      lightPool(),
    ])
    const timber = colored(new CylinderGeometry(.17,.25,3.4,5).translate(0,1.7,0), new Color(0x725948))
    const fork = colored(new CylinderGeometry(.055,.135,1.64,4,1,true), new Color(0x816b57))
    const branches = [
      timber.clone(), fork.clone().rotateZ(.62).translate(-.43,2.79,.05),
      fork.rotateZ(-.76).rotateY(.83).translate(.31,2.72,-.35),
    ]
    for (const branch of branches) {
      const woodUV = new Float32Array(branch.getAttribute('position').count * 2).fill(-1)
      branch.setAttribute('uv', new Float32BufferAttribute(woodUV, 2))
    }
    this.highTrees = merge([...branches, leafCards(false)])
    this.fastTrees = merge([
      timber,
      colored(new IcosahedronGeometry(1,0).rotateY(.34).scale(1.92,2.5,1.63).translate(.18,4.0,0), new Color(0xbacbc3)),
      colored(new IcosahedronGeometry(1,0).rotateY(1.0).scale(1.26,1.48,1.36).translate(-.87,3.67,.26), new Color(0xd4d6b6)),
    ])
    this.foliage.name = 'Broadleaf canopy and shrubs'
    this.foliage.onBeforeCompile = shader => {
      // Negative UVs mark solid bark and keep it opaque even in the last mip.
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
        'if (vMapUv.x >= 0.0) diffuseColor *= texture2D(map, vMapUv);')
        .replace('#include <normal_fragment_begin>', ShaderChunk.normal_fragment_begin
          .replace('normal *= faceDirection;', 'if (vMapUv.x < 0.0) normal *= faceDirection;'))
      shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', ShaderChunk.color_vertex
        .replace('vColor.xyz *= instanceColor.xyz;', 'if (uv.x >= 0.0) vColor.xyz *= instanceColor.xyz;'))
    }
    // Keep the fast prototype's trunk brown, retaining the stage 3 solid crowns.
    this.solid.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', ShaderChunk.color_vertex
        .replace('vColor.xyz *= instanceColor.xyz;', 'if (color.g >= color.r) vColor.xyz *= instanceColor.xyz;'))
    }
    // Additive surfaces fade to black in fog; adding the sky color would reveal the pool's edge.
    this.light.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>',
        ShaderChunk.fog_fragment.replace('mix( gl_FragColor.rgb, fogColor, fogFactor )', 'gl_FragColor.rgb * (1.0 - fogFactor)'))
    }
    if (sightline) {
      for (const material of [this.solid, this.foliage, this.signs.material, this.people.material, this.signals.material]) {
        // Preserve the pre-existing program key when composing shader hooks.
        const key = material.customProgramCacheKey()
        const finish = material.onBeforeCompile.bind(material)
        material.customProgramCacheKey = () => key + '-sight'
        material.onBeforeCompile = (shader, renderer) => {
          finish(shader, renderer)
          sightline.apply(shader)
        }
      }
    }
    this.warningLight.name = 'Rooftop obstruction lenses'
    this.setNightFactor(1)
  }

  setRegion(country:string) { this.signals.setRegion(country) }

  advance(dt: number, rainy=false, clock=0, plaza?:Square) {
    this.people.time.value += dt
    this.people.setRain(rainy)
    this.signals.seconds.value = clock
    this.signals.square.value.set(plaza?.x??0,plaza?.z??0,plaza?.scale??0,plaza?.time??0)
  }

  setNightFactor(value: number) {
    const night = Math.max(0, Math.min(1, value))
    this.light.color.setScalar(.012 + .988 * night)
    this.signs.night.value = night
    this.warningLight.color.setRGB(.35 + 7.5 * night, .018 + .16 * night, .025 + .10 * night)
  }

  attach(root: Group, data: TileData['furniture'], quality: Quality = 'high',grade?:import('../map/grade').Grade) {
    if (!data) return
    const pose = new Object3D()
    const add = (name: string, geometry: BufferGeometry, material: Material, count: number) => {
      const mesh = new InstancedMesh(geometry, material, count)
      mesh.name = name
      root.add(mesh)
      return mesh
    }
    const ground=(p:Float32Array,j:number)=>grade?.elevation(p[j],p[j+1])??0
    const { lamps, trees } = data
    if (lamps.length) {
      const count = lamps.length / 4
      const posts = add('Streetlight posts', this.posts, this.solid, count)
      const heads = add('Streetlight lenses', this.lamps, this.light, count)
      for (let i = 0; i < count; i++) {
        const j = i * 4
        pose.position.set(lamps[j], lamps[j+3]+ground(lamps,j), lamps[j+1])
        pose.rotation.y = lamps[j+2]
        pose.updateMatrix()
        posts.setMatrixAt(i, pose.matrix)
        heads.setMatrixAt(i, pose.matrix)
      }
      posts.computeBoundingSphere()
      heads.computeBoundingSphere()
    }
    const tint = new Color()
    if (data.crossings?.length) {
      const p=data.crossings
      const mesh=add('Signal gantries',this.signals.geometry,this.signals.material,p.length/4)
      for (let j=0;j<p.length;j+=4) {
        pose.position.set(p[j],p[j+3]+ground(p,j),p[j+1])
        pose.rotation.y=p[j+2]
        pose.updateMatrix()
        mesh.setMatrixAt(j/4,pose.matrix)
      }
      mesh.computeBoundingSphere()
    }
    if (data.walks?.length) {
      const p=data.walks
      const mesh=add('Pedestrians',this.people.geometry,this.people.material,p.length/5)
      for (let j=0;j<p.length;j+=5) {
        const walk=grade?.sidewalk(p[j],p[j+1],p[j+2],p[j+3])
        pose.position.set(walk?.x??p[j],p[j+4]+(walk?.y??0),walk?.z??p[j+1])
        pose.rotation.y=p[j+2]
        pose.scale.set(1,1,walk?.span??p[j+3])
        pose.updateMatrix()
        // Vertical component of the encoded path tangent. Visibility
        // compaction copies this along with all other matrix elements.
        pose.matrix.elements[9]=walk?.slope??0
        mesh.setMatrixAt(j/5,pose.matrix)
        mesh.setColorAt(j/5,tint.setHex(coatColor(p[j],p[j+1])))
      }
      mesh.visible=quality==='high'
      mesh.computeBoundingSphere()
      pose.scale.setScalar(1)
    }
    if (data.signs?.length) {
      const values = data.signs
      const mesh = add('Storefront signs', this.signs.geometry, this.signs.material, values.length / 6)
      for (let j = 0; j < values.length; j += 6) {
        pose.position.set(values[j], values[j+2]+ground(values,j), values[j+1])
        pose.rotation.y = values[j+3]
        pose.scale.set(1, values[j+4], 1)
        pose.updateMatrix()
        mesh.setMatrixAt(j / 6, pose.matrix)
        mesh.setColorAt(j / 6, tint.setHex(shopColors[values[j+5]]))
      }
      mesh.computeBoundingSphere()
    }
    if (data.beacons?.length) {
      const values = data.beacons
      const mesh = add('Rooftop beacons', this.beacon, this.warningLight, values.length / 3)
      pose.scale.setScalar(1)
      pose.rotation.y = 0
      for (let j = 0; j < values.length; j += 3) {
        pose.position.set(values[j], values[j+2]+ground(values,j), values[j+1])
        pose.updateMatrix()
        mesh.setMatrixAt(j / 3, pose.matrix)
      }
      mesh.computeBoundingSphere()
    }
    function plant(name: string, values: Float32Array, geometry: BufferGeometry, material: Material, shrub: boolean) {
      const mesh = add(name, geometry, material, values.length / 4)
      for (let j = 0; j < values.length; j += 4) {
        pose.position.set(values[j], .035+ground(values,j), values[j+1])
        pose.rotation.y = values[j+2]
        const scale = values[j+3], shape = Math.sin(values[j+2] * 1.73)
        pose.scale.set(scale * (1 + .09*shape), scale * (1 - .09*shape), scale)
        pose.updateMatrix()
        mesh.setMatrixAt(j / 4, pose.matrix)
        mesh.setColorAt(j / 4, plantTint(values[j], values[j+1], shrub, tint))
      }
      mesh.computeBoundingSphere()
      return mesh
    }
    const high = quality === 'high'
    if (trees.length) {
      const treesMesh = plant('Street trees', trees, high ? this.highTrees : this.fastTrees, high ? this.foliage : this.solid, false)
      // Cover both crowns while all original transforms are available.
      // A later quality change may only have a compacted prefix in the GPU data.
      if (treesMesh.boundingSphere) treesMesh.boundingSphere.radius += 3
    }
    if (data.shrubs?.length) {
      const mesh = plant('Street shrubs', data.shrubs, this.shrubs, this.foliage, true)
      mesh.visible = high
    }
  }

  setQuality(root: Group, quality: Quality) {
    const high = quality === 'high'
    const trees = root.getObjectByName('Street trees')
    if (trees instanceof InstancedMesh) {
      trees.geometry = high ? this.highTrees : this.fastTrees
      trees.material = high ? this.foliage : this.solid
    }
    const walkers = root.getObjectByName('Pedestrians')
    if (walkers) walkers.visible = high
    const shrubs = root.getObjectByName('Street shrubs')
    if (shrubs) shrubs.visible = high
  }

  dispose() {
    this.signs.dispose()
    for (const model of [this.signals,this.people]) {
      model.geometry.dispose()
      model.material.dispose()
    }
    this.beacon.dispose()
    this.warningLight.dispose()
    this.posts.dispose()
    this.lamps.dispose()
    this.fastTrees.dispose()
    this.highTrees.dispose()
    this.shrubs.dispose()
    this.leafMap.dispose()
    this.foliage.dispose()
    this.solid.dispose()
    this.light.dispose()
  }
}
