import assert from 'node:assert/strict'
import {after,test} from 'node:test'
import {createServer} from 'vite'

const server=await createServer({server:{middlewareMode:true,hmr:false,ws:false},appType:'custom'})
after(()=>server.close())
const {ownRenderer}=await server.ssrLoadModule('/src/core/rendererOwner.ts')

function context(){
  let id=0
  const live=new Set(),deleted=[]
  function create(){
    assert.equal(this,gl)
    const handle=++id
    live.add(handle)
    return handle
  }
  function release(handle){
    assert.ok(live.delete(handle),'unexpected deletion of '+handle)
    deleted.push(handle)
  }
  const gl=Object.create({createTexture:create,deleteTexture:release,deleteFramebuffer:release,isContextLost:()=>false})
  Object.defineProperty(gl,'createFramebuffer',{value:create,writable:false,configurable:true})
  const canvas=new EventTarget()
  const check=()=>{
    assert.equal(Object.hasOwn(gl,'createTexture'),false)
    assert.deepEqual(Object.getOwnPropertyDescriptor(gl,'createFramebuffer'),
      {value:create,writable:false,enumerable:false,configurable:true})
  }
  function init(){
    for(let i=0;i<4;i++)gl.createTexture()
    for(let i=0;i<3;i++)gl.createFramebuffer()
  }
  return {gl,canvas,init,check,live,deleted}
}

test('renderer disposal deletes only handles created during construction on a reused WebGL canvas',()=>{
  const {gl,canvas,init,check,live,deleted}=context()
  const keep=gl.createTexture()
  for(let i=0;i<10;i++){
    const owner=ownRenderer(canvas,gl,()=>{init();return i})
    check()
    assert.equal(i,owner.renderer)
    const user=gl.createFramebuffer()
    assert.equal(live.size,9)
    owner.dispose();owner.dispose()
    assert.equal(live.size,2)
    assert.ok(live.has(keep))
    assert.equal(deleted.length,7+i*8)
    gl.deleteFramebuffer(user)
  }
  check()
  assert.deepEqual([...live],[keep])
})

test('GL loss invalidates old handles and a context restore registers only the replacement generation',()=>{
  const {gl,canvas,init,check,live,deleted}=context()
  const owner=ownRenderer(canvas,gl,()=>{
    canvas.addEventListener('webglcontextrestored',init)
    init()
  })
  canvas.dispatchEvent(new Event('webglcontextlost'))
  live.clear()
  canvas.dispatchEvent(new Event('webglcontextrestored'))
  check()
  assert.equal(live.size,7)
  canvas.removeEventListener('webglcontextrestored',init)
  owner.dispose()
  assert.equal(live.size,0)
  assert.equal(deleted.length,7)
  canvas.dispatchEvent(new Event('webglcontextrestored'))
  check()
})

test('partial renderer construction releases its handles and restores native hooks on error',()=>{
  const {gl,canvas,init,check,live}=context()
  assert.throws(()=>ownRenderer(canvas,gl,()=>{init();throw Error('GPU unavailable')}),/GPU unavailable/)
  check()
  assert.equal(live.size,0)
})
