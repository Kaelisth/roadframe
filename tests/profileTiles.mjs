// Compare the Worker mesh payload with float normals/colors for the very same
// vertices. Optional input is a private directory of z14 XYZ parent tiles.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createServer } from 'vite'

const source = process.argv[2]
const server = await createServer({
  server:{ middlewareMode:true, hmr:false, ws:false },
  optimizeDeps:{ noDiscovery:true, include:[] },
  appType:'custom',
})
const mib = bytes => (bytes / 1024 ** 2).toFixed(2)
async function input(id) {
  if (!source) return {source:'mock'}
  const sourceId = {z:14, x:id.x>>1, y:id.y>>1}
  const file = await readFile(join(source,`14-${sourceId.x}-${sourceId.y}.pbf`))
  return {sourceId,source:'live',bytes:file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength)}
}

try {
  const {assemble} = await server.ssrLoadModule('/src/workers/assemble.ts')
  const {LocalFrame} = await server.ssrLoadModule('/src/core/geo.ts')
  const {DESTINATIONS} = await server.ssrLoadModule('/src/core/cities.ts')
  for (const city of DESTINATIONS) {
    const frame = new LocalFrame()
    frame.reset(city.lon,city.lat)
    const center = frame.tileAt(0,0)
    let size = 0, uncompressed = 0, triangles = 0
    for (let dy=-1;dy<=1;dy++) for (let dx=-1;dx<=1;dx++) {
      const id = {z:15,x:center.x+dx,y:center.y+dy}
      const data = assemble({id,size:frame.tileGroundSize(id),...await input(id)})
      for (const mesh of Object.values(data.meshes)) {
        assert.ok(mesh.normals instanceof Int8Array && mesh.colors instanceof Uint8Array)
        triangles += mesh.indices.length/3
        for (const buffer of Object.values(mesh)) {
          size += buffer.byteLength
          uncompressed += (buffer===mesh.normals || buffer===mesh.colors)
            ? buffer.length * Float32Array.BYTES_PER_ELEMENT : buffer.byteLength
        }
      }
    }
    console.log(city.id, triangles, 'triangles,', mib(uncompressed), '→', mib(size),
      'MiB of static mesh arrays,', (100*(1-size/uncompressed)).toFixed(1)+'% smaller')
  }
} finally {
  await server.close()
}
