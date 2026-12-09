import { LoadingManager, type WebGLRenderer } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import dracoJs from 'three/examples/jsm/libs/draco/gltf/draco_decoder.js?url'
import dracoWrapper from 'three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url'
import dracoWasm from 'three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url'
import basisJs from 'three/examples/jsm/libs/basis/basis_transcoder.js?url'
import basisWasm from 'three/examples/jsm/libs/basis/basis_transcoder.wasm?url'

const assets: Record<string, string> = { 'draco_decoder.js': dracoJs, 'draco_wasm_wrapper.js': dracoWrapper,
  'draco_decoder.wasm': dracoWasm, 'basis_transcoder.js': basisJs, 'basis_transcoder.wasm': basisWasm }

/** Decoder binaries are same-origin build assets fetched only if the GLB
 * actually declares compression. Finish already-started parses before teardown
 * so a late decoder initialization cannot recreate a worker after disposal. */
export function photoDecoders(manager: LoadingManager, renderer: WebGLRenderer) {
  const resources = new LoadingManager().setURLModifier(path => assets[path] ?? path)
  const draco = new DRACOLoader(resources).setWorkerLimit(2)
  const ktx = new KTX2Loader(resources).setWorkerLimit(2).detectSupport(renderer)
  const loader = new GLTFLoader(manager).setDRACOLoader(draco).setKTX2Loader(ktx)
  let active = 0, stopped = false
  const disposeIdle = () => {
    if (stopped && active === 0) {
      draco.dispose()
      // r180 counts only initialized Basis transcoders in its active total.
      if (ktx.transcoderPending) ktx.dispose()
    }
  }
  const parse = loader.parse.bind(loader)
  loader.parse = (data, path, loaded, failed) => {
    if (stopped) throw new Error('Tile decode cancelled')
    active++
    const finish = () => { active--; disposeIdle() }
    try {
      parse(data, path, gltf => { finish(); loaded(gltf) }, err => { finish(); failed?.(err) })
    } catch (err) { finish(); throw err }
  }
  const pattern = /\.gl(?:tf|b)(?:\?.*)?$/i
  manager.addHandler(pattern, loader)
  return () => {
    manager.removeHandler(pattern)
    stopped = true
    disposeIdle()
  }
}
