export const createTileWorker = () => new Worker(new URL('./tileWorker.ts', import.meta.url), { type: 'module' })
