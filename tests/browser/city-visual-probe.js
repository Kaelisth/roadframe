// Install only in the test tab. Three's devtools observer exposes the actual renderer
// without adding debug entry points to the production application.
(() => {
  const q = window.cityProbe = { frame: 0, shot: null, tileSources: new Map() }
  // Use the original Worker indices for whole-tile overlap tests even when
  // the GPU index prefix has been culled to the visible street blocks.
  const indices = new WeakMap(), sources = new WeakMap()
  const NativeWorker = Worker
  window.Worker = class extends NativeWorker {
    constructor(...args) {
      super(...args)
      this.addEventListener('message', event => {
        const tile = event.data?.data
        for (const batch of Object.values(tile?.meshes ?? {})) {
          if (batch) { indices.set(batch.positions, batch.indices); sources.set(batch.positions, tile.source) }
        }
        if (tile?.id) q.tileSources.set('tile-' + [tile.id.z, tile.id.x, tile.id.y].join('/'), tile.source)
      })
    }
  }
  const devtools = window.__THREE_DEVTOOLS__ = new EventTarget()
  devtools.addEventListener('observe', ({ detail: renderer }) => {
    if (!renderer.isWebGLRenderer) return
    q.renderer = renderer
    const original = renderer.render.bind(renderer)
    renderer.render = (scene, camera) => {
      if (!camera.layers.isEnabled(0) || !scene.isScene || !scene.children.some(child => child.name.startsWith('tile-'))) {
        if (!q.loading) return original(scene, camera)
        return
      }
      q.scene = scene
      q.camera = camera
      ++q.frame
      const roots = q.tiles()
      if (q.loading) return
      if (!q.shot) return original(scene, camera)
      // Change only the inspection camera during this RenderPass. Follow/teleport
      // and frustum culling continue to run in the unmodified production app.
      const eye = camera.position.clone(), orientation = camera.quaternion.clone(), up = camera.up.clone()
      const [near, far, fov] = [camera.near, camera.far, camera.fov]
      if (q.shot === 'overview') {
        const xs = roots.map(root => root.position.x), zs = roots.map(root => root.position.z)
        const cx = Math.min(...xs) + .75 * (Math.max(...xs) - Math.min(...xs))
        const cz = Math.min(...zs) + .75 * (Math.max(...zs) - Math.min(...zs))
        camera.position.set(cx, 4400, cz)
        camera.up.set(0, 0, -1)
        camera.fov = 61
        camera.far = 16000
        camera.lookAt(cx, 0, cz)
      } else if (q.shot.orientation) {
        camera.position.copy(q.shot.position)
        camera.quaternion.copy(q.shot.orientation)
        camera.fov = q.shot.fov
      } else {
        const { eye, target } = q.shot
        camera.position.fromArray(eye)
        camera.up.set(0, 1, 0)
        camera.fov = q.shot.fov
        camera.lookAt(...target)
      }
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
      q.drawnTiles = new Set()
      q.drawnLandmarks = new Set()
      original(scene, camera)
      camera.position.copy(eye)
      camera.quaternion.copy(orientation)
      camera.up.copy(up)
      camera.near = near
      camera.far = far
      camera.fov = fov
      camera.updateProjectionMatrix()
      camera.updateMatrixWorld()
    }
  })
  q.tiles = () => (q.scene?.children ?? []).filter(o => o.name.startsWith('tile-'))
  q.watch = () => {
    q.scene.traverseVisible(o => {
      if (!o.isMesh || o.onBeforeRender.cityProbe) return
      let root = o
      while (root.parent && !/^(tile-|Landmark · )/.test(root.name)) root = root.parent
      if (!root.parent) return
      const before = o.onBeforeRender
      o.onBeforeRender = function (...args) {
        const seen = root.name.startsWith('tile-') ? q.drawnTiles : q.drawnLandmarks
        seen?.add(root.name)
        return before.apply(this, args)
      }
      o.onBeforeRender.cityProbe = true
    })
  }
  q.snap = () => {
    const roots = q.tiles(), counts = {}, visible = {}
    for (const tile of roots) for (const mesh of tile.children) {
      if (mesh.isInstancedMesh) counts[mesh.name] = (counts[mesh.name] ?? 0) + mesh.count
      if (mesh.isMesh && mesh.visible) visible[mesh.name] = (visible[mesh.name] ?? 0) + 1
    }
    return { tiles: roots.length, live: roots.filter(r => {
        const batch = r.children.find(o => o.isMesh && !o.isInstancedMesh)
        return (sources.get(batch?.geometry.attributes.position.array) ?? q.tileSources.get(r.name)) === 'live'
      }).length,
      instances: counts, visible, drawn: q.drawnTiles?.size ?? 0, landmarks: [...q.drawnLandmarks ?? []],
      calls: q.renderer?.info.render.calls, triangles: q.renderer?.info.render.triangles,
      textures: q.renderer?.info.memory.textures }
  }
  q.stateAt = id => {
    const marker = q.scene.getObjectByName('Landmark · ' + id)
    if (!marker) return null
    let height = 0, meshes = 0
    marker.updateWorldMatrix(true, true)
    marker.traverseVisible(o => {
      if (!o.isMesh) return
      o.geometry.computeBoundingBox()
      height = Math.max(height, o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld).max.y)
      meshes++
    })
    // Sample the OSM batch at the actual map anchor. Any horizontal triangle
    // above it would render a second roof across the model (including the arch).
    let roofOverAnchor = 0, parapetFaces = 0, pavementFaces = 0
    // Nine samples inside the footprint, including the opening in the arch.
    const [w,d,yaw,east,south] = {
      tokyo: [41,28,.30,-1,-9], 'san-francisco': [50,50,.16,1,3],
      'new-york': [124,52,-.51,3,-3], paris: [48,25,1.13,3,2],
    }[id]
    const samples = []
    for (const u of [-.36,0,.36]) for (const v of [-.36,0,.36]) {
      samples.push(marker.position.clone().set(
        marker.position.x + east + w*u*Math.cos(yaw) + d*v*Math.sin(yaw), 0,
        marker.position.z + south - w*u*Math.sin(yaw) + d*v*Math.cos(yaw)))
    }
    for (const tile of q.tiles()) {
      const building = tile.getObjectByName('buildings')
      const road = tile.getObjectByName('roads')?.geometry
      const info = road?.attributes.roadInfo
      const roadIndices = info && (indices.get(road.attributes.position.array) ?? road.index.array)
      if (info) for (let i = 0; i < roadIndices.length; i += 3) {
        if (info.getZ(roadIndices[i]) !== 2) continue
        for (let corner = 0; corner < 3; corner++) {
          const j = roadIndices[i+corner], u = road.attributes.uv.getX(j)
          if (road.attributes.normal.getY(j) > .95 && (u < -.311 || u > info.getX(j) + .311)) {
            pavementFaces++
            break
          }
        }
      }
      if (!building) continue
      const geom = building.geometry, xyz = geom.attributes.position.array, all = indices.get(xyz) ?? geom.index.array
      const local = samples.map(p => building.worldToLocal(p.clone()))
      const xmin = Math.min(...local.map(p=>p.x)), xmax = Math.max(...local.map(p=>p.x))
      const zmin = Math.min(...local.map(p=>p.z)), zmax = Math.max(...local.map(p=>p.z))
      for (let i = 0; i < all.length; i += 3) {
        const a = all[i] * 3, b = all[i + 1] * 3, c = all[i + 2] * 3
        const ya = xyz[a + 1], yb = xyz[b + 1], yc = xyz[c + 1]
        const low = Math.min(ya, yb, yc), high = Math.max(ya, yb, yc)
        if (low >= 9 && Math.abs(high - low - .8) < .025) parapetFaces++
        if (high - low > .001 || low < 3) continue
        if (Math.max(xyz[a],xyz[b],xyz[c]) < xmin || Math.min(xyz[a],xyz[b],xyz[c]) > xmax ||
            Math.max(xyz[a+2],xyz[b+2],xyz[c+2]) < zmin || Math.min(xyz[a+2],xyz[b+2],xyz[c+2]) > zmax) continue
        for (const {x,z} of local) {
          const side = (i, j) => (xyz[j] - xyz[i]) * (z - xyz[i + 2]) - (xyz[j + 2] - xyz[i + 2]) * (x - xyz[i])
          const s = [side(a,b), side(b,c), side(c,a)]
          if (s.every(v => v < -.000001) || s.every(v => v > .000001)) roofOverAnchor = Math.max(roofOverAnchor, high)
        }
      }
    }
    return { pos: marker.position.toArray(), height, meshes, roofOverAnchor, pavementFaces, parapetFaces }
  }
})()
