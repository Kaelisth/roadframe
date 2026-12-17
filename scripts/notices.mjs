import { readFile } from 'node:fs/promises'

// Keep notices with the downloadable app, including the decoder binaries
// distributed by Three.js. Read the installed version of each font's OFL.
export async function notices() {
  const entries = [
    'Roadframe · Third-party notices',
    'Shibuya building and street sections · Derived by Roadframe from 3D City Model (Shibuya, 2025)\n' +
    '© Ministry of Land, Infrastructure, Transport and Tourism, Japan · Project PLATEAU\n' +
    'https://www.mlit.go.jp/plateau/open-data/ · CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/\n' +
    'Converted from LoD2 buildings and LoD3 transport geometry, simplified, clipped, reprojected and styled.',
    'Paris · © Ville de Paris · https://opendata.paris.fr/ · ODbL 1.0 · https://opendatacommons.org/licenses/odbl/1-0/\n' +
    'Derived from Volumes bâtis, Plan de voirie (chaussées, emprises de trottoirs, passages piétons), Les arbres and Éclairage public.\n' +
    'Reprojected and filtered. The roof profiles and fixture models are interpretations by Roadframe.',
    'San Francisco Street Tree Inventory · San Francisco Public Works · https://data.sfgov.org/d/tkzw-k3nq\n' +
    'PDDL 1.0 · https://opendatacommons.org/licenses/pddl/1-0/ · Positions and diameter filtered against the OpenStreetMap street extract.',
    'Offline street extracts · © OpenStreetMap contributors · ODbL 1.0 · https://opendatacommons.org/licenses/odbl/1-0/\n' +
    'Derived from OpenFreeMap vector tiles by selecting public attributes and geographic subsets, then repacking.\n' +
    'Database files and recipe · https://github.com/Kaelisth/roadframe/tree/main/src/data/atlas',
    'Highway 1 and Route 120 · OSM road alignment, relief, land use and curve labels · ODbL 1.0\n' +
    'https://github.com/Kaelisth/roadframe/tree/main/scripts/geodata\n' +
    'https://github.com/Kaelisth/roadframe/tree/main/src/data/relief',
    'Big Sur · USGS 3DEP 1 m DEM, CA_AZ_FEMA_R9_Lidar_2017_D18, tile 10_x59y403\n' +
    'USGS, USDA, The National Map: Orthoimagery. January 09, 2025 · NAIP vegetation indices\n' +
    'https://www.usgs.gov/the-national-map-data-delivery',
    '日光・いろは坂　出典：国土地理院ウェブサイト https://maps.gsi.go.jp/development/ichiran.html#dem5a\n' +
    '国土地理院の標高タイル（基盤地図情報数値標高モデル DEM5A）を加工して作成\n' +
    'https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html · PDL 1.0',
    'Contains modified Copernicus Sentinel data 2024, 2025\n' +
    'Vegetation, seasonal colour and shore masks derived from Sentinel-2 L2A, accessed via Earth Search.\n' +
    'https://registry.opendata.aws/sentinel-2-l2a-cogs/ · https://dataspace.copernicus.eu/',
    'Terrain · Mapzen / Tilezen, derived from open Terrarium elevation tiles on AWS.\n' +
    'United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey.\n' +
    'Global ETOPO1 terrain data, U.S. National Oceanic and Atmospheric Administration.\n' +
    'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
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
