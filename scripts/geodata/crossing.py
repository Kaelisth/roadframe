"""Extract Shibuya Scramble pavement, intersection and kerbs from PLATEAU
2025 LoD3 transportation surfaces. Coordinates relative to SPAWN, in dm.
"""
import argparse
from pathlib import Path
import urllib.request
import struct

import shapely as geom

from shibuya import primitives

BASE = ('https://assets.cms.plateau.reearth.io/assets/ba/3b3ca7-270b-4fd9-b355-27b1ea7d7df5/'
        '13113_shibuya-ku_pref_2025_citygml_1_op_tran_3dtiles_lod3/data/')
SECTIONS = {
    68: {'road': [16, 29], 'walk': [15, 30]},
    72: {'road': [53, 99, 101, 105], 'walk': [52, 100, 102, 106]},
}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    surfaces = {'road': [], 'walk': []}
    for tile, groups in SECTIONS.items():
        path = args.cache / f'road{tile}.b3dm'
        if not path.exists():
            with urllib.request.urlopen(BASE + f'data{tile}.b3dm', timeout=35) as stream:
                path.write_bytes(stream.read())
        for i, tris in primitives(path.read_bytes()):
            for kind, ids in groups.items():
                if i in ids:
                    surfaces[kind].extend(geom.polygons(tris[:, :, [0, 2]]))
    # Do not bake bridge decks or distant bus bays into the crossing.
    bounds = geom.box(-107, -43, 54, 27)

    def joined(kind):
        outline = geom.union_all(surfaces[kind], grid_size=.02)
        return outline.buffer(.09).buffer(-.09).intersection(bounds).simplify(.16)

    drive = joined('road')
    walk = joined('walk').difference(drive)
    curb = walk.intersection(drive.buffer(.34, join_style=2))
    data = []
    for surface in (drive, walk, curb):
        for part in geom.get_parts(geom.set_precision(surface, .1)):
            if part.geom_type != 'Polygon' or part.area < .4:
                continue
            for i, ring in enumerate([part.exterior, *part.interiors]):
                xy = list(ring.coords)[:-1]
                data.append(len(xy) if i == 0 else -len(xy))
                data.extend(round(v * 10) for row in xy for v in row)
        data.append(0)
    out = Path('src/data/crossing.bin')
    out.write_bytes(struct.pack(f'<{len(data)}h', *data))
    print('Scramble profiles', len(data) * 2, 'bytes')


if __name__ == '__main__':
    main()
