import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig(({ command }) => ({
  base: './',
  // Node's regression tests use SSR middleware only and close each server
  // after the test file. They have no browser session to pre-bundle for.
  optimizeDeps: process.env.NODE_TEST_CONTEXT ? { noDiscovery: true, include: [] } : { entries: ['index.html'] },
  // Rollup can keep materials and loaders used only by photogrammetry in
  // the optional chunk when it sees Three's individual source modules.
  resolve: { alias: command === 'build' ? [
    { find: /^three$/, replacement: fileURLToPath(import.meta.resolve('three/src/Three.js')) },
  ] : [] },
  build: {
    rollupOptions: {
      onwarn(warning, warn) {
        // A lazy survey must not run the game before the geographic
        // constants have initialized. Catch chunk cycles at packaging.
        if(warning.code==='CIRCULAR_CHUNK')throw new Error(warning.message)
        warn(warning)
      },
      output: {
      manualChunks(id) {
        if (id.endsWith('/src/renderers/WebGLRenderer.js')) return 'three'
        // Survey evaluators are also consumed by the route solver. Keep
        // their geographic constants upstream of gameplay code in Rollup.
        if (id.endsWith('/src/map/grade.ts') || id.endsWith('/src/map/harbour.ts') ||
          id.endsWith('/src/map/roadSurface.ts') || id.endsWith('/src/map/fork.ts') ||
          id.includes('/src/data/nob-hill.bin') ||
          id.endsWith('/src/core/geo.ts') || id.endsWith('/src/core/cities.ts')) return 'grade'
        if (id.endsWith('/src/visuals/sky.ts') || id.endsWith('/src/visuals/observatory.ts')) return 'celestial'
        if (id.endsWith('/src/visuals/landscape.ts')) return 'landscape'
        if (id.endsWith('/src/vehicle/garage.ts')) return 'garage'
        if (id.includes('/src/ui/')) return 'instruments'
        if (/\/src\/game\/(expressTraffic|bayCircuits)\.ts$/.test(id)) return 'bay-events'
        if (id.includes('/src/game/')) return 'expedition'
        if (id.includes('/src/vehicle/')) return 'vehicles'
      },
    } },
  },
}))
