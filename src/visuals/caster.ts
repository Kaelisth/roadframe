import { MeshDepthMaterial, RGBADepthPacking, type Material } from 'three'

const pairs=new WeakMap<Material,MeshDepthMaterial>()

/** Three's implicit shadow-depth material lives for the life of the GL
 * context. Pair each opaque caster with its colour material instead. LODs
 * may share the pair and release it when the last owner leaves the scene. */
export function shadowFor(owner:Material){
  const shared=pairs.get(owner)
  if(shared)return shared
  const depth=new MeshDepthMaterial({depthPacking:RGBADepthPacking})
  function release(){
    pairs.delete(owner)
    owner.removeEventListener('dispose',release)
    depth.dispose()
  }
  pairs.set(owner,depth)
  owner.addEventListener('dispose',release)
  return depth
}
