import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig(({ command }) => ({
  base: './',
  // Node's regression tests use SSR middleware only and close each server
  // after the test file. They have no browser session to pre-bundle for.
  optimizeDeps: process.env.NODE_TEST_CONTEXT ? { noDiscovery: true, include: [] } : undefined,
  // Rollup can keep materials and loaders used only by photogrammetry in
  // the optional chunk when it sees Three's individual source modules.
  resolve: { alias: command === 'build' ? [
    { find: /^three$/, replacement: fileURLToPath(import.meta.resolve('three/src/Three.js')) },
  ] : [] },
  build: {
    rollupOptions: { output: {
      manualChunks(id) {
        if (id.endsWith('/src/renderers/WebGLRenderer.js')) return 'three'
        if (id.endsWith('/src/map/grade.ts') || id.includes('/src/data/nob-hill.bin')) return 'grade'
        if (id.endsWith('/src/visuals/sky.ts') || id.endsWith('/src/visuals/observatory.ts')) return 'celestial'
        if (id.endsWith('/src/visuals/landscape.ts')) return 'landscape'
        if (id.endsWith('/src/vehicle/garage.ts')) return 'garage'
        if (id.includes('/src/ui/')) return 'instruments'
        if (id.includes('/src/game/')) return 'expedition'
        if (id.includes('/src/vehicle/')) return 'vehicles'
      },
    } },
  },
}))
