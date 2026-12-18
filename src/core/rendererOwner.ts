/**
 * Three r180 creates four private empty samplers and three scratch
 * framebuffers when WebGLRenderer is constructed. They are outside
 * renderer.properties and renderer.dispose(). A hot reload reuses the
 * canvas, so losing the entire context is not a suitable cleanup there.
 *
 * Keep references only during synchronous initialization. No browser
 * prototype is modified. Even the two instance methods have their exact
 * descriptors back before the caller can build a material or a pass.
 */
export function ownRenderer<T>(canvas:HTMLCanvasElement,gl:WebGL2RenderingContext|undefined,make:()=>T){
  const textures:WebGLTexture[]=[],buffers:WebGLFramebuffer[]=[]
  const undo:(()=>void)[]=[]
  function begin() {
    if(!gl)return
    for(const name of ['createTexture','createFramebuffer'] as const){
      const descriptor=Object.getOwnPropertyDescriptor(gl,name)
      if(descriptor?!descriptor.configurable:!Object.isExtensible(gl))continue
      const create=gl[name]
      const owned=name==='createTexture'?textures:buffers
      Object.defineProperty(gl,name,{
        configurable:true,writable:true,enumerable:descriptor?.enumerable??false,
        value:function(this:WebGL2RenderingContext){
          const handle=create.call(this)
          if(this===gl&&handle)owned.push(handle)
          return handle
        },
      })
      undo.push(()=>{
        if(descriptor)Object.defineProperty(gl,name,descriptor)
        else Reflect.deleteProperty(gl,name)
      })
    }
  }
  function end(){
    while(undo.length)undo.pop()!()
  }
  function forget(){
    textures.length=buffers.length=0
  }
  function dispose(){
    canvas.removeEventListener('webglcontextrestored',begin)
    canvas.removeEventListener('webglcontextrestored',end)
    canvas.removeEventListener('webglcontextlost',forget)
    end()
    if(gl&&!gl.isContextLost()){
      for(const buffer of buffers)gl.deleteFramebuffer(buffer)
      for(const texture of textures)gl.deleteTexture(texture)
    }
    forget()
  }

  // Bracket Three's restore listener in the same order as construction.
  // Never pass handles from a lost context to the new GL generation.
  canvas.addEventListener('webglcontextlost',forget)
  canvas.addEventListener('webglcontextrestored',begin)
  try{
    begin()
    const renderer=make()
    canvas.addEventListener('webglcontextrestored',end)
    return {renderer,dispose}
  }catch(error){
    dispose()
    throw error
  }finally{
    end()
  }
}
