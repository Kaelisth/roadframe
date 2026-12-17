# Roadframe street and skyline extracts

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright). These databases are made available under [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). They are distributed separately from the application code. They are abridged and may be incomplete, stale or misaligned. They are intended for a driving game. They are unsuitable for real-world navigation.

[OpenFreeMap](https://openfreemap.org/) supplies the source vector tiles using the [OpenMapTiles schema](https://openmaptiles.org/schema/). The source snapshot path and geographic selection are recorded in [scripts/geodata](../../../scripts/geodata/README.md). All extract files in this directory, including the contents of `horizon/`, can be downloaded and reused under the licence above.

## Offline districts

Each `<departure>.bin` is a GZip stream containing four native z14 records (six for Golden Gate) in little-endian order. Each record contains a 16-bit unsigned tile column, a 16-bit unsigned row, a 32-bit unsigned byte count and that many bytes of [Mapbox Vector Tile](https://github.com/mapbox/vector-tile-spec) data. The origin is the northwest corner. The original tile coordinates and path winding are retained. The worker clips these parents into z15 display tiles.

`districts.mjs` removes unrelated layers, unused tags, non-motorized transport classes, some remote building footprints and remote POIs, then re-encodes the features. The initial 3 × 3 tiles surround each of the nine departures. Golden Gate includes two extra rows to reach the north anchorage. Each extract is independent of the MLIT and elevation data in the parent directory.

## Distant skylines

Each `horizon/<departure>.bin` holds consecutive 14-byte oriented building envelopes derived using `horizons.mjs`. Every row has seven little-endian signed 16-bit fields. Divide X and Z by two to obtain horizontal metres east and south of the departure. Divide the width and depth by four, the yaw by 8,000 to get radians and both the base and roof height by two. The display uses a capped, ranked sample of these envelopes beyond the near-field facade meshes.

## Shibuya railway and Hachikō Square

`rail.json` contains four track alignments and a single point of interest. Each pair of integers is in decimetres east and south of 35.6595° N, 139.7004° E. The railway extract is ODbL. The carriage models, service patterns and bridge heights are the game's interpretation.

The small table of Seventh Avenue wall and sculpture coordinates in `src/map/avenues.ts` comes from the same ODbL extract. Coordinates are metres east and south of 40.758°, −73.9855°. The avenue tests match both ends of each measured wall against the shipped district. The billboards, public seating, colours, stair risers and LED content are artistic interpretations.

## Rebuilding

Install dependencies with `npm ci`. In the repository root, run the following commands with a separate cache directory.

```sh
node scripts/geodata/districts.mjs /path/to/osm-cache
node scripts/geodata/horizons.mjs /path/to/osm-cache
node scripts/geodata/rail.mjs /path/to/osm-cache
```

The scripts request each missing parent once and reuse the cache. If the source provider retires the dated snapshot, set `ROADFRAME_TILE_TEMPLATE` to a compatible z14 URL template with `{z}`, `{x}` and `{y}`, use a fresh cache directory and review the recorded geometry before shipping a new snapshot. The game and ordinary builds use the checked-in extracts directly.
