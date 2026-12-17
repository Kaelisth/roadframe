import { RepeatWrapping,Texture } from 'three'

/** A local material-detail map. Rendering, physics and loading the map
 * never block on this optional refinement. A released district cannot
 * install a late decode into another one, even on a rapid High/Fast flip. */
export function finish(url:string,name:string,anisotropy=4){
  const map={value:null as Texture|null},ready={value:false}
  let pending:HTMLImageElement|undefined,failed=false
  function discard(){
    if(pending){
      pending.onload=pending.onerror=null
      pending.removeAttribute('src')
      pending=undefined
    }
    ready.value=false
    map.value?.dispose()
    map.value=null
  }
  return {
    map,ready,
    enable(high:boolean){
      if(!high){discard();return}
      if(map.value||pending||failed||typeof Image==='undefined')return
      const image=pending=new Image()
      image.decoding='async'
      image.onload=()=>{
        if(pending!==image)return
        pending=undefined
        image.onload=image.onerror=null
        const texture=new Texture(image)
        texture.name=name
        texture.wrapS=texture.wrapT=RepeatWrapping
        texture.anisotropy=anisotropy
        texture.needsUpdate=true
        map.value=texture
        ready.value=true
      }
      image.onerror=()=>{
        if(pending!==image)return
        failed=true
        discard()
      }
      image.src=url
    },
    dispose(){failed=true;discard()},
  }
}

// The two photographic slope channels are signed chroma differences.
// See scripts/geodata/scan.mjs. The average of all three decoded values
// approaches zero under minification; day and weather tint remain physical.
export const detailSample=/*glsl*/`
  vec3 mineralSample(vec3 encoded){
    float y=dot(encoded,vec3(.299,.587,.114));
    return vec3((encoded.rb-y)*1.7094,y-.50196);
  }
`
