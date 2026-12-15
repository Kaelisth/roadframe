// Only resolved by the single-file build, where file: module requests are blocked.
import TileWorker from './tileWorker.ts?worker&inline'
export const createTileWorker = () => new TileWorker()
