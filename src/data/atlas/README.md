# Roadframe street and skyline extracts

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). These databases are made available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). They are distributed separately from the application code. They are abridged and may be incomplete, stale or misaligned. They are intended for a driving game. They are unsuitable for real-world navigation.

[OpenFreeMap](https://openfreemap.org/) supplies the source vector tiles using the [OpenMapTiles schema](https://openmaptiles.org/schema/). The source snapshot path and geographic selection are recorded in [scripts/geodata](../../../scripts/geodata/README.md). All extract files in this directory, including the contents of `horizon/`, can be downloaded and reused under the licence above.

## Offline districts

Each `<departure>.bin` is a GZip stream containing four native z14 records (six for Golden Gate, nine for each of Big Sur, Irohazaka, the East River and Lake Kawaguchi, 24 for San Francisco and the East Bay, 25 for each of Monument Valley and Furka Pass) in little-endian order. Each record contains a 16-bit unsigned tile column, a 16-bit unsigned row, a 32-bit unsigned byte count and that many bytes of [Mapbox Vector Tile](https://github.com/mapbox/vector-tile-spec) data. The origin is the northwest corner. The original tile coordinates and path winding are retained. The worker clips these parents into z15 display tiles.

`districts.mjs` removes unrelated layers, unused tags, non-motorized transport classes, some remote building footprints and remote POIs, then re-encodes the features. The transportation layer keeps the OpenMapTiles `ramp` flag so that archived freeway links use the same geometry as the live source. Where OSM supplies neither a positive width nor a lane count, link and carriageway widths are estimates. The initial 3 × 3 tiles surround each departure. Golden Gate includes two extra rows to reach the north anchorage. Each extract is independent of the MLIT and elevation data in the parent directory.

## Bay crossing

- `habitat/i80.json` records the OSM-derived westbound and eastbound centre lines in bridge coordinates, in metres. Both run from San Francisco towards Oakland in ascending station order. `habitat/i80.bin` carries the same corrected drivable paths for distant route planning. Each record contains little-endian z15 x, y, vertex count, width in cm (all uint16), signed direction and layer bytes, flags and uint16 coordinate pairs quantised to the tile extent. The top two flag bits identify the west or east carriageway.
- `habitat/basin.bin` combines OSM water outlines with Mapzen DEM and NAIP-derived terrain statistics. The GZip payload starts with `BAY1` and four uint32 counts for water vertices, water triangles, ground vertices and ground triangles. Water points use two int32 quarter metres, land points use two int16 metres and one int16 sixteenth metre elevation. Horizontal offsets are relative to (3072, −2048) metres east and south of the financial district origin. Triangle indices are uint16 triplets after each vertex block. The final 3 bytes per land vertex describe brightness, vegetation and urban density. See [the data recipe](../../../scripts/geodata/README.md#海湾大桥与耶尔巴布埃纳岛) for separate lidar inputs.

- `src/map/islandRamps.ts` stores four OSM-derived paths from the district extract in the same frame. Only full directed matches receive an interpolated grade from the deck to Yerba Buena Island. `src/map/belvedere.ts` also checks three OSM-derived coordinates at Gletsch station before routing a short driveway around a mapped outbuilding. The two local corrections are covered by the same ODbL notice above.

## Distant skylines

Each `horizon/<departure>.bin` holds consecutive 14-byte oriented building envelopes derived using `horizons.mjs`. Every row has seven little-endian signed 16-bit fields. Divide X and Z by two to obtain horizontal metres east and south of the departure. Divide the width and depth by four, the yaw by 8,000 to get radians and both the base and roof height by two. The display uses a capped, ranked sample of these envelopes beyond the near-field facade meshes.

## Shibuya railway and Hachikō Square

`rail.json` contains four track alignments and a single point of interest. Each pair of integers is in decimetres east and south of 35.6595° N, 139.7004° E. The railway extract is ODbL. The carriage models, service patterns and bridge heights are the game's interpretation.

`california.json` contains two cable car alignments and 35 stop positions. Pairs of integers are decimetres east and south of 37.7913°, −122.4014°. OSM data are ODbL. The model, synthetic timetable and dwell times are original game elements.

The small table of Seventh Avenue wall and sculpture coordinates in `src/map/avenues.ts` comes from the same ODbL extract. Coordinates are metres east and south of 40.758°, −73.9855°. The avenue tests match both ends of each measured wall against the shipped district. The billboards, public seating, colours, stair risers and LED content are artistic interpretations.

## Rebuilding

Install dependencies with `npm ci`. In the repository root, run the following commands with a separate cache directory.

```sh
node scripts/geodata/districts.mjs /path/to/osm-cache
node scripts/geodata/horizons.mjs /path/to/osm-cache
node scripts/geodata/rail.mjs /path/to/osm-cache
node scripts/geodata/cable.mjs /path/to/osm-cache
```

The scripts request each missing parent once and reuse the cache. If the source provider retires the dated snapshot, set `ROADFRAME_TILE_TEMPLATE` to a compatible z14 URL template with `{z}`, `{x}` and `{y}`, use a fresh cache directory and review the recorded geometry before shipping a new snapshot. The game and ordinary builds use the checked-in extracts directly.

## Street inventories

The Paris layers are derived from © [Ville de Paris](https://opendata.paris.fr/) under ODbL 1.0 and the San Francisco trees from [San Francisco Public Works](https://data.sfgov.org/d/tkzw-k3nq) under PDDL 1.0. The derived data are distributed under ODbL 1.0 after clearance filtering against OSM streets. See [source links and conversion](../../../scripts/geodata/README.md).

- `canopy/*.bin` contains five signed little-endian 16-bit integers per tree. Fields are east, south and height in decimetres, diameter in millimetres, and one of seven plant form codes. There are 761 records in San Francisco, 1,308 at Étoile and 3,649 around the Eiffel Tower.
- `lanterns/*.bin` contains six signed little-endian 16-bit integers per pole. The first three fields are east, south and height in decimetres. Divide the bearing by 10,000 to get radians, multiply the colour temperature by ten to get kelvins. The last field selects a historic, single, double or four-arm luminaire. There are 470 and 629 supports respectively.

Both use the departure coordinates in `core/cities.ts`. The Eiffel departure is at the bridge, away from the centre of the survey. Dimensions and placements are simplified for use in a game.

## Mountain and coastal routes

`bixby.bin`, `fuji.bin` and `iroha.bin` each cover a 5 × 5 neighbourhood at z15. Their `habitat/` files contain a 1024 × 1024, four-metre land use raster, followed by line strings. All entries use signed little-endian 16-bit integers.

- Raster runs start at the northwest corner. The upper bits give the run length and the lower three bits denote open, forest, rock, inland water, ocean or a building in that order.
- Each line begins with point count, flags (main road, bridge and tunnel), width in centimetres and signed one-way direction. Coordinate pairs follow in decimetres east and south of the departure. `bends.json` has the kana and metre coordinates of 28 Irohazaka signs in the OSM data. The game places the sign poles on the nearest unoccupied shoulder.
- `monument.bin` covers a 9 × 9 area at z15. Its habitat file follows the same specification but uses 20 cm coordinate steps. `approach.json` extends the initial route planner past the resident 3 × 3 area. Each array contains the z15 column, row, one-way direction, width in centimetres and centimetre X/Z tuples relative to that tile. These preview segments never enter the collision index.
- `furka.bin` covers 9 × 9 tiles at z15. The habitat raster uses 20 cm coordinate steps for the line strings. `habitat/route19.bin` carries the through route beyond the active tiles for trip planning only. Each record has four little-endian 16-bit unsigned integers (tile X, tile Y, point count and width in cm), two signed bytes for direction and road layer, and one byte with bridge, tunnel, start node and end node flags. Each point is two unsigned 16-bit fractions of a tile from its northwest corner.
- In the Kawaguchi chart, `habitat/northShore.bin` is the same planner format as the Swiss approach, with extra road-class bits 4 and 5. `habitat/parking.json` gives the OSM parking locations, in decimetres from the bridge departure. The cable stations in `map/tenjo.ts` and the tour waypoints in `visuals/lakeCourse.ts` derive from the OSM aerialway and ferry paths. The launch times, cable profiles, property enclosures and individual vehicles are imagined.
- `habitat/forecourts.bin` and `habitat/walls.bin` are synthetic scenery derived from the road, vegetation and elevation layers. Both use signed little-endian 16-bit fields. The first begins with a count of POI-derived stalls followed by groups of seven values for all stalls (east and south ×16, elevation ×128, yaw ×10000, slope and camber ×32767, packed vehicle type/finish/end flags). The second holds the same four pose fields followed by a finish code. For reconstruction, source credits and limitations see the [river and mountain surveys](../../../scripts/geodata/README.md).
- The road grades in `../relief/` combine the centreline data with Terrarium, GSI, © swisstopo or USGS elevation fields. These derived databases are also licensed under ODbL 1.0. The synthetic shoulder, curve graphics, bridge designs, vegetation and traffic are game elements.

See [survey reconstruction](../../../scripts/geodata/README.md) for the commands and elevation format.

## Port Hercule and Monte Carlo

The open-street departure (`monte-carlo`) loads `monaco.bin`, four ordinary OpenFreeMap z14 records. The event departure (`monaco`) uses a separate survey in `harbour/`. Its centre is 7.4212652 E, 43.7350269 N. All surface offsets are metres east and south in a local Mercator frame at that latitude. The asphalt, geometry, timing gates, ambient sounds and rain use the same chainage.

- `lap.bin` contains 2,048 signed little-endian 16-bit records of four values each. X/Z deltas use 1/1024 m, surface height and width 1/512 m. The horizontal polyline closes at 3,308.413 m. The surface profile, transition curves and widths are fitted for driving. They do not represent a homologation survey.
- `coast.bin` (MCO1) joins an irregular terrain mesh, water polygons and quantised material fields. `inlet.webp` is a 1536 × 1536 numerical map of ground cover, ambient occlusion and paving. It also describes waterline shadows for the same 196 modelled berths.
- `blocks.bin` (MCT1) includes courtyards, storeys, roof forms and setback parts in 3,998 solids. `berths.bin` (QUAY) contains inferred waterline boxes, 25 pontoons and quay walls. `jardins.bin` stores 2,046 planting sites including 516 individual OSM observations. Heights, vessel type, architectural treatments and species are approximations.
- Sources include [Geofabrik's Monaco extract](https://download.geofabrik.de/europe/monaco.html) © OpenStreetMap contributors, OpenFreeMap and OpenMapTiles (ODbL 1.0), [IGN France](https://geoservices.ign.fr/) BD TOPO®, BD ORTHO® and LiDAR HD terrain and surface **grids** via the [Géoplateforme](https://data.geopf.fr/) on 17 December 2026 ([Open Licence 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/)), and Mapzen / Tilezen Terrarium for the far coast. The mixed databases are published under ODbL 1.0. Source licences continue to apply to their individual contents.
- See [the rebuild procedure](../../../scripts/geodata/README.md). No orthoimages, point cloud or third-party vehicle models are required at runtime.

## Tokyo Bay

Two game loops, survey origin 139.763 E / 35.636 N. Source notices and generation steps are in [the geodata notes](../../../scripts/geodata/README.md#东京湾双层赛道). The data is designed for a driving game. It does not encode the actual legal movements of traffic.

- `daiba/routes.bin` contains two closed signed ribbons. `rail.bin` is the open train alignment. Ordered records have x/z deltas in 1/1024 m, a deck at 1/512 m, an OSM reference station, clear width and two bits for roof shelter and camera clearance. Reference stations use thirds of a metre for the roads and eighths for the rail segment.
- `streets.bin` and `towers.bin` are gzip-compressed, indexed roof and facade geometry with per-building colour, using MLIT PLATEAU 2025 LoD2 models. `water.bin` stores tidal and dry TINs. `inlet.webp` is a three-channel material field. `parkway.bin` carries trees, quay and street segments and inferred parking bays.
- © OpenStreetMap contributors via [BBBike](https://download.bbbike.org/osm/bbbike/Tokyo/), ODbL 1.0. Buildings and bridge references derived from MLIT, Project PLATEAU under CC BY 4.0. Elevation, colour samples and material classification derived from the Geospatial Information Authority of Japan under PDL 1.0. The OSM-derived database is available here under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
