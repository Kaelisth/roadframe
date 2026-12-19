import { readFile } from 'node:fs/promises'

// Keep notices with the downloadable app, including the decoder binaries
// distributed by Three.js. Read the installed version of each font's OFL.
export async function notices() {
  const entries = [
    'Roadframe · Third-party notices',
    'Atlantic Road · FV64 · Personal driving simulation only. Not for navigation.\n' +
    '© Kartverket · DTM and DOM · CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/\n' +
    'https://www.kartverket.no/en/api-and-data/terms-of-use · Clipped, resampled terrain, fitted heights and derivative contours by Roadframe.\n' +
    'Data made available by Statens vegvesen under the Norwegian Licence for Open Government Data (NLOD) 1.0.\n' +
    'https://data.norge.no/nlod/no/1.0 · NVDB road network and road objects via https://nvdbapiles.atlas.vegvesen.no/\n' +
    'Roadframe reprojected and simplified the alignments, corrected elevations and modelled structures, signs and markings.\n' +
    'Contains modified Copernicus Sentinel data 2025 · S2C_32VMQ_20250716_0_L2A via Element 84 Earth Search.\n' +
    'Overture Maps Foundation · Buildings 2026-12-16.0 · https://docs.overturemaps.org/attribution/\n' +
    '© OpenStreetMap contributors · https://www.openstreetmap.org/copyright · Microsoft ML Buildings\n' +
    'Derived cottage footprints and chart outlines under ODbL 1.0 · https://opendatacommons.org/licenses/odbl/1-0/\n' +
    'https://github.com/Kaelisth/roadframe/tree/main/src/data/norway · cottage polygons reoriented and folded with surface returns.\n' +
    'https://github.com/Kaelisth/roadframe/tree/main/scripts/geodata · processing scripts and provenance.',
    'Shibuya buildings, facade colour, transport surfaces, street furniture, trees and bridges · Derived by Roadframe from 3D City Model (Shibuya, Minato, Meguro, Setagaya, 2025)\n' +
    '© Ministry of Land, Infrastructure, Transport and Tourism, Japan · Project PLATEAU\n' +
    'https://www.mlit.go.jp/plateau/open-data/ · CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/\n' +
    'Converted from LoD2 buildings and facade imagery, aggregate floor colours and LoD3 transport geometry, simplified, clipped, reprojected and styled.\n' +
    '渋谷駅周辺　出典：国土地理院ウェブサイト https://maps.gsi.go.jp/development/ichiran.html\n' +
    '国土地理院の標高タイルと全国最新写真（シームレス）を加工して作成\n' +
    'https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html · PDL 1.0',
    'Tokyo Bay · © OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright\n' +
    'Tokyo extract from BBBike, Dec 2026 · https://download.bbbike.org/osm/bbbike/Tokyo/\n' +
    '© Ministry of Land, Infrastructure, Transport and Tourism, Japan · Project PLATEAU\n' +
    '3D City Model, 2025 · Minato, Shinagawa, Chuo and Koto · https://www.mlit.go.jp/plateau/open-data/\n' +
    'CC BY 4.0 · https://creativecommons.org/licenses/by/4.0/ · Geometry clipped, quantised and stylised by Roadframe.\n' +
    '東京湾　出典：国土地理院ウェブサイト https://maps.gsi.go.jp/development/ichiran.html\n' +
    '国土地理院の標高タイルと全国最新写真（シームレス）を加工して作成\n' +
    'https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html · PDL 1.0\n' +
    'Modified alignments, fictional traffic and fixtures. Derived GIS data and rebuild scripts at\n' +
    'https://github.com/Kaelisth/roadframe/tree/main/src/data/atlas/daiba and /scripts/geodata.',
    'Port Hercule · © OpenStreetMap contributors · ODbL 1.0 · https://www.openstreetmap.org/copyright\n' +
    'Extract from Geofabrik · https://download.geofabrik.de/europe/monaco.html · Dec 2026.\n' +
    '© IGN France · BD TOPO®, BD ORTHO® and LiDAR HD terrain and surface grids accessed 17 December 2026.\n' +
    'https://geoservices.ign.fr/ · https://data.geopf.fr/ · Licence Ouverte / Open Licence 2.0\n' +
    'https://www.etalab.gouv.fr/licence-ouverte-open-licence/ · Maps reprojected, filtered and joined with OSM.\n' +
    'Course, terrain and roof shapes, material classes, berths and vegetation derived by Roadframe.\n' +
    'Distant elevation from Mapzen terrain tiles. All circuit furniture and events are artistic interpretations.',
    'New York · City of New York · Office of Technology and Innovation · NYC Open Data\n' +
    'NYC 3-D Building Model · https://data.cityofnewyork.us/d/tnru-abg2 · DA12 + DA19 (2014 survey)\n' +
    'Building Footprints · https://data.cityofnewyork.us/d/5zhs-2jue\n' +
    'NYC Parks · Forestry Tree Points · https://data.cityofnewyork.us/d/hn5i-inap\n' +
    'East River · USGS 3DEP NY_NewYorkCity, USGS and USDA NAIP, The National Map\n' +
    'OpenStreetMap contributors · East River shoreline, parks and piers (ODbL 1.0)\n' +
    'Realigned, checked for changes, clipped, triangulated, quantised and styled by Roadframe.\n' +
    'Architectural facades, lighting, new tower crowns and updated extrusions are interpretations.',
    'Paris · © Ville de Paris · https://opendata.paris.fr/ · ODbL 1.0 · https://opendatacommons.org/licenses/odbl/1-0/\n' +
    'Derived from Volumes bâtis, Plan de voirie (chaussées, emprises de trottoirs, passages piétons), Les arbres and Éclairage public.\n' +
    'Reprojected and filtered. The roof profiles and fixture models are interpretations by Roadframe.',
    'San Francisco Street Tree Inventory · San Francisco Public Works · https://data.sfgov.org/d/tkzw-k3nq\n' +
    'PDDL 1.0 · https://opendatacommons.org/licenses/pddl/1-0/ · Positions and diameter filtered against the OpenStreetMap street extract.',
    'San Francisco · City and County of San Francisco, DataSF · PDDL 1.0 · https://opendatacommons.org/licenses/pddl/1-0/\n' +
    'Building Footprints 2016 · https://data.sfgov.org/d/ynuv-fyni\n' +
    'Tall Buildings Inventory · https://data.sfgov.org/d/5kya-mfst\n' +
    'Assessor records (grouped building attributes) · https://data.sfgov.org/d/wv5m-vpq2\n' +
    'Surface and roof data · USGS 3DEP CA_SanFrancisco_1_B23 · USGS and USDA NAIP, The National Map\n' +
    'Golden Gate and Marin Headlands · USGS 3DEP CA_SanFrancisco_1_B23, USDA NAIP, OpenStreetMap contributors and Mapzen Terrarium\n' +
    'I-80 and Yerba Buena Island · USGS 3DEP CA_SanFrancisco_1_B23 and CA_AlamedaCo_2_2021 · USGS and USDA NAIP, The National Map\n' +
    'Roadframe derived the hillside grid, roof tiers and colour classes. Architectural details are reconstructions.',
    'Offline street extracts · © OpenStreetMap contributors · ODbL 1.0 · https://opendatacommons.org/licenses/odbl/1-0/\n' +
    'Derived from OpenFreeMap vector tiles by selecting public attributes and geographic subsets, then repacking.\n' +
    'Database files and recipe · https://github.com/Kaelisth/roadframe/tree/main/src/data/atlas',
    'Highway 1, Route 120, Route 19 and US 163 · OSM road alignment, relief, land use and curve labels · ODbL 1.0\n' +
    'https://github.com/Kaelisth/roadframe/tree/main/scripts/geodata\n' +
    'https://github.com/Kaelisth/roadframe/tree/main/src/data/relief',
    'Furka Pass · © swisstopo · Swiss Federal Office of Topography · https://www.swisstopo.admin.ch/\n' +
    'swissALTI3D, SWISSIMAGE, swissTLM3D and swissBUILDINGS3D 3.0 · https://data.geo.admin.ch/\n' +
    'Reprojected, clipped and adapted for the road profile, mesh, surface colour, roof and wall geometry.\n' +
    'The hotel facade, operating appearance and equipment are an artistic reconstruction.',
    'Big Sur · USGS 3DEP 1 m DEM, CA_AZ_FEMA_R9_Lidar_2017_D18, tile 10_x59y403\n' +
    'Monument Valley · USGS 3DEP 1 m DEM, UT_WestEast_B22, UTM zone 12, and 1/3 arc-second DEM\n' +
    'USGS, USDA, The National Map: Orthoimagery. January 09, 2025 · NAIP vegetation indices\n' +
    'https://www.usgs.gov/the-national-map-data-delivery',
    '日光・いろは坂　出典：国土地理院ウェブサイト https://maps.gsi.go.jp/development/ichiran.html#dem5a\n' +
    '国土地理院の標高タイル（基盤地図情報数値標高モデル DEM5A）を加工して作成\n' +
    'https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html · PDL 1.0',
    '河口湖・富士山　出典：国土地理院ウェブサイト https://maps.gsi.go.jp/development/ichiran.html\n' +
    '地理院タイル（標高タイル DEM・DEM5A 及び全国最新写真（シームレス））を加工して作成\n' +
    'https://www.gsi.go.jp/kikakuchousei/kikakuchousei40182.html · PDL 1.0',
    'Contains modified Copernicus Sentinel data 2024, 2025\n' +
    'Vegetation, seasonal colour and shore masks derived from Sentinel-2 L2A, accessed via Earth Search.\n' +
    'https://registry.opendata.aws/sentinel-2-l2a-cogs/ · https://dataspace.copernicus.eu/',
    'Night sky · NASA’s Scientific Visualization Studio, Ernie Wright · Deep Star Maps 2020\n' +
    'https://svs.gsfc.nasa.gov/4851/ · Hipparcos-2, Tycho-2 and Gaia DR2 (Gaia team/ESA).\n' +
    'Roadframe derived an angular point field and a reduced diffuse radiance map for artistic use.',
    'Lunar albedo · NASA’s Scientific Visualization Studio, Ernie Wright · CGI Moon Kit\n' +
    'https://svs.gsfc.nasa.gov/4720/ · LRO / LROC WAC, NASA/GSFC/Arizona State University.\n' +
    'Near-side reflectance sampled by Roadframe. Illumination, phase and placement are artistic choices.',
    'Scans · Poly Haven · CC0 1.0 · https://polyhaven.com/license · https://creativecommons.org/publicdomain/zero/1.0/\n' +
    'Reduced meshes and baked colour · boulder_01 (Rico Cilliers), rock_07 (Jenelle van Heerden),\n' +
    'rock_face_01 (Dario Barresi), coast_rocks_03 (Rob Tuytel, Rico Cilliers).\n' +
    'Packed diffuse and normal detail · cliff_side (James Ray Cock, Jenelle van Heerden, Dario Barresi),\n' +
    'rock_face_03 (Dario Barresi, Rico Cilliers), aerial_ground_rock (Rob Tuytel),\n' +
    'sand_rocks_small_01 (Rob Tuytel, Rico Cilliers), simplified for roadside gravel.\n' +
    'wild_rooibos_bush (James Ray Cock, Jenelle van Heerden), woody skeleton adapted with new leaf geometry.\n' +
    'trident_maple_bark (Charlotte Baglioni), asphalt_04 (Jenelle van Heerden, Sergej Majboroda).\n' +
    'castle_wall_slates (Rob Tuytel) · reduced stone courses for the hotel.\n' +
    'Source asset pages · https://polyhaven.com/a/ followed by the corresponding ID.',
    'Terrain · Mapzen / Tilezen, derived from open Terrarium elevation tiles on AWS.\n' +
    'United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey.\n' +
    'Global ETOPO1 terrain data, U.S. National Oceanic and Atmospheric Administration.\n' +
    'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
    '© OpenStreetMap contributors · https://www.openstreetmap.org/copyright\n' +
    '© OpenMapTiles · https://openmaptiles.org/\nOpenFreeMap · https://openfreemap.org/',
  ]
  for (const name of ['@fontsource-variable/inter', '@fontsource/barlow', '@fontsource/barlow-condensed',
    'three', 'pbf', 'earcut', 'polygon-clipping', 'splaytree', 'robust-predicates', '@mapbox/point-geometry', '@mapbox/vector-tile', '3d-tiles-renderer']) {
    const root = new URL('../node_modules/'+name+'/', import.meta.url)
    const {version} = JSON.parse(await readFile(new URL('package.json',root),'utf8'))
    const file = name==='splaytree'?'Readme.md':name==='polygon-clipping'?'LICENSE.md':name==='@mapbox/vector-tile'?'LICENSE.txt':'LICENSE'
    const source = await readFile(new URL(file,root),'utf8')
    const license = name==='splaytree'?source.slice(source.lastIndexOf('## License')):source
    const extra = name==='3d-tiles-renderer'
      ? '\nGoogle Draco · https://github.com/google/draco\nBasis Universal · https://github.com/BinomialLLC/basis_universal'
      : ''
    entries.push(name+' '+version+extra+'\n\n'+license.trim())
  }
  entries.push(await readFile(new URL('three-addons-notices.txt',import.meta.url),'utf8'))
  return entries.join('\n\n========================================\n\n')
}
