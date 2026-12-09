// Observe the browser's WebGL calls without adding a test API to the simulator.
(() => {
  const api = WebGL2RenderingContext.prototype
  const kinds = ['Buffer', 'Texture', 'VertexArray', 'Framebuffer', 'Renderbuffer', 'Program']
  const handles = Object.fromEntries(kinds.map(kind => [kind, new Set()]))
  const probe = { frame: 0, images: {} }
  let gl, captureName

  for (const kind of kinds) {
    const create = api['create' + kind], remove = api['delete' + kind]
    api['create' + kind] = function (...args) {
      gl = this
      const handle = create.apply(this, args)
      if (handle) handles[kind].add(handle)
      return handle
    }
    api['delete' + kind] = function (handle) {
      handles[kind].delete(handle)
      return remove.call(this, handle)
    }
  }

  let defaultTarget = false
  const bind = api.bindFramebuffer
  api.bindFramebuffer = function (target, fb) {
    if (target !== this.READ_FRAMEBUFFER) defaultTarget = fb === null
    return bind.call(this, target, fb)
  }
  for (const name of ['drawArrays', 'drawElements']) {
    const draw = api[name]
    api[name] = function (...args) {
      const result = draw.apply(this, args)
      // The final output pass is the only pass drawing to the default framebuffer.
      if (defaultTarget) {
        probe.frame++
        if (captureName) {
          const { drawingBufferWidth: w, drawingBufferHeight: h } = this
          const pixels = new Uint8Array(w * h * 4)
          this.readPixels(0, 0, w, h, this.RGBA, this.UNSIGNED_BYTE, pixels)
          probe.images[captureName] = pixels
          captureName = undefined
        }
      }
      return result
    }
  }
  probe.capture = name => { captureName = name }
  probe.difference = (a, b) => {
    const first = probe.images[a], second = probe.images[b]
    let sum = 0
    for (let i = 0; i < first.length; i += 4) {
      for (let c = 0; c < 3; c++) sum += Math.abs(first[i + c] - second[i + c])
    }
    return sum / (first.length / 4 * 3)
  }
  probe.resources = () => ({
    contextLost: gl.isContextLost(),
    unreleased: Object.fromEntries(kinds.map(kind => [kind, handles[kind].size])),
    alive: Object.fromEntries(kinds.map(kind => [kind,
      [...handles[kind]].filter(handle => gl['is' + kind](handle)).length])),
  })
  window.graphicsProbe = probe
})()
