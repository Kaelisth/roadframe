"""Bake a small district of Japan MLIT PLATEAU (2025, CC BY 4.0) into height
sections. Run offline after the first download. These tools are not runtime
dependencies. Only the derived numeric profiles are distributed.
"""

import argparse
import json
import math
import struct
import urllib.request
from pathlib import Path

import DracoPy
import numpy as np
from pyproj import Transformer
import shapely as geom

BASE = ('https://assets.cms.plateau.reearth.io/assets/4c/92c509-8082-47cb-9c0c-cab712d49dbd/'
        '13113_shibuya-ku_pref_2025_citygml_1_op_bldg_3dtiles_13113_shibuya-ku_lod2_no_texture/')
LON, LAT = 139.7004, 35.6595
SCALE = math.cos(math.radians(LAT))
ECEF = Transformer.from_crs('EPSG:4978', 'EPSG:3857', always_xy=True)
ORIGIN = Transformer.from_crs('EPSG:4326', 'EPSG:3857', always_xy=True).transform(LON, LAT)
RADIUS = 365


def read(cache, path):
    dest = cache / Path(path).name
    if not dest.is_file():
        print('Reading', path, flush=True)
        with urllib.request.urlopen(BASE + path, timeout=35) as response:
            dest.write_bytes(response.read())
    return dest.read_bytes()


def leaves(node, radius=RADIUS):
    if not node.get('children') and 'content' in node:
        content = node['content']
        w, s, e, n, *_ = content['boundingVolume']['region']
        dx = max(0, math.degrees(w) - LON, LON - math.degrees(e)) * 90000
        dz = max(0, math.degrees(s) - LAT, LAT - math.degrees(n)) * 110000
        if math.hypot(dx, dz) < radius + 20:
            yield content['uri']
    for child in node.get('children', ()):
        yield from leaves(child, radius)


def primitives(b):
    magic, version, length, a, c, d, e = struct.unpack_from('<4s6I', b)
    assert magic == b'b3dm' and version == 1 and length == len(b)
    offset = 28 + a + c + d + e
    size, = struct.unpack_from('<I', b, offset + 12)
    glb = json.loads(b[offset + 20:offset + 20 + size])
    offset += 28 + size
    center = np.array(glb['extensions']['CESIUM_RTC']['center'])
    for mesh in glb['meshes']:
        for p in mesh['primitives']:
            draco = p['extensions']['KHR_draco_mesh_compression']
            view = glb['bufferViews'][draco['bufferView']]
            start = offset + view.get('byteOffset', 0)
            model = DracoPy.decode(b[start:start + view['byteLength']])
            key = draco['attributes']['_BATCHID']
            ids = model.get_attribute_by_unique_id(key)['data'].ravel().astype(int)
            points = model.points[:, [0, 2, 1]] * [1, -1, 1] + center
            x, y, h = ECEF.transform(*points.T)
            xyz = np.column_stack([(x - ORIGIN[0]) * SCALE, h, (ORIGIN[1] - y) * SCALE])
            faces = model.faces
            owner = ids[faces[:, 0]]
            for i in np.unique(owner):
                tris = xyz[faces[owner == i]].copy()
                yield i, tris


def buildings(b):
    for _, tris in primitives(b):
        wx, _, wz = (tris.max((0, 1)) + tris.min((0, 1))) / 2
        if math.hypot(wx, wz) < RADIUS:
            tris[:, :, 1] -= tris[:, :, 1].min()
            yield tris


def section(tris, y):
    """Cut the watertight, Y-up triangle soup at an interior height. Round
    coincident cuts once, then use even-odd rings to retain the courtyards."""
    h = tris[:, :, 1]
    hit = tris[(h.min(1) < y) & (h.max(1) > y)]
    if not hit.size:
        return geom.Polygon()
    other = np.roll(hit, 1, axis=1)
    mask = (hit[:, :, 1] < y) != (other[:, :, 1] < y)
    a, b = hit[mask], other[mask]
    t = ((y - a[:, 1]) / (b[:, 1] - a[:, 1]))[:, None]
    lines = np.round((a + t * (b - a))[:, [0, 2]], 3).reshape((-1, 2, 2))
    contours = geom.build_area(geom.node(geom.multilinestrings(lines)))
    return contours.buffer(.22, join_style=2).buffer(-.22, join_style=2).simplify(.25)


def levels(tris):
    # Cluster the horizontal roof planes. Ignore tiny equipment boxes when
    # choosing floor divisions, but allow slimmer spires on tall structures.
    normals = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    area = normals[:, 1] / 2
    mid = tris[:, :, 1].mean(1)
    top = (area > .015) & (mid > 2.7)
    buckets = {}
    for height, weight in zip(mid[top], area[top]):
        bucket = round(height / 1.4)
        if bucket not in buckets:
            buckets[bucket] = [0, 0]
        buckets[bucket][0] += weight
        buckets[bucket][1] += height * weight
    if not buckets:
        return []
    total = sum(w for w, _ in buckets.values())
    if total < 13:
        return []
    tops = []
    for w, y in sorted(buckets.values(), reverse=True):
        height = y / w
        if w > min(60, total * .045) and all(abs(t - height) > 2.7 for t in tops):
            tops.append(height)
        if len(tops) == 5:
            break
    tops.sort()
    layers = []
    last = 0
    for height in tops:
        cut = min(last + (height - last) * .44, last + 3.17)
        outline = section(tris, cut)
        if outline.area < 9:
            outline = section(tris, last + (height - last) * .73)
        if outline.area < 9:
            continue
        if layers and outline.symmetric_difference(layers[-1][1]).area < max(5, .045 * outline.area):
            layers[-1] = (height, layers[-1][1])
        else:
            layers.append((height, outline))
        last = height
    return layers


def encode(layers):
    """Decimetres. Little-endian signed 16-bit stream. Each floor has an end
    height, then rings with signed lengths, then 0. Floor height 0 ends a building."""
    result = []
    retained = 0
    for h, outline in layers:
        rings = []
        for part in geom.get_parts(geom.set_precision(outline, .1)):
            if part.geom_type != 'Polygon' or part.area < 8:
                continue
            for i, ring in enumerate([part.exterior, *part.interiors]):
                if i and geom.Polygon(ring).area < 7:
                    continue
                xy = np.round(np.asarray(ring.coords[:-1]) * 10).astype(int)
                rings.append(len(xy) if i == 0 else -len(xy))
                rings.extend(xy.reshape(-1).tolist())
        if rings:
            retained += 1
            result.extend([round(h * 10), *rings, 0])
    return ([*result, 0] if result else []), retained


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('cache', type=Path)
    parser.add_argument('--output', type=Path, default=Path('src/data/shibuya.bin'))
    args = parser.parse_args()
    args.cache.mkdir(parents=True, exist_ok=True)
    root = json.loads(read(args.cache, 'tileset.json'))['root']
    data = []
    count, parts = 0, 0
    for url in sorted(leaves(root)):
        for triangles in buildings(read(args.cache, url)):
            profile = levels(triangles)
            record, retained = encode(profile)
            if record:
                data.extend(record)
                count += 1
                parts += retained
    print(count, 'buildings', parts, 'tiers', len(data) * 2, 'bytes')
    args.output.write_bytes(struct.pack(f'<{len(data)}h', *data))


if __name__ == '__main__':
    main()
