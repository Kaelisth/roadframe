"""Generate a tiny Shibuya street elevation survey, not a texture pack.

Use Project PLATEAU's textured 2025 Shibuya CityGML LoD2 meshes (CC BY 4.0).
Intersect 25 cm sample rays with wall triangles. Discard oblique projections,
signage outliers and floors with no coverage. Only store the endpoints,
storey count and median RGB per floor for the hand-modelled street sets.
"""
import argparse
import io
import json
import struct
import urllib.request
from pathlib import Path

import DracoPy
import numpy as np
from PIL import Image
from shibuya import ECEF, ORIGIN, SCALE

BASE = ('https://assets.cms.plateau.reearth.io/assets/16/b016d3-42ef-4428-ad99-d229310b39fd/'
        '13113_shibuya-ku_pref_2025_citygml_1_op_bldg_3dtiles_13113_shibuya-ku_lod2/data/')
FILE = Path('src/data/shibuya-fronts.json')

# Endpoints correspond to the simplified ground contours in shibuya.bin.
# Each segment runs viewer-right to viewer-left. The number in the second
# column is a batch index in this edition of the (textured) b3dm.
WALLS = [
    ('books', 518, 63, 48.5, [10.4, -30.4, -6.5, -28.4]),
    ('booksSide', 518, 63, 48.5, [-6.5, -28.4, -20.9, -42.3]),
    ('booksEast', 518, 63, 48.5, [14.3, -49.3, 10.4, -30.4]),
    ('corner', 518, 26, 29.7, [-37.7, 10.7, -29.3, 20.7]),
    ('cornerNorth', 518, 26, 29.7, [-53.4, 10.1, -37.7, 10.7]),
    ('cornerEast', 518, 26, 29.7, [-29.3, 20.7, -36, 54.6]),
    ('parlour', 518, 57, 14.9, [-27, -24.9, -58.2, -21.4]),
    ('parlourEast', 518, 57, 14.9, [-25.8, -30.7, -27, -24.9]),
    ('bank', 518, 22, 30.8, [-63.9, -20.1, -85.1, -23.9]),
    ('bankEast', 518, 22, 30.8, [-61.0, -47.9, -63.9, -20.1]),
    ('magnet', 503, 18, 33.2, [42.6, -11.3, 34.7, -19.4]),
    ('magnetSouth', 503, 18, 33.2, [58.3, -9.9, 42.6, -11.3]),
    ('magnetWest', 503, 18, 33.2, [34.7, -19.4, 45.6, -71.2]),
]


def load(path):
    if not path.exists():
        with urllib.request.urlopen(BASE + path.name, timeout=60) as response:
            path.write_bytes(response.read())
    data = path.read_bytes()
    magic, version, length, a, b, c, d = struct.unpack_from('<4s6I', data)
    assert magic == b'b3dm' and version == 1 and length == len(data)
    table = json.loads(data[28+a+b:28+a+b+c])['attributes']
    offset = 28+a+b+c+d
    size, = struct.unpack_from('<I', data, offset + 12)
    glb = json.loads(data[offset+20:offset+20+size])
    offset += 28+size

    def view(index):
        item = glb['bufferViews'][index]
        start = offset+item.get('byteOffset', 0)
        return data[start:start+item['byteLength']]

    origin = np.array(glb['extensions']['CESIUM_RTC']['center'])
    projections = []
    for mesh in glb['meshes']:
        for primitive in mesh['primitives']:
            spec = primitive['extensions']['KHR_draco_mesh_compression']
            if 'TEXCOORD_0' not in spec['attributes']:
                continue
            model = DracoPy.decode(view(spec['bufferView']))
            owner = model.get_attribute_by_unique_id(spec['attributes']['_BATCHID'])['data'].ravel().astype(int)
            uv = model.get_attribute_by_unique_id(spec['attributes']['TEXCOORD_0'])['data']
            xyz = model.points[:, [0, 2, 1]] * [1, -1, 1] + origin
            x, y, h = ECEF.transform(*xyz.T)
            pos = np.column_stack([(x-ORIGIN[0])*SCALE, (ORIGIN[1]-y)*SCALE, h])
            pbr = glb['materials'][primitive['material']]['pbrMetallicRoughness']
            texture = glb['textures'][pbr['baseColorTexture']['index']]
            index = texture.get('extensions', {}).get('EXT_texture_webp', texture)['source']
            rgb = np.asarray(Image.open(io.BytesIO(view(glb['images'][index]['bufferView']))).convert('RGB'))
            projections.append((owner[model.faces[:, 0]], pos[model.faces], uv[model.faces], rgb))
    return table, projections


def survey(source, batch, height, line):
    records, projections = source
    floors = records[batch]['bldg:storeysAboveGround']
    assert 1 < floors < 20
    ax, az, bx, bz = line
    width = np.hypot(bx-ax, bz-az)
    dx, dz = (bx-ax)/width, (bz-az)/width
    u, v = np.meshgrid(np.arange(.125, width, .25), np.arange(.125, height, .25))
    grid = np.column_stack((u.ravel(), v.ravel()))
    readings = np.full((len(grid), 3), -1, dtype=np.int16)
    for ids, pos, uv, rgb in projections:
        walls = pos[ids == batch].copy()
        if not len(walls):
            continue
        walls -= [ax, az, walls[:, :, 2].min()]
        mask = np.max(np.abs(walls[:, :, 0]*dz-walls[:, :, 1]*dx), axis=1) < .8
        for xyz, st in zip(walls[mask], uv[ids == batch][mask]):
            points = xyz @ np.array([[dx, 0], [dz, 0], [0, 1]])
            plane = points[1:]-points[0]
            if abs(np.linalg.det(plane)) < .04:
                continue
            weights = (grid-points[0]) @ np.linalg.inv(plane)
            inside = (weights.min(1) > .001) & (weights.sum(1) < .999)
            texture = st[0]+weights[inside] @ (st[1:]-st[0])
            cols, rows = np.clip(texture*np.array(rgb.shape[1::-1]), 0, np.array(rgb.shape[1::-1])-1).astype(int).T
            readings[inside] = rgb[rows, cols]
    out = []
    floor = np.floor(grid[:, 1]/height*floors)
    for i in range(floors):
        valid = readings[(floor == i) & (readings.min(1) > 8) & (readings.max(1) < 247)]
        out.append(''.join('%02x' % v for v in np.median(valid, axis=0).astype(int)) if len(valid) > 24 else '')
    return dict(edge=line, height=height, tones=out)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path, help='Separate directory from the untextured b3dm cache')
    cache = parser.parse_args().cache
    cache.mkdir(parents=True, exist_ok=True)
    result = {}
    for tile in sorted(set(w[1] for w in WALLS)):
        source = load(cache/f'data{tile}.b3dm')
        for name, key, batch, h, line in WALLS:
            if tile == key:
                result[name] = survey(source, batch, h, line)
                print(name, h, result[name]['tones'])
    FILE.write_text(json.dumps(result, separators=(',', ':')) + '\n')
