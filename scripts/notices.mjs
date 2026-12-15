import { readFile } from 'node:fs/promises'

// Keep notices with the downloadable app, including the decoder binaries
// distributed by Three.js. Read the installed version of each font's OFL.
export async function notices() {
  const entries = [
    'Roadframe · Third-party notices',
    '© OpenStreetMap contributors · https://www.openstreetmap.org/copyright\n' +
    '© OpenMapTiles · https://openmaptiles.org/\nOpenFreeMap · https://openfreemap.org/',
  ]
  for (const name of ['@fontsource-variable/inter', '@fontsource/barlow', '@fontsource/barlow-condensed',
    'three', 'pbf', 'earcut', '@mapbox/point-geometry', '@mapbox/vector-tile', '3d-tiles-renderer']) {
    const root = new URL('../node_modules/'+name+'/', import.meta.url)
    const {version} = JSON.parse(await readFile(new URL('package.json',root),'utf8'))
    const file = name==='@mapbox/vector-tile' ? 'LICENSE.txt' : 'LICENSE'
    const license = await readFile(new URL(file,root),'utf8')
    const extra = name==='3d-tiles-renderer'
      ? '\nGoogle Draco · https://github.com/google/draco\nBasis Universal · https://github.com/BinomialLLC/basis_universal'
      : ''
    entries.push(name+' '+version+extra+'\n\n'+license.trim())
  }
  entries.push(await readFile(new URL('three-addons-notices.txt',import.meta.url),'utf8'))
  return entries.join('\n\n========================================\n\n')
}
