import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute,
  Group, IcosahedronGeometry, InstancedMesh, MeshBasicMaterial, MeshLambertMaterial, Object3D,
  ShaderChunk, type Material,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { TileData } from '../map/types'

function colored(shape: BufferGeometry, color: Color) {
  const geometry = shape.index ? shape.toNonIndexed() : shape
  if (geometry !== shape) shape.dispose()
  geometry.deleteAttribute('uv')
  const colors = new Float32Array(geometry.getAttribute('position').count * 3)
  for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i)
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
  return geometry
}

function merge(parts: BufferGeometry[]) {
  const geometry = mergeGeometries(parts)!
  for (const part of parts) part.dispose()
  return geometry
}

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
  private readonly posts: BufferGeometry
  private readonly lamps: BufferGeometry
  private readonly trees: BufferGeometry

  constructor() {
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
    this.trees = merge([
      colored(new CylinderGeometry(.17,.25,3.4,5).translate(0,1.7,0), new Color(0x725948)),
      colored(new IcosahedronGeometry(1,0).rotateY(.34).scale(1.92,2.5,1.63).translate(.18,4.0,0), new Color(0x467664)),
      colored(new IcosahedronGeometry(1,0).rotateY(1.0).scale(1.26,1.48,1.36).translate(-.87,3.67,.26), new Color(0x658169)),
    ])
    // Additive surfaces fade to black in fog; adding the sky color would reveal the pool's edge.
    this.light.onBeforeCompile = shader => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <fog_fragment>',
        ShaderChunk.fog_fragment.replace('mix( gl_FragColor.rgb, fogColor, fogFactor )', 'gl_FragColor.rgb * (1.0 - fogFactor)'))
    }
    this.setNightFactor(1)
  }

  setNightFactor(value: number) {
    this.light.color.setScalar(.012 + .988 * Math.max(0, Math.min(1, value)))
  }

  attach(root: Group, data: TileData['furniture']) {
    if (!data) return
    const pose = new Object3D()
    const add = (name: string, geometry: BufferGeometry, material: Material, count: number) => {
      const mesh = new InstancedMesh(geometry, material, count)
      mesh.name = name
      root.add(mesh)
      return mesh
    }
    const { lamps, trees } = data
    if (lamps.length) {
      const count = lamps.length / 4
      const posts = add('Streetlight posts', this.posts, this.solid, count)
      const heads = add('Streetlight lenses', this.lamps, this.light, count)
      for (let i = 0; i < count; i++) {
        const j = i * 4
        pose.position.set(lamps[j], lamps[j+3], lamps[j+1])
        pose.rotation.y = lamps[j+2]
        pose.updateMatrix()
        posts.setMatrixAt(i, pose.matrix)
        heads.setMatrixAt(i, pose.matrix)
      }
      posts.computeBoundingSphere()
      heads.computeBoundingSphere()
    }
    if (trees.length) {
      const mesh = add('Street trees', this.trees, this.solid, trees.length / 4)
      for (let j = 0; j < trees.length; j += 4) {
        pose.position.set(trees[j], .035, trees[j+1])
        pose.rotation.y = trees[j+2]
        pose.scale.setScalar(trees[j+3])
        pose.updateMatrix()
        mesh.setMatrixAt(j / 4, pose.matrix)
      }
      mesh.computeBoundingSphere()
    }
  }

  dispose() {
    this.posts.dispose()
    this.lamps.dispose()
    this.trees.dispose()
    this.solid.dispose()
    this.light.dispose()
  }
}
